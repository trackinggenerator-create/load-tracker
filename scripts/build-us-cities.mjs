// Builds src/data/us-cities.json: every US town with 1,000+ people, as [name, state, lat, lng, population],
// biggest first. Source: the all-the-cities package (GeoNames data, CC BY 4.0).
// Run again only to refresh the list: node scripts/build-us-cities.mjs
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const cities = require("all-the-cities");

const seen = new Set();
const rows = cities
  .filter((c) => c.country === "US" && /^[A-Z]{2}$/.test(c.adminCode))
  .sort((a, b) => b.population - a.population)
  .filter((c) => {
    const key = `${c.name.toLowerCase()}|${c.adminCode}`;
    if (seen.has(key)) return false; // keep the biggest town of that name in each state
    seen.add(key);
    return true;
  })
  .map((c) => [c.name, c.adminCode, +c.loc.coordinates[1].toFixed(4), +c.loc.coordinates[0].toFixed(4), c.population]);

mkdirSync("src/data", { recursive: true });
writeFileSync("src/data/us-cities.json", JSON.stringify(rows));
console.log(`Wrote ${rows.length} US cities to src/data/us-cities.json`);
