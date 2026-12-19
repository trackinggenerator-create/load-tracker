// Helper for the /hunt command (.claude/skills/hunt/SKILL.md). Run from the project folder:
//   node scripts/hunt.mjs parts          prints the enabled hot parts (favorites first) and the search words, as JSON
//   node scripts/hunt.mjs save <file>    saves finds from a JSON file to the hunt_finds table (migration 0019)
// Uses SUPABASE_SECRET_KEY from .env.local and only touches the eBay Watcher login's rows. Prints no keys.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

process.loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) fail("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is missing from .env.local");
const db = createClient(url, secret, { auth: { persistSession: false } });

function fail(message) {
  console.error(`hunt: ${message}`);
  process.exit(1);
}

/** Same as normalizePart in src/lib/forum-feed.ts. */
const normalize = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Words searched on every site alongside the favorite part numbers: the gear Isaac buys most. */
const searchWords = [
  "mellanox", "connectx", "infiniband", "qsfp", "osfp", "100gbe", "400g", "800g", "arista", "nvidia switch",
  "cisco c9300", "juniper qfx", "bluefield", "keysight", "data center switch", "network accelerator card",
];

/** The eBay Watcher login: the one account with the "ebay" role. */
async function ebayOwner() {
  const { data, error } = await db.auth.admin.listUsers({ perPage: 200 });
  if (error) fail(`couldn't list accounts: ${error.message}`);
  const ebay = data.users.filter((u) => u.app_metadata?.role === "ebay");
  if (ebay.length !== 1) fail(`expected one eBay Watcher account, found ${ebay.length}`);
  return ebay[0].id;
}

async function loadParts(owner) {
  const { data, error } = await db
    .from("ebay_part_numbers")
    .select("part_number, normalized, brand, favorite")
    .eq("owner_id", owner)
    .eq("enabled", true);
  if (error) fail(`couldn't load hot parts: ${error.message}`);
  return data.filter((p) => normalize(p.part_number).length >= 3);
}

/** A key like the rest of the app's ("alert:facebook:123"), from the listing's address. */
function keyFor(site, link) {
  const u = new URL(link);
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  let m;
  if (host.endsWith("facebook.com") && (m = path.match(/\/marketplace\/item\/(\d{5,25})/))) return ["alert:facebook", m[1], `https://www.facebook.com/marketplace/item/${m[1]}/`];
  if (host.endsWith("offerup.com") && (m = path.match(/\/item\/detail\/([A-Za-z0-9-]{3,60})/))) return ["alert:offerup", m[1], `https://offerup.com/item/detail/${m[1]}`];
  if (host.endsWith("ebay.com") && (m = path.match(/\/itm\/(?:[^/]+\/)?(\d{9,15})/))) return ["alert:ebay", m[1], `https://www.ebay.com/itm/${m[1]}`];
  if (host.endsWith("reddit.com") && (m = path.match(/\/comments\/([a-z0-9]{4,12})/i))) return ["forum:reddit", m[1].toLowerCase(), `https://www.reddit.com${path}`];
  if (host.endsWith("craigslist.org") && (m = path.match(/\/([A-Za-z0-9]{8,40})(?:\.html)?\/?$/))) return ["alert:craigslist", m[1], `https://${host}${path}`];
  // Any other site: its name, and a short fingerprint of the address.
  const slug = site.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "web";
  let h = 0;
  for (const c of `${host}${path}${u.search}`) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return [`alert:${slug}`, h.toString(36), u.toString()];
}

async function parts() {
  const owner = await ebayOwner();
  const list = await loadParts(owner);
  const favorites = list.filter((p) => p.favorite).map((p) => p.part_number);
  console.log(JSON.stringify({ favorites, searchWords, parts: list.map((p) => p.part_number) }, null, 1));
}

async function save(file) {
  if (!file) fail("give the JSON file: node scripts/hunt.mjs save <file>");
  let finds;
  try {
    finds = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    fail(`couldn't read ${file}: ${e.message}`);
  }
  if (!Array.isArray(finds)) fail("the file must hold a JSON array of finds");
  const owner = await ebayOwner();
  const hot = await loadParts(owner);

  const rows = new Map();
  const skipped = [];
  for (const f of finds) {
    try {
      const title = String(f.title ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
      const site = String(f.site ?? "").trim().slice(0, 40);
      if (!title || !site || !/^https:\/\//.test(String(f.url ?? ""))) throw new Error("needs site, title and an https url");
      const [prefix, id, link] = keyFor(site, f.url);
      const text = normalize(`${title} ${f.text ?? ""}`);
      const matched = hot.filter((p) => text.includes(p.normalized)).map((p) => p.part_number);
      const words = (Array.isArray(f.words) ? f.words : []).map((w) => String(w).slice(0, 40)).slice(0, 10);
      if (matched.length === 0 && words.length === 0) throw new Error("names no hot part and no search word");
      const price = f.price == null || f.price === "" ? null : Number(f.price);
      const listed = f.listed_at ? new Date(f.listed_at) : null;
      rows.set(`${prefix}:${id}`, {
        owner_id: owner,
        key: `${prefix}:${id}`,
        site,
        title,
        url: link.slice(0, 500),
        price: Number.isFinite(price) && price >= 0 ? price : null,
        location: f.location ? String(f.location).slice(0, 80) : null,
        listed_at: listed && !Number.isNaN(listed.getTime()) ? listed.toISOString() : null,
        parts: matched,
        words,
      });
    } catch (e) {
      skipped.push(`${f?.title ?? f?.url ?? "?"}: ${e.message}`);
    }
  }
  if (rows.size > 0) {
    // found_at isn't sent, so a listing found again keeps the time it was first found.
    const { error } = await db.from("hunt_finds").upsert([...rows.values()], { onConflict: "owner_id,key" });
    if (error) fail(`couldn't save: ${error.message}${/hunt_finds/.test(error.message) ? " (run migration 0019 in Supabase)" : ""}`);
  }
  const cutoff = new Date(Date.now() - 90 * 86400_000).toISOString();
  await db.from("hunt_finds").delete().eq("owner_id", owner).lt("found_at", cutoff);
  console.log(`hunt: saved ${rows.size}, skipped ${skipped.length}`);
  for (const s of skipped) console.log(`  skipped ${s}`);
}

const [command, arg] = process.argv.slice(2);
if (command === "parts") await parts();
else if (command === "save") await save(arg);
else fail("use: node scripts/hunt.mjs parts | save <file>");
