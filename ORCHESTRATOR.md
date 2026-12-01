# ORCHESTRATOR — "Lëtz World" v2 (redesign + images + translations)

You are the **orchestrator**. Do not build features yourself. Dispatch subagents
(different models per workstream), verify their output against the acceptance
criteria below, feed failures back, and **loop** until every criterion passes
(max 4 rounds), then open a pull request. Read `CONTRACT.md` first — it is the
binding data contract; extend it, don't break it.

Live site: https://frenkesch-beep.github.io/luxembourg-news/ · repo `frenkesch-beep/luxembourg-news`

## The loop

```
round = 1
while round <= 4:
    dispatch every workstream that still has failing criteria   (parallel where independent)
    run the VERIFY workstream                                      (fresh agent, never the builder)
    record results in PROGRESS.md (criterion → pass/fail + evidence)
    if all pass: break
    send each failing criterion + evidence back to the owning workstream
    round += 1
open PR (branch `v2-redesign`, never push to main, never merge) with
PROGRESS.md table + desktop/mobile/dark screenshots in the description
```

## Review findings (2026-12-01) — the "why"

Audit of the live data (1,618 items):
- **Translations broken**: 682 items untranslated. The free Google `gtx`
  endpoint now returns HTTP 429 to GitHub runners (last run: 531 requests,
  177 failed, bailed). Also a design bug: with `sl=auto` and a multi-language
  batch, Google detects ONE source language and leaves the other lines
  untranslated → batches must be grouped by `item.lang` with explicit `sl=`.
- **Images**: only 12/1618 items have an image. Google News RSS has none and
  its links are opaque `news.google.com/rss/articles/…` redirects.
  **Do NOT decode Google News redirects** (internal `batchexecute` API /
  spoofed consent cookies) — that approach was rejected as circumventing
  access controls. Use the legitimate routes below instead.
- **Summaries**: only 119 items have one.
- **YouTube**: was 0 videos — YouTube switched to compact dates ("19h ago")
  and a new `lockupViewModel` format. **Already fixed** in
  `fetcher/lib/youtube.js` + `parseRelativeDate` (tested: 15 videos/query
  with images, real dates, descriptions).
- **TikTok**: Apify returns HTTP 402 (monthly credit exhausted by hourly runs).
- **First impression**: no hero, no images, ~40 filter chips above the fold.

Probes already done (trust these):
- Bing News RSS works: `https://www.bing.com/news/search?q=<q>&format=rss&mkt=<mkt>&setlang=<ll>`
  → 10 items/query; real URL in the `url=` query param of `<link>`;
  `<News:Image>` thumbnail (decode `&amp;`, force https); `<News:Source>`;
  real `<description>` snippet. `zh-CN` returns nothing (Bing China separate).
- Browser-side gtx works: `fetch("https://translate.googleapis.com/translate_a/single?client=gtx&sl=<lang>&tl=<lb|de|fr|en>&dt=t&q=…")`
  from the github.io origin returns 200 with CORS; newline-joined lines come
  back newline-joined.

## Workstreams

### A — Data pipeline  (model: **opus**)
Files: `fetcher/**`, `data/sources.json`, `package.json`, `.github/workflows/update.yml`, `CONTRACT.md`.
1. `fetcher/lib/bing.js`: Bing News RSS source, config `bingNews: [{lang, mkt, query}]`
   for ~16 markets (en-US, en-GB, fr-FR, de-DE, es-ES, pt-BR, it-IT, nl-NL,
   pl-PL, ja-JP, ko-KR, ar-XA/ar-SA, tr-TR, sv-SE, ru-RU, zh-TW…). Same
   exclusion / keyword / false-positive rules as other sources.
2. `fetcher/lib/enrich.js`: link-preview enrichment — for items with a REAL
   URL (not news.google.com) missing `imageUrl` or `summary`, fetch the page
   and read `og:image` / `twitter:image` / `og:description`. Budget ≤150
   items/run, concurrency 6, 8 s timeout, ≤3 min total; set `enrichedAt` so
   failures aren't retried every run. Honest UA, no cookies.
3. Cross-enrichment in dedupe (`fetch.js`): when a title-duplicate has an
   image / summary / real URL that the kept copy lacks, copy them onto the kept copy.
4. Google News items: store `sourceDomain` (from `<source url>`) — the
   frontend uses it for a favicon fallback.
5. Rewrite `fetcher/lib/translate.js`: group by `item.lang`, explicit `sl`,
   newline-joined batches (~20 lines, normalize inner newlines), verify the
   returned line count (else split batch). Engine chain: **Claude** when
   `ANTHROPIC_API_KEY` is set (official `@anthropic-ai/sdk`,
   `client.messages.parse` + `zodOutputFormat`, model from env
   `TRANSLATE_MODEL`, default `claude-opus-5-5`; the owner may set
   `claude-haiku-5-5` to cut cost ~40×) → **gtx batched** fallback. Stop gtx
   after 5 consecutive 429s (don't burn the time budget).
6. TikTok: run at most once per 24 h (`meta.lastTikTokAt` in items.json),
   `resultsPerQuery` 15.
7. Write our own RSS feeds `public/feed-{lb,de,fr,en}.xml` (latest 50, translated titles).
8. Workflow: pass `ANTHROPIC_API_KEY` and `TRANSLATE_MODEL` (vars) env; keep `process.exit(0)` at the end of fetch.js.

### B — Frontend redesign  (model: **sonnet**)
Files: `public/index.html`, `public/styles.css`, `public/app.js` only. Vanilla, no build, no external CDNs/fonts.
1. **Hero / first impression**: masthead with live stats (stories · languages ·
   outlets · last updated, all localized), **top story** (large image card,
   newest item with image in last 48 h) + 4 secondary image stories.
2. "Who's writing about Luxembourg" strip: coverage by language as a compact
   bar list; clicking a bar filters the feed.
3. Feed: type tabs + search always visible; language/topic/source chips move
   into a collapsible **Filters** panel (chip count badge when active).
4. Cards: 16:9 image on top when `imageUrl` exists (lazy, `onerror` → fallback);
   fallback = tinted panel with flag emoji + favicon
   (`https://www.google.com/s2/favicons?domain=<sourceDomain>&sz=64`) + source name.
5. Date group headers: Today / Yesterday / This week / Earlier (localized).
6. **Client-side translation fallback**: for visible cards whose item lacks
   `translations[uiLang]`, batch by `item.lang` (explicit `sl`), ≤20 per
   request, cache in localStorage (`lw-tr-<lang>-<id>`), swap text in place,
   mark with the existing 🌐 tag. Fails silently.
7. **Saved stories** (bookmark toggle, localStorage) + "Saved" tab; **share**
   button (Web Share API, else copy link). RSS subscribe link in footer.
8. All new UI strings in all 4 `UI_STRINGS` dictionaries (lb/de/fr/en). Keep
   RTL, dark mode, 375 px layout, focus states.

### C — Verify  (model: **haiku** for checks, **sonnet** for screenshots/visual judgement)
Never the agent that built it. Produce `PROGRESS.md` with evidence per criterion.

## Acceptance criteria

| # | Criterion | How to check |
|---|---|---|
| 1 | `npm run fetch` exits 0 in < 15 min | run it |
| 2 | ≥ 40 % of items published in the last 7 days have `imageUrl`; 100 % of videos | node script on `public/data/items.json` |
| 3 | ≥ 40 % of last-7-day items have a non-empty `summary` | node script |
| 4 | ≥ 25 YouTube videos | node script |
| 5 | Zero items from excluded domains/sources, zero Vanderlei/landmark false positives | reuse `isFalsePositive` + `matchesExcludedSource` over the data |
| 6 | In each UI language, ≥ 95 % of the first 60 rendered cards show title text in that language (server or client translation) | headless browser (Playwright) on a local static server |
| 7 | No console errors; no horizontal scroll at 375 px; dark + light both render | headless browser |
| 8 | Hero shows a top story with a real image | screenshot |
| 9 | Bing items carry real publisher URLs (not bing.com/news.google.com) | node script |
| 10 | `CONTRACT.md` documents every new field (`sourceDomain`, `enrichedAt`, `meta`, feeds) | read it |

## Boundaries
- Work on branch `v2-redesign`; open a PR; **never push to `main`, never merge**.
- Don't create accounts, set secrets or spend money (the owner adds
  `ANTHROPIC_API_KEY` / tops up Apify). Code must degrade gracefully without them.
- No Google News redirect decoding, no consent-cookie spoofing, no CAPTCHA/bot-wall bypassing.
- Translation calls from CI use public endpoints politely (batched, backoff).
