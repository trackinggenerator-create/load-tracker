import "server-only";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { alertSources, parseAlertEmail, type AlertListing } from "@/lib/alert-email";
import { matchCutParts, matchParts } from "@/lib/forum-feed";
import { checkMercadoLibre } from "@/lib/mercadolibre-alerts";

/** Opening the page reads Gmail at most this often; "Check now" at most once a minute. */
const EVERY_MS = 15 * 60_000;
const NOW_MS = 60_000;
/** The scheduled check (every 10 minutes) skips an account that was checked this recently. */
const SCHEDULED_MS = 5 * 60_000;
const KEEP_DAYS = 90;
/** On the first check (or if Gmail renumbers its emails), look back this far. */
const FIRST_LOOK_DAYS = 7;
/** Emails read and saved at a time, oldest first. 276 Craigslist searches send about 900 a day. */
const BATCH = 150;
/** One check keeps reading batches until it's caught up or this much time has passed (pages stop at 60 s). */
const BUDGET_MS = 35_000;

export type InboxStatus = {
  configured: boolean;
  checked_at: string | null;
  ok: boolean;
  error: string | null;
  new_listings: number;
  unreadable: number;
};

/** True when the watcher's Gmail address and App Password are set (server only, never sent to the browser). */
export function inboxConfigured(): boolean {
  return Boolean(process.env.ALERTS_GMAIL_USER && process.env.ALERTS_GMAIL_APP_PASSWORD);
}

type Batch = { listings: AlertListing[]; unreadable: number; uidValidity: string; lastUid: number | null };

/**
 * Reads new alert emails from Gmail's All Mail folder without changing anything in the mailbox, a batch
 * at a time, handing each batch to `save` before reading the next, until none are left or `deadline`.
 */
async function readGmail(
  uidValidity: string | null,
  lastUid: number | null,
  deadline: number,
  save: (batch: Batch) => Promise<void>,
): Promise<void> {
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: process.env.ALERTS_GMAIL_USER!, pass: process.env.ALERTS_GMAIL_APP_PASSWORD!.replace(/\s+/g, "") },
    logger: false,
    socketTimeout: 30_000,
  });
  await client.connect();
  try {
    // All Mail, so alerts that a Gmail filter moved out of the inbox are read too. Its name depends on Gmail's language.
    const folders = await client.list();
    const all = folders.find((f) => f.specialUse === "\\All")?.path ?? "INBOX";
    const lock = await client.getMailboxLock(all, { readOnly: true });
    try {
      const box = client.mailbox;
      const validity = box ? String(box.uidValidity) : "";
      const resume = lastUid != null && validity === uidValidity;
      const fromSites = Object.values(alertSources).map((s) => ({ from: s.domain }));
      const found =
        (await client.search(
          {
            or: fromSites,
            ...(resume ? { uid: `${lastUid + 1}:*` } : { since: new Date(Date.now() - FIRST_LOOK_DAYS * 86_400_000) }),
          },
          { uid: true },
        )) || [];
      const pending = found.filter((u) => !resume || u > lastUid).sort((a, b) => a - b);
      if (pending.length === 0) {
        await save({ listings: [], unreadable: 0, uidValidity: validity, lastUid: resume ? lastUid : null });
        return;
      }

      for (let start = 0; start < pending.length && Date.now() < deadline; start += BATCH) {
        const uids = pending.slice(start, start + BATCH);
        const listings: AlertListing[] = [];
        let unreadable = 0;
        for (const msg of await client.fetchAll(uids, { source: true }, { uid: true })) {
          if (!msg.source) continue;
          const mail = await simpleParser(msg.source, { skipImageLinks: true, skipTextToHtml: true });
          const auth = mail.headers.get("authentication-results");
          const found = parseAlertEmail({
            from: mail.from?.value[0]?.address ?? "",
            subject: mail.subject ?? "",
            date: mail.date ?? null,
            html: typeof mail.html === "string" ? mail.html : null,
            text: mail.text ?? null,
            authResults: Array.isArray(auth) ? auth.join("\n") : String(auth ?? ""),
          });
          if (found.length === 0) {
            unreadable++;
            // Shows in the server log (Vercel > Logs) so the parser can be fixed for this kind of email.
            console.warn(`Alert email not read: from ${mail.from?.value[0]?.address ?? "?"} "${mail.subject ?? ""}"`);
          }
          listings.push(...found);
        }
        await save({ listings, unreadable, uidValidity: validity, lastUid: uids[uids.length - 1] });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
}

function plainError(e: unknown): string {
  if (e && typeof e === "object" && "authenticationFailed" in e && e.authenticationFailed) {
    return "Gmail didn't accept the address or App Password (ALERTS_GMAIL_USER / ALERTS_GMAIL_APP_PASSWORD)";
  }
  return (e instanceof Error ? e.message : String(e)).slice(0, 300);
}

/**
 * Reads new GovDeals, Craigslist and eBay alert emails, if Gmail wasn't read recently, and saves their listings
 * for the signed-in eBay account (through Row Level Security). Errors are saved and shown on the page.
/**
 * Whose alerts a check reads and saves. A page passes the signed-in account's client, so Row Level Security
 * picks the rows (`ownerId` null). The scheduled check has no login: it passes the secret-key client and the
 * eBay account's id, and every query is limited to that id by hand.
 */
type Scope = { db: SupabaseClient; ownerId: string | null };

/** Limits a query to the scheduled check's account; a signed-in client is already limited by Row Level Security. */
function owned<T>(query: T, ownerId: string | null): T {
  return ownerId ? (query as unknown as { eq(column: string, value: string): T }).eq("owner_id", ownerId) : query;
}

async function runCheck({ db, ownerId }: Scope, minAgeMs: number): Promise<InboxStatus> {
  const { data: last } = await owned(
    db.from("alert_inbox_checks").select("checked_at, ok, error, uid_validity, last_uid, new_listings, unreadable"),
    ownerId,
  ).maybeSingle();
  const status = (): InboxStatus => ({
    configured: inboxConfigured(),
    checked_at: last?.checked_at ?? null,
    ok: last?.ok ?? true,
    error: last?.error ?? null,
    new_listings: last?.new_listings ?? 0,
    unreadable: last?.unreadable ?? 0,
  });
  if (!inboxConfigured()) return status();
  const age = last ? Date.now() - new Date(last.checked_at).getTime() : Infinity;
  if (age < minAgeMs) return status();

  const started = Date.now();
  const checked_at = new Date(started).toISOString();
  const who: { owner_id?: string } = ownerId ? { owner_id: ownerId } : {};
  // Claim this check first, so two page loads (or a page and the schedule) at once don't both read Gmail.
  await db.from("alert_inbox_checks").upsert({ ...who, checked_at }, { onConflict: "owner_id" });

  // Where reading has got to: saved after every batch, so an error or timeout never skips or repeats emails.
  let uid_validity: string | null = last?.uid_validity ?? null;
  let last_uid: number | null = last?.last_uid == null ? null : Number(last.last_uid);
  let new_listings = 0;
  let unreadable = 0;
  const progress = () => ({ ...who, checked_at, new_listings, unreadable, uid_validity, last_uid });

  try {
    const { data: parts } = await owned(db.from("ebay_part_numbers").select("part_number, normalized").eq("enabled", true), ownerId);
    await readGmail(uid_validity, last_uid, started + BUDGET_MS, async (batch) => {
      if (batch.listings.length > 0) {
        const { data: known } = await owned(
          db.from("alert_listings").select("source, item_id").in("item_id", batch.listings.map((l) => l.item_id)),
          ownerId,
        );
        const seen = new Set((known ?? []).map((k) => `${k.source}:${k.item_id}`));
        // One row per listing, even if two alerts both had it; the first alert wins.
        const rows = new Map<string, Omit<AlertListing, "text"> & { matched_parts: string[]; owner_id?: string }>();
        for (const { text, ...l } of batch.listings) {
          const key = `${l.source}:${l.item_id}`;
          if (seen.has(key) || rows.has(key)) continue;
          const found = matchParts(text, parts ?? []);
          // eBay cuts titles short: also a part number the title ends partway through.
          if (l.source === "ebay") for (const p of matchCutParts(l.title, parts ?? [])) if (!found.includes(p)) found.push(p);
          rows.set(key, { ...l, ...who, matched_parts: found });
        }
        if (rows.size > 0) {
          const { error } = await db
            .from("alert_listings")
            .upsert([...rows.values()], { onConflict: "owner_id,source,item_id", ignoreDuplicates: true });
          if (error) throw new Error(`Couldn't save listings: ${error.message}`);
        }
        new_listings += rows.size;
      }
      unreadable += batch.unreadable;
      uid_validity = batch.uidValidity;
      last_uid = batch.lastUid;
      await db.from("alert_inbox_checks").upsert({ ...progress(), ok: true, error: null }, { onConflict: "owner_id" });
    });
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
    await owned(db.from("alert_listings").delete().lt("first_seen", cutoff), ownerId);
    return { configured: true, ...progress(), ok: true, error: null };
  } catch (e) {
    const row = { ...progress(), ok: false, error: plainError(e) };
    await db.from("alert_inbox_checks").upsert(row, { onConflict: "owner_id" });
    return { configured: true, ...row };
  }
}

/**
 * Reads new GovDeals, Craigslist and eBay alert emails, if Gmail wasn't read recently, and saves their listings
 * for the signed-in eBay account (through Row Level Security). Errors are saved and shown on the page.
 */
export async function refreshAlertInbox({ force = false } = {}): Promise<InboxStatus> {
  const db = await createSupabaseServerClient();
  return runCheck({ db, ownerId: null }, force ? NOW_MS : EVERY_MS);
}

/**
 * The scheduled check (/api/alerts/check): reads Gmail for every eBay account without anyone signed in,
 * using the secret-key client, unless the account was checked in the last few minutes.
 */
export async function refreshAlertInboxesOnSchedule(): Promise<{ accounts: number; new_listings: number; errors: string[] }> {
  const db = createSupabaseAdminClient();
  const ebay: string[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Couldn't list accounts: ${error.message}`);
    ebay.push(...data.users.filter((u) => (u.app_metadata as { role?: unknown })?.role === "ebay").map((u) => u.id));
    if (data.users.length < 200) break;
  }
  let new_listings = 0;
  const errors: string[] = [];
  for (const ownerId of ebay) {
    // Gmail and Mercado Libre at the same time, so together they stay inside the 60-second limit.
    const [s, ml] = await Promise.all([runCheck({ db, ownerId }, SCHEDULED_MS), checkMercadoLibre(db, ownerId)]);
    new_listings += s.new_listings + ml.new_listings;
    if (!s.ok && s.error) errors.push(s.error);
    if (ml.error) errors.push(`Mercado Libre: ${ml.error}`);
  }
  return { accounts: ebay.length, new_listings, errors };
}
