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
  and reads the location the page loads. On this PC it uses Chrome (or Edge); on Vercel `@sparticuz/chromium`.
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
