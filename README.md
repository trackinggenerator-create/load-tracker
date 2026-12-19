# Broker Tools

Tools for a freight broker, in one login:

- **Customer tracking links.** Paste a carrier's Samsara or Monarch link, add the load # and trailer #, and
  get your own tracking link to send the customer. It shows your company name, a map and the truck's
  latest location. The carrier and driver names are never shown or stored.
- **Truck positioning.** Paste the carrier's list of available trucks (or read it from a photo, screenshot
  or PDF), enter the pickup city, and see each truck's driving miles to pickup, closest first.

## How it works

- **My loads** (`/loads`): add loads, copy customer links, Push update, mark delivered, edit, delete.
- **My customers** (`/customers`): one page per customer with all their loads (`/c/<code>`).
- **Customer page** (`/t/<code>`): branded map, moving or stopped, and location (no speed). It reads the
  carrier link again a random 5 to 10 minutes after the last read, and only while someone has a page open.
- **Hidden browser** (`src/lib/trackers.ts`): opens the Samsara or Monarch link the way a customer would
  and reads the location the page loads. On this PC it uses Chrome (or Edge); on Vercel `@sparticuz/chromium-min`, which downloads Chromium once per new server instead of shipping it in every deployment.
- **Truck positioning** (`/positioning`):
  - Clean up (`src/lib/truck-list.ts`) turns lines like "TRUCK 12 ATLNTA GA 143" into "Atlanta, GA": drops
    numbers and symbols, turns state names into codes, fixes small typos against every US town of 1,000+
    people (`src/data/us-cities.json`, GeoNames data; rebuild with `node scripts/build-us-cities.mjs`), and
    removes lines with no town or state (headings, notes).
  - Miles (`src/lib/miles.ts`): truck driving miles from OpenRouteService when `ORS_API_KEY` is set,
    otherwise straight-line miles. Smaller towns are looked up on OpenRouteService too.
  - Photos and PDFs are read in the browser (`src/app/positioning/read-file.ts`) with Tesseract (free);
    PDFs with real text are read directly. `public/pdf.worker.min.mjs` is copied from
    `node_modules/pdfjs-dist/build/`: copy it again if pdfjs-dist is upgraded.

## eBay watcher (separate login)

A second login sees only the **eBay Watcher** pages (`/ebay`): new eBay listings found by the watcher
script, each with an "Open on eBay" button. Brokers never see it, and the eBay login never sees loads or
customers.

- **Roles** (`src/lib/roles.ts`) live in each account's Supabase `app_metadata`, which users can't edit.
  No role = broker. The proxy and `requireUser()` (brokers by default, `requireUser("ebay")` for eBay pages)
  both check it.
- **Tables** (`supabase/migrations/0009_ebay_watcher.sql`): `ebay_listings`, `ebay_searches`,
  `ebay_part_numbers`, `ebay_rules`. Only the eBay login can read or write them.
- **Set up the eBay login:** run migration 0009, set `ALLOW_SIGNUP=true` just long enough to create the
  account (e.g. `ebaywatch`), remove it again, then in **SQL Editor** run the `update auth.users …` line from
  the top of migration 0009 with that username. Log out and back in.
- **Forums tab** (`/ebay/forums`, migration 0010): For Sale threads from ServeTheHome's public RSS feed
  (`src/lib/forum-feed.ts` reads it, `src/lib/forum-refresh.ts` saves it). The feed is read when the page
  opens, at most every 15 minutes ("Check now": at most once a minute), and posts are kept 90 days. Titles
  and posts are checked against `ebay_part_numbers`. Reddit (migration 0018, `src/lib/reddit-feed.ts`): new posts on r/homelabsales and
  r/hardwareswap, read through Reddit's official API with `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` (an app of
  type "script" on the watcher's Reddit account; `REDDIT_USERNAME` goes in the User-Agent). Only posts whose title
  or text names a focus word (`redditFocusWords`: makers like cisco or mellanox, parts like sfp, rdimm or 100gbe)
  or an enabled Hot part are saved. Each check reads up to 300 posts per subreddit, back to the last check.
  Without the keys Reddit isn't read.
- **Alerts tab** (`/ebay/alerts`, migration 0011): listings from the saved-search alert emails that GovDeals,
  Craigslist and eBay send to the watcher's Gmail. `src/lib/alert-inbox.ts` reads Gmail's All Mail over IMAP
  (read-only, never changes the mailbox) with `ALERTS_GMAIL_USER` and `ALERTS_GMAIL_APP_PASSWORD`, at most
  every 15 minutes, and remembers the last email read. Each check reads 150 emails at a time, saving after each
  batch, until it's caught up or 35 seconds have passed. Migration 0015 also has Supabase's scheduler call
  `/api/alerts/check` every 10 minutes, so emails are read with nobody signed in; that route only accepts the
  token kept in Supabase Vault (checked by `alerts_check_token_ok()`), and the token is never copied into the app. `src/lib/alert-email.ts` pulls listing links out of
  each email, and only uses emails whose DKIM or DMARC check passed for govdeals.com, craigslist.org or ebay.com.
  GovDeals' saved-search emails (since Dec 2026) list no items, only "7 new assets" per search behind
  tracking links, so each search becomes one entry ("7 new on GovDeals for "server"") that opens GovDeals'
  newest results for those words. eBay's saved-search emails (migration 0016) show at most 12 of the new
  matches, with titles cut short ("NVIDIA BlueField-3 DPU…") and a price; each becomes a listing linking to
  `https://www.ebay.com/itm/<number>`, named after its full saved search. The "You might also like" and "Auction
  items ending soon" items below them aren't matches and are skipped. Craigslist, GovDeals and eBay searches in
  use are listed in `docs/craigslist-searches.md`.
  Emails it can't read are counted on the page and logged with their subject (Vercel > Logs). Sites with
  no API or email alerts (Facebook Marketplace, OfferUp) aren't read: no scraping.
  **Mercado Libre México** (migration 0020, `src/lib/mercadolibre-alerts.ts` and `src/lib/mercadolibre-api.ts`)
  sends no alert emails, so the same 10-minute scheduled check also searches it through the official API, at
  most once an hour, alongside Gmail. Needs an app made at developers.mercadolibre.com.mx as
  `MERCADOLIBRE_CLIENT_ID` and `MERCADOLIBRE_CLIENT_SECRET` (server only). Each enabled hot part is searched
  (Mercado Libre can't sort by newest, so its 50 most relevant listings); matches not seen before are looked up
  for their creation date, and those from the last 7 days are saved as `source = 'mercadolibre'`, dated by
  creation. Prices are in pesos, so they show in the alert-name line ("MX$4,500 · Mercado Libre search …")
  and the dollar price stays empty. The last search's time and any error show above the list
  (`mercadolibre_checks`). Its website isn't read: robots.txt shuts out AI agents.
- **Search** on the Alerts and Forums tabs (`?q=`, `src/lib/listing-search.ts`): every word must appear in the
  title, location, or the alert name (Alerts) or post text (Forums). Craigslist listings name the city of the
  saved search they came from ("Northwest · Dallas"), read from the alert email's link to that search.
- **Hot parts tab** (`/ebay/parts`, the `ebay_part_numbers` table from migration 0009; 0013 adds an optional brand):
  part numbers to hunt, each with an optional brand and note, editable in place, and a Copy all button. The tab
  searches every scraped table at view time (eBay listings, alert emails, forum posts), comparing without dashes,
  spaces or capitals, so a part added today also finds older listings. A new scraper gets searched by adding one
  entry to `sources` in `src/lib/hot-parts.ts`.
- **Ignore words tab** (`/ebay/ignore`, migration 0012): words and phrases that hide listings on the Alerts
  and Forums tabs when they appear in the title (whole words, any capitals; `src/lib/ignore-words.ts`). A
  listing that matches a watched part number is never hidden, and each tab has a "Show them" link.
  Migration 0012 adds a starter list (laptops, desktops, CB radios, light switches…); the tab offers the
  same suggestions to add back after removing them.
- **Opened, Saved and Ignored** (migration 0017, the `listing_marks` table, `src/lib/listing-marks.ts`): on the
  Alerts, Forums and Hot parts tabs, tapping a listing's link marks it "Opened" (title greyed), the heart saves it
  to the **Saved tab** (`/ebay/saved`) and the eye hides it from those tabs and lists it on the **Ignored tab**
  (`/ebay/ignored`). Marks use one key per listing (`alert:<source>:<item>`, `forum:<source>:<post>`,
  `ebay:<item>`), so a listing shows the same on every tab, and they keep a copy of the title, link and price,
  so saved listings outlast the 90-day cleanup. Cards are wrapped in `MarkableCard`
  (`src/components/markable-card.tsx`), which updates straight away and saves in the background.
- **Hunt tab** (`/ebay/hunt`, `src/lib/hunt.ts`, `POST /api/hunt`): on request only, searches the sites you tick
  for every enabled hot part listed in the last 24 hours, 48 hours, 3 days, 7 days or a custom number of hours
  (1 to 168). The browser asks for each site separately, so listings appear as each site finishes; results
  aren't saved, only marked (opened, saved, ignored) like everywhere else, and ignored listings stay hidden.
  The tab remembers the last period and sites on each device.
  - **eBay**: the official Browse API (`src/lib/ebay-api.ts`), newest first, one search per part, dated by
    `itemCreationDate`. Needs an app's production keys from developer.ebay.com as `EBAY_CLIENT_ID` and
    `EBAY_CLIENT_SECRET` (server only); until they're set, eBay is greyed out. A long part number (8+ letters and
    digits) that eBay finds only in the item details still counts.
  - **Reddit** (r/homelabsales, r/hardwareswap): the same official API as the Forums tab, reading new posts back
    to the start of the period (at most 15 pages of 100 per subreddit).
  - **ServeTheHome**: its For Sale RSS feed, which only holds the newest threads.
  - **Public Surplus** (`src/lib/public-surplus.ts`): its public search pages, which also search descriptions and
    can limit to auctions started in the last hour, day, 2 days or week. The part list is searched in 3 requests,
    3 searches at a time; each auction found is opened (up to 30 per request) to read its start date and confirm
    the part number is in it.
  - **Already in the app**: the Hot parts search over alert emails (Craigslist, GovDeals, eBay) and saved forum
    posts, limited to the period.
  - **Found by /hunt** (migration 0019, the `hunt_finds` table): listings saved by the `/hunt` command below,
    listed in the period (or found in it, when the site gave no date).
  - Not searched live: GovDeals and AllSurplus (their search pages load results behind bot-protection scripts;
    their email alerts still come in), Craigslist (no automated access; its emails come in), Facebook and OfferUp.
- **/hunt command** (Claude Code, `.claude/skills/hunt/SKILL.md`): typing `/hunt 48h facebook,offerup` has Claude
  browse those sites in Isaac's own Chrome (Claude in Chrome, his own sign-ins) at a person's pace, at most 16
  searches per site, for the favorite part numbers and a short list of search words, and read the listings it
  opens against every hot part. Finds are saved with `node scripts/hunt.mjs save <file>` (server key from
  `.env.local`, eBay Watcher account only) and show on the Hunt tab under "Found by /hunt".
  `node scripts/hunt.mjs parts` prints what it looks for. It never signs in, messages sellers or buys, and stops
  a site at any login wall, CAPTCHA or block page. Facebook bans automated browsing and limits accounts that act
  like bots, so it stays slow and small; nothing reads Facebook from the server.

## First-time setup

1. **Supabase**: create a free project at supabase.com. Open **SQL Editor** and run every file in
   `supabase/migrations/`, in order.
2. **Keys**: copy `.env.example` to `.env.local` and fill in the values. Keep them in that file only.
3. **Driving miles**: sign up free at openrouteservice.org, create an API key, and put it in `.env.local`
   (and on Vercel) as `ORS_API_KEY`.
4. **Run it**: `npm run dev -- -p 3001`, then open http://localhost:3001.

To see the customer page for any Samsara or Monarch link without saving anything (only on this PC):
`http://localhost:3001/dev/preview?link=<link>`

## Going live (Vercel)

Import the repo in Vercel and add the same settings from `.env.local` under **Settings > Environment
Variables**. Run `npx next build` before pushing.

## Rules for this project

- Database changes go in a new file under `supabase/migrations/`. Every table has Row Level Security.
- Customer-facing data goes through `toPublic()` in `src/lib/tracking.ts`. Never send the carrier link,
  carrier name, driver name or speed to the browser. Customer page titles don't say "Broker Tools".
- Brand colors live only in `src/app/globals.css`. Check every screen at 375px wide.
