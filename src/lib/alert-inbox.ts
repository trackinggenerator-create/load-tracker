import "server-only";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { alertSources, parseAlertEmail, type AlertListing } from "@/lib/alert-email";
import { matchParts } from "@/lib/forum-feed";

/** Opening the page reads Gmail at most this often; "Check now" at most once a minute. */
const EVERY_MS = 15 * 60_000;
const NOW_MS = 60_000;
const KEEP_DAYS = 90;
/** On the first check (or if Gmail renumbers its emails), look back this far. */
const FIRST_LOOK_DAYS = 7;
/** Emails read per check, oldest first; the rest wait for the next check. 62 Craigslist searches send about 100 a day. */
const MAX_EMAILS = 150;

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

type Read = { listings: AlertListing[]; unreadable: number; uidValidity: string; lastUid: number | null };

/** Reads new alert emails from Gmail's All Mail folder without changing anything in the mailbox. */
async function readGmail(uidValidity: string | null, lastUid: number | null): Promise<Read> {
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
      const uids = found
        .filter((u) => !resume || u > lastUid)
        .sort((a, b) => a - b)
        .slice(0, MAX_EMAILS);

      const listings: AlertListing[] = [];
      let unreadable = 0;
      if (uids.length > 0) {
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
      }
      const newest = uids.length > 0 ? uids[uids.length - 1] : null;
      return { listings, unreadable, uidValidity: validity, lastUid: newest ?? (resume ? lastUid : null) };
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
 * Reads new GovDeals and Craigslist alert emails, if Gmail wasn't read recently, and saves their listings
 * for the signed-in eBay account (through Row Level Security). Errors are saved and shown on the page.
 */
export async function refreshAlertInbox({ force = false } = {}): Promise<InboxStatus> {
  const supabase = await createSupabaseServerClient();
  const { data: last } = await supabase
    .from("alert_inbox_checks")
    .select("checked_at, ok, error, uid_validity, last_uid, new_listings, unreadable")
    .maybeSingle();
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
  if (age < (force ? NOW_MS : EVERY_MS)) return status();

  const checked_at = new Date().toISOString();
  // Claim this check first, so two page loads at once don't both read Gmail.
  await supabase.from("alert_inbox_checks").upsert({ checked_at }, { onConflict: "owner_id" });

  let row: Omit<InboxStatus, "configured"> & { uid_validity?: string; last_uid?: number | null } = {
    checked_at,
    ok: true,
    error: null,
    new_listings: 0,
    unreadable: 0,
  };
  try {
    const read = await readGmail(last?.uid_validity ?? null, last?.last_uid == null ? null : Number(last.last_uid));
    let new_listings = 0;
    if (read.listings.length > 0) {
      const { data: parts } = await supabase.from("ebay_part_numbers").select("part_number, normalized").eq("enabled", true);
      const { data: known } = await supabase
        .from("alert_listings")
        .select("source, item_id")
        .in("item_id", read.listings.map((l) => l.item_id));
      const seen = new Set((known ?? []).map((k) => `${k.source}:${k.item_id}`));
      // One row per listing, even if two alerts both had it; the first alert wins.
      const rows = new Map<string, Omit<AlertListing, "text"> & { matched_parts: string[] }>();
      for (const { text, ...l } of read.listings) {
        const key = `${l.source}:${l.item_id}`;
        if (!seen.has(key) && !rows.has(key)) rows.set(key, { ...l, matched_parts: matchParts(text, parts ?? []) });
      }
      if (rows.size > 0) {
        const { error } = await supabase
          .from("alert_listings")
          .upsert([...rows.values()], { onConflict: "owner_id,source,item_id", ignoreDuplicates: true });
        if (error) throw new Error(`Couldn't save listings: ${error.message}`);
      }
      new_listings = rows.size;
    }
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
    await supabase.from("alert_listings").delete().lt("first_seen", cutoff);
    row = { ...row, new_listings, unreadable: read.unreadable, uid_validity: read.uidValidity, last_uid: read.lastUid };
  } catch (e) {
    // Where it left off stays as it was, so nothing is skipped.
    row = { ...row, ok: false, error: plainError(e), uid_validity: last?.uid_validity ?? undefined, last_uid: last?.last_uid ?? null };
  }
  await supabase.from("alert_inbox_checks").upsert(row, { onConflict: "owner_id" });
  return { configured: true, ...row };
}
