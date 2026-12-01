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
