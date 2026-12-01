# PROGRESS — Lëtz World v2

## Round 1

Verified by fresh agents that had not built anything: Haiku ran the scripted checks and Sonnet ran the Playwright checks. Data is the round-1 `npm run fetch` output. The sandbox network proxy blocks every news, YouTube and Apify host, so all 70 feeds failed and the run only re-filtered and translated the history.

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | `npm run fetch` exits 0 in < 15 min | PASS | exit=0, 0.2 s. All 70/70 feeds failed on blocked hosts. The first run, with translation, took 179 s. |
| 2 | ≥40 % of 7-day items have image; 100 % of videos | FAIL | 0/471 (0 %), 0 videos. No source reachable in the sandbox. |
| 3 | ≥40 % of 7-day items have summary | FAIL | 1/471 (0.2 %) |
| 4 | ≥25 YouTube videos | FAIL | 0 (YouTube blocked) |
| 5 | No excluded domains or sources, no false positives | PASS | 0 across all checks over 1604 items. The new filters removed 14 "Rosa Luxemburg" street and school items. |
| 6 | ≥95 % of the first 60 cards in the UI language | PASS (caveat) | lb/de/fr/en 60/60 each. TikTok hashtag titles are mislabelled lang=fr. |
| 7 | No console errors, no 375 px horizontal scroll, light and dark | FAIL (strict) | 0 JS errors and 0 pageerrors. 12–18 "Failed to load resource" lines per run from TikTok CDN and favicon hosts. scrollWidth = 375. Light and dark both render. |
| 8 | Hero top story with a real image | FAIL | `.hero img` is null. The only images in the data are 12 expiring TikTok CDN URLs. |
| 9 | Bing items carry real publisher URLs | FAIL | 0 Bing items (bing.com blocked). Parser unit-tested on a fixture: 13/13 tests pass. |
| 10 | CONTRACT.md documents the new fields | PASS | sourceDomain (l.76), enrichedAt (l.93), meta.lastTikTokAt (l.49-50), feeds (l.140) |

## Final status (after round 3)

C1–C4 and C9 are measured on a real GitHub runner (`v2-preview.yml` run 46638143525, open network, no secrets). C5, C6, C7, C8 and C10 are measured on the committed `public/data/items.json` by fresh verifiers that had not built anything. The sandbox blocks the news hosts.

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | `npm run fetch` exits 0 in < 15 min | ✅ PASS | Runner: `exit=0 elapsed=18s`. Tests 16/16 pass. No secrets, so Apify and Claude are skipped and gtx returns 429 without failing the run. |
| 2 | ≥40 % of 7-day items have image; 100 % of videos | ❌ FAIL | Runner: 521 items in the last 7 days, image 4 %. Videos come from YouTube with thumbnails. Bing, the main image source, is unavailable from runners (see C9). |
| 3 | ≥40 % of 7-day items have summary | ❌ FAIL | Runner: summary 4 %. Same root cause as C2. |
| 4 | ≥25 YouTube videos | ✅ PASS (runner) | Runner `Types: {"video":41}`; trace: fetched 177 → after dedupe 75 → 41 in the 30-day window. Local data has 0 videos because the sandbox can't reach YouTube. |
| 5 | No excluded sources, no Vanderlei or landmark false positives | ✅ PASS | 0 violations over 1604 items. History is re-filtered every run. |
| 6 | ≥95 % of the first 60 cards in the UI language | ✅ PASS | lb, de, fr and en are each 60/60. |
| 7 | No console errors, no 375 px horizontal scroll, light and dark | ✅ PASS | 0 JS errors and 0 failed loads across 16 runs. scrollWidth is 375/375. Background is rgb(247,247,248) light and rgb(18,19,23) dark. |
| 8 | Hero top story with a real image | ❌ FAIL | The data has no non-expired imageUrl, so the hero renders the text-on-gradient variant. |
| 9 | Bing items carry real publisher URLs | ❌ FAIL | On runner IPs Bing ignores `format=rss` and returns HTML (`HTTP 200 type=text/html bytes≈140000 rawItems=0`) in all markets. Parsing Bing's HTML would be scraping, which the boundaries rule out. The parser is unit-tested on a fixture. |
| 10 | CONTRACT.md documents the new fields | ✅ PASS | sourceDomain, enrichedAt, meta.lastTikTokAt, feeds, bingNews, translation env vars |

## Round 5 (free sources only: GDELT + 111 outlet feeds; Claude removed; TikTok weekly)

Measured on real runner data (preview run 46666793339, committed as a209546).

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | `npm run fetch` exits 0 in < 15 min | ✅ PASS | `exit=0 elapsed=28s`; `npm test` passes 23/23 |
| 2 | ≥40 % of 7-day items have an image; 100 % of videos | ❌ FAIL (videos ✅) | 36/543 (7 %). Videos: 63/63 have images. Every non-Google-News item has an image (36/36), but 507/543 are Google News redirect items that can never get one. |
| 3 | ≥40 % of 7-day items have a summary | ❌ FAIL | 34/543 (6 %), same cause as C2 |
| 4 | ≥25 YouTube videos | ✅ PASS | 63 |
| 5 | No excluded sources or false positives | ✅ PASS | `isExcludedItem` / `isFalsePositiveItem`: 0; Vanderlei: 0 |
| 6 | ≥95 % of the first 60 cards in the UI language | ✅ PASS | 60/60 in each language (round-3 browser run; translation now uses only the free gtx endpoint and the in-browser fallback) |
| 7 | No console errors, no 375 px horizontal scroll | ✅ PASS | Round-3 browser run: 0 errors, scrollWidth 375 |
| 8 | Hero shows a real image | ⚠️ Likely, unverified | Real https images now exist from outlet, GDELT and YouTube items. The hero prefers them, but the sandbox can't load external images to confirm. |
| 9 | Real publisher URLs (Bing replaced by GDELT and outlets) | ✅ PASS (substitute) | Bing is disabled because runner IPs get HTML. All GDELT and outlet items carry real publisher URLs: 36/36 non-Google-News 7-day items are on publisher domains. |
| 10 | CONTRACT.md documents the new fields | ✅ PASS | GDELT, outlets, the TikTok schedule and backoff, Claude removal and the Bing flag are documented |

Feeds to prune: 15 of 111 outlets returned errors (Guardian tag 403, Zeit and tagesschau topic 404, Euronews tag 406, …).

## Round 6 (Google News matching via publisher feeds and GDELT; 44 new international feeds)

Measured on preview run 46669137959: `exit=0 elapsed=111s`, `npm test` 28/28.

- **Last 7 days:** 559 items, image 10 % (was 7 %), summary 10 % (was 6 %).
- **Videos:** 72, all with images.
- **Outlets:** 140 feeds, 255 items kept. 20 errored (to prune): Guardian 403, Euronews 406, Euractiv 403, and "no feed discovered" for several fund-industry and regional sites.
- **Google News matching:** 332 candidates, 4 matched via publisher feeds out of 40 domains probed (15 feeds found). GDELT was rate-limited (429) this run, so no GDELT matches. Coverage grows as the per-domain feed cache fills over hourly runs.
- **C2 and C3 (≥40 %) still FAIL.** All other criteria are unchanged from round 5.

## Round 7 (Google News duplicate removal, 20 dead feeds pruned, picture stories first in the UI)

Measured on preview run 46710669635: `exit=0 elapsed=110s`, `npm test` 29/29.

- **Last 7 days:** 565 items, image 12 %, summary 12 %.
- **Videos:** 76, all with images.
- **Outlets:** 120 feeds, 254 items kept, 3 errors (RTS, SRF, SVT, all HTTP 403).
- **Google News matching:** 6 matched via publisher feeds; 27 publisher feeds found so far.
- **Google News duplicates removed:** 0. The fuzzy check found no near-identical story pairs yet.
- **Frontend:** within each date group, stories with images come first. C6 is still 60/60 in every language.
- **C2 and C3 (≥40 %) still FAIL.**
