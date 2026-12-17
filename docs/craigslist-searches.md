# Saved searches that feed the Alerts tab

The searches live in the watcher's Craigslist, GovDeals and eBay accounts, not in this app. The sites email
their results to the watcher's Gmail, and the Alerts tab reads those emails (`src/lib/alert-inbox.ts`).
Update this file whenever the searches change.

## Craigslist

Every search uses the same settings:

- For sale (all), $20 minimum, title only (`srchType=T`)
- 150 miles around the city's ZIP code
- Email alerts on
- Link shape: `https://www.craigslist.org/search/city/<city>?cat=sss&min_price=20&postal=<zip>&query=<words>&radius=150&srchType=T`

Each city has all 6 searches below: 46 cities x 6 = 276 saved searches.

### Search words (changed 2026-12-14)

Craigslist allows at most 180 characters and 16 alternatives per search, so the list is split into 6.
`|` means "or", quotes keep phrases together, and `-wtb -buy` drops "want to buy" posts. A singular word
doesn't match its plural, so both are listed where it matters.

1. `cisco|arista|aruba|brocade|mikrotik|ubiquiti|firewall|fortigate|fortinet|"palo alto"|sonicwall|sophos|pfsense|opnsense|"data center switch" -wtb -buy`
2. `vectorstar|vector|juniper|agilent|keysight|fluke|viavi|ixia|rohde|mellanox|infiniband|emulex|coherent|nvidia -wtb -buy`
   ("dell" was taken out on 2026-12-15: it brought in about 1,300 listings a day.)
3. `broadcom|amd|intel|marvell|bluefield|ibm|lenovo|synology|coriant|infinera|alcatel|"a10 networks"|"thunder networks"|"f5 networks" -wtb -buy`
4. `sfp|qsfp|osfp|rdimm|xeon|epyc|threadripper|"u.2"|"enterprise ssd"|connectx|e810|cpu -wtb -buy`
5. `ram|ddr|ssd|"hard drive"|"hard drives"|harddrives|nand|"fiber optic"|"fiber optics"|"accelerator card"|"accelerator cards"|"adapter card" -wtb -buy`
6. `"adapter cards"|powerswitch|800g|800gbe|100gbe|200gbe|400gbe|25gbe|25g|supernic|"network card" -wtb -buy`

### Cities

Added 2026-12-14 (first 31):

| City | Link name | ZIP |
|---|---|---|
| New York | new-york-ny | 10001 |
| Los Angeles | los-angeles-ca | 90012 |
| Chicago | chicago-il | 60601 |
| Dallas | dallas-tx | 75201 |
| Houston | houston-tx | 77002 |
| Austin | austin-tx | 78701 |
| Atlanta | atlanta-ga | 30303 |
| Washington DC | washington-dc | 20001 |
| Miami | miami-fl | 33131 |
| Tampa | tampa-fl | 33602 |
| Phoenix | phoenix-az | 85004 |
| Boston | boston-ma | 02108 |
| San Francisco | san-francisco-ca | 94103 |
| Seattle | seattle-wa | 98101 |
| Portland | portland-or | 97204 |
| Denver | denver-co | 80202 |
| Las Vegas | las-vegas-nv | 89101 |
| Salt Lake City | salt-lake-city-ut | 84101 |
| Minneapolis | minneapolis-mn | 55401 |
| Detroit | detroit-mi | 48226 |
| Columbus | columbus-oh | 43215 |
| Pittsburgh | pittsburgh-pa | 15222 |
| Indianapolis | indianapolis-in | 46204 |
| Kansas City | kansas-city-mo | 64105 |
| St. Louis | saint-louis-mo | 63101 |
| Nashville | nashville-tn | 37203 |
| Charlotte | charlotte-nc | 28202 |
| Raleigh | raleigh-nc | 27601 |
| Oklahoma City | oklahoma-city-ok | 73102 |
| Omaha | omaha-ne | 68102 |
| New Orleans | new-orleans-la | 70112 |

Added 2026-12-14 (15 more, to fill the gaps the first 31 didn't reach):

| City | Link name | ZIP | Metro population |
|---|---|---|---|
| Virginia Beach / Norfolk | norfolk-va | 23510 | 1.8M |
| Jacksonville | jacksonville-fl | 32202 | 1.7M |
| Memphis | memphis-tn | 38103 | 1.3M |
| Fresno | fresno-ca | 93721 | 1.2M |
| Buffalo (also covers Rochester) | buffalo-ny | 14202 | 1.2M |
| Honolulu | honolulu-hi | 96813 | 1.0M |
| Albuquerque | albuquerque-nm | 87102 | 0.9M |
| Knoxville | knoxville-tn | 37902 | 0.9M |
| El Paso | el-paso-tx | 79901 | 0.9M |
| Charleston SC | charleston-sc | 29401 | 0.85M |
| Boise | boise-id | 83702 | 0.8M |
| Little Rock | little-rock-ar | 72201 | 0.75M |
| Wichita | wichita-ks | 67202 | 0.65M |
| Spokane | spokane-wa | 99201 | 0.6M |
| Anchorage | anchorage-ak | 99501 | 0.4M |

Already reached by the 150 miles, so no search of their own: Philadelphia, Baltimore, Richmond, San Diego,
Inland Empire, Sacramento, San Jose, San Antonio, Orlando, Cincinnati, Cleveland, Milwaukee, Louisville,
Tucson, Hartford, Providence, Tulsa, Des Moines, Madison, Columbia SC, Birmingham, Grand Rapids.

Overlapping circles (Dallas, Austin and Houston, say) email some listings twice; the app saves each once.

## GovDeals

78 saved keyword searches (updated 2026-12-14), all with the "Latest Online" email on and "Ending Soon" off.
GovDeals has no "or": every word in a search must match, so each word or phrase is its own saved search.
GovDeals still sends one daily email covering all of them.

From the Craigslist word list (one search each):

cisco, arista, aruba, brocade, mikrotik, ubiquiti, firewall, fortigate, fortinet, palo alto, sonicwall, sophos,
pfsense, opnsense, data center switch, vectorstar, vector, juniper, agilent, keysight, fluke, viavi, ixia, rohde,
mellanox, infiniband, dell, emulex, coherent, nvidia, broadcom, amd, intel, marvell, bluefield, ibm, lenovo,
synology, coriant, infinera, alcatel, a10 networks, thunder networks, f5 networks, sfp, qsfp, osfp, rdimm, xeon,
epyc, threadripper, u.2 nvme, enterprise ssd, connectx, e810, cpu, ram, ddr, ssd, hard drive, harddrives, nand,
fiber optic, fiber optics, accelerator card, adapter card, powerswitch, 800g, 800gbe, 100gbe, 200gbe, 400gbe,
25gbe, 25g, supernic, network card

Kept from before: `network switch`, `server`.

Differences from Craigslist:
- GovDeals already matches plurals for "hard drive", "adapter card" and "accelerator card", so those plurals have
  no search of their own. "fiber optic" and "fiber optics" give different results, so both stay.
- "u.2" alone matches nearly every listing (13,000+), so it's "u.2 nvme".
- "ram" also matches Ram trucks, which GovDeals has plenty of.

GovDeals' emails only say how many new items each search found, so the Alerts tab shows one entry per search
per day ("7 new on GovDeals for "server"") that opens GovDeals' newest results for those words.

## eBay

70 saved searches on the eBay watcher account, email alerts on for all of them. eBay turned down our API
request, so for now eBay feeds the Alerts tab the same way Craigslist does: through its emails.
The first ones arrived 2026-12-15: 27 emails at once, one per search that had new matches. Each shows at most 12 of the new matches, with
titles cut to about 30 letters, so a search with 55 new matches puts only 12 on the Alerts tab ("See new results"
on eBay has the rest).

On 2026-12-15 the original 39 searches were replaced by these 53, to fit more into the 12 per email:
- Every search has a $100 minimum price. It cuts the cheap noise (postcards, boots, old SSDs, cables)
  without dropping any word.
- The busiest words have a search each: osfp, qsfp, mellanox, keysight, connectx, c9300, 800g, 100gbe,
  200gbe, 400gbe, 25gbe, 100gb, 200gb. On the first day their old groups had 24 to 334 new matches.
- The quieter broad words are in pairs or threes: emulex + bluefield; coriant + supernic + powerswitch;
  accelerator card + data center switch; vectorstar + viavi; ixia + infiniband.
- The part-number searches kept their words (3 to 6 per search); most get 1 to 10 new matches a day.

On 2026-12-16, 13 of the 53 still went over 12 (qsfp had 259 new matches, 800g 118, 100gbe 96, keysight 94),
so those 13 were replaced by 30, making 70 searches. Each split keeps the same words and only narrows the price:
- $100–300, $300–1,000 and $1,000 up: qsfp, 100gbe, keysight, mellanox.
- $100–500 and $500 up: 25gbe, c9300, connectx, powerswitch (now on its own), ixia + infiniband,
  vectorstar + viavi, and msn2201-cb2fc + msn4600-cs2ros + sn2010 + sn4600.
- `"100gb" -casio -g-shock` at $100–500 and $500 up (G-Shock watches and rings were getting in).
- `"800g" -elitedesk -elite -mini` at $100 up (all 12 shown that day were HP EliteDesk 800 G mini PCs).
- coriant + supernic at $100 up.

If a search keeps hitting 12 a day, split its price range again. A split search shows on the Alerts tab under
its words alone; the price range isn't in the name.

What's covered: the 151 Hot parts that were turned on that day, plus 16 broader words: vectorstar, viavi, ixia,
infiniband, emulex, bluefield, coriant, connectx, osfp, qsfp, supernic, powerswitch, 400gbe, 25gbe,
accelerator card, data center switch.

Left out on purpose (hidden or turned off in Hot parts): Nvidia, Alcatel lucent, Alcatel, synology, Rohde, A10,
Sonicwall, Juniper, Infinera, Dell. "A10 Networks" is covered.

How the searches are written:
- Several terms are joined into one search with eBay's OR form: `("term1","term2","term3")`.
- Each term is in quotes. Without them eBay runs part numbers together ("7060X6-64PE-F,SN5600" became
  "7060x6-64pe-5600").
- eBay accepts at most 8 terms, and it also turns down some searches with fewer ("Let's try that again"), with
  no clear rule. Searches of 3 or 4 terms always worked, so later ones use 4.
- Whole site, all categories, no location limit, $100 minimum price (`&_udlo=100` in the search link; a
  maximum is `&_udhi=500`). A word after a minus sign (`-casio`) leaves out titles that have it.

To add a part: search eBay for `("PART1","PART2")` with the price set to $100 minimum, then press the heart ("Save this search") next to the result
count. eBay turns email on by default. Check it under My eBay > Saved searches > More actions: it should say
"Stop email alerts".
