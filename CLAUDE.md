@AGENTS.md

# Broker Tools

- Read README.md first.
- Next.js 16 with `cacheComponents: true`: read the bundled docs in `node_modules/next/dist/docs/` before using an API. Uncached data or runtime APIs (cookies, headers, params) need a `<Suspense>` boundary.
- Customer pages must never receive the carrier tracking link, carrier name, driver name or speed: everything goes through `toPublic()` in `src/lib/tracking.ts`. Customer page titles don't say "Broker Tools".
- Samsara and Monarch are read only by opening the share page in a hidden browser (`src/lib/trackers.ts`). Don't call their internal endpoints directly or get around their protections.
- Truck positioning finds towns in `src/data/us-cities.json` (rebuild with `node scripts/build-us-cities.mjs`) and gets driving miles from OpenRouteService on the server (`ORS_API_KEY`, never sent to the browser).
- Keep `users.load-tracker.invalid` in `src/lib/username.ts`: changing it breaks every existing login.
- Database changes go in a new file under `supabase/migrations/`. Every table has Row Level Security.
- Never ask Isaac to paste keys into chat. Phone-first: check every screen at 375px wide.
- Run `npx next build` before pushing; dev mode misses errors that fail on Vercel.
- Windows PowerShell 5: write files as UTF-8 without a byte-order mark.
