# CONTRACT — Luxembourg News Aggregator

Single source of truth for every agent working on this repo. Do not deviate from the
schemas and paths below; other agents build against them in parallel.

## What this is

A static website (GitHub Pages) that aggregates news **about Luxembourg** from
**non-Luxembourgish** sources, in as many languages as possible (en, fr, de, es, zh,
ar, ru, ja, ko, pt, it, nl, pl, tr, el, hi, …). A Node.js fetcher runs hourly in
GitHub Actions, writes JSON, and the static frontend renders it.

## Repo layout

```
luxembourg-news/
├── CONTRACT.md              ← this file
├── package.json             ← type: module, Node >= 20
├── data/
│   └── sources.json         ← source config (written by research agent)
├── fetcher/
│   ├── fetch.js             ← entry point, run via `npm run fetch` (pipeline agent)
│   ├── lib/                 ← rss, bing, youtube, movies, tiktok, enrich, merge, translate, feeds, util
│   └── test/                ← offline unit tests + fixtures, run via `npm test`
├── public/                  ← the ENTIRE website; served as-is, this dir is the site root
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── feed-lb.xml          ← fetcher OUTPUT: RSS 2.0 feeds, one per UI language
│   ├── feed-de.xml            (see "Output feeds" below)
│   ├── feed-fr.xml
│   ├── feed-en.xml
│   └── data/
│       └── items.json       ← fetcher OUTPUT (committed; sample data during development)
└── .github/workflows/
    └── update.yml           ← hourly fetch + Pages deploy (pipeline agent)
```

Rules of engagement:
- **Frontend agent**: writes only inside `public/`, never touches `public/data/items.json`.
- **Research agent**: writes only `data/sources.json`.
- **Pipeline agent**: writes `fetcher/`, `package.json` deps, `.github/workflows/update.yml`, and the fetcher outputs `public/data/items.json` + `public/feed-{lb,de,fr,en}.xml`.

## Output file: `public/data/items.json`

```json
{
  "generatedAt": "2026-07-08T12:00:00Z",
  "meta": {                                  // pipeline bookkeeping, persisted run to run
    "lastTikTokAt": "2026-07-08T03:17:00Z",  // ISO time of the last TikTok/Apify attempt
                                             // (stamped on every attempt, incl. HTTP 402) —
                                             // the TikTok stage runs at most once per 24 h
    "lastTikTokResult": "ok: 12 kept"        // or "error: Apify HTTP 402 (credit exhausted) — skipped"
  },
  "items": [ Item, ... ]   // sorted by publishedAt desc, rolling 30-day window, max ~1500 items
                           // (movies appended after the news items, exempt from window/cap)
}
```

`meta` is optional for readers (absent in files written before v2); the frontend
must not depend on it. Unknown keys inside `meta` must be preserved by the fetcher.

### Item schema

```json
{
  "id": "sha1 hex of canonical url",
  "title": "string, original language, plain text",
  "url": "https://... (final article/video url). Google News items keep the opaque
          news.google.com/rss/articles/… redirect (we do NOT decode it); when a
          title-duplicate from another source (e.g. Bing) has the real publisher URL,
          dedupe copies it onto the kept item. Bing items always carry the real
          publisher URL — never a bing.com or news.google.com URL.",
  "source": "outlet name, e.g. \"BBC News\"",
  "sourceCountry": "ISO 3166-1 alpha-2 or \"\" if unknown",
  "sourceDomain": "publisher hostname without www., e.g. \"reuters.com\" — optional/may be absent
          or \"\" when unknown. Google News: from the feed's <source url>; Bing / outlets:
          from the real article URL; YouTube \"youtube.com\", TikTok \"tiktok.com\",
          movies \"quodb.com\"; history items are backfilled from their URL or from
          another item of the same outlet name. Frontend uses it for the favicon
          fallback (https://www.google.com/s2/favicons?domain=<sourceDomain>&sz=64).",
  "type": "article" | "video" | "tiktok" | "movie",
      // movie = film whose script mentions Luxembourg (QuoDB); publishedAt is the
      //         release year, exempt from the 30-day window/cap
      // tiktok = via Apify TikTok scraper; requires APIFY_TOKEN env (GitHub secret),
      //          stage skipped when absent; LU-region creators excluded
  "lang": "ISO 639-1 code of the item's language (TikTok: detected from the caption text with
          hashtags/emoji stripped — script + stopword heuristic; hashtag-only captions fall back
          to tiktok.lang, default \"en\"; re-detected for history items every run)",
  "publishedAt": "ISO-8601 UTC",
  "summary": "plain-text snippet, may be \"\" — strip HTML (feed snippet, else og:description
          from link-preview enrichment)",
  "imageUrl": "https://... or null (feed image / Bing <News:Image> thumbnail / og:image or
          twitter:image from link-preview enrichment; http upgraded to https)",
  // Signed CDN image URLs (TikTok `x-expires=<unix s>`) are set to null once expired,
  // on every run, so the frontend never receives a dead image.
  "enrichedAt": "ISO-8601 UTC — optional; set when link-preview enrichment fetched this item's
          page (success or failure), so it is not re-fetched every run. Absent = never tried.",
  "topics": ["politics"|"economy"|"finance"|"eu"|"sport"|"culture"|"travel"|"tech"|"other", ...],  // 1+ entries
  "translations": {                      // machine translations into the site UI languages
    "lb": { "title": "...", "summary": "..." },   // key omitted when it equals item.lang,
    "de": { ... }, "fr": { ... }, "en": { ... }   // or when translation hasn't succeeded yet
  }
}
```

### Translations

The fetcher translates each item's title + summary (trimmed to ~220 chars) into the
site UI languages **lb, de, fr, en** (`fetcher/lib/translate.js`). Cached per item in
`translations` and persisted through the history merge — only new items (or items
whose summary was newly filled by enrichment) cost requests. Best-effort.

Engine chain — each engine only handles what the previous one left untranslated:

1. **Claude** — only when env `ANTHROPIC_API_KEY` is set (GitHub secret). Official
   `@anthropic-ai/sdk`, `client.messages.parse` + `zodOutputFormat` (structured output),
   model from env `TRANSLATE_MODEL` (GitHub repo variable; default `claude-opus-5-5`,
   `claude-haiku-5-5` is much cheaper). Same-language batches of 20 items → all four
   languages per request. Stops for the run on auth/permission/model/rate-limit errors
   or 3 consecutive failures; caps: `TRANSLATE_MAX_CLAUDE_REQUESTS` (default 60).
2. **Google gtx** (`translate.googleapis.com/translate_a/single?client=gtx`, keyless) —
   grouped by `item.lang` with an explicit `sl=` (never `sl=auto` for a mixed batch),
   ~20 newline-joined lines per POST (inner newlines normalized), the returned line
   count is verified and a mismatching batch is split in half. Stops for the run
   after 5 consecutive HTTP 429s. Disable with `TRANSLATE_GTX=0`.

Total translation time budget per run: `TRANSLATE_BUDGET_MS` (default 10 min). With no
key the pipeline runs on gtx alone. On failure the frontend translates client-side
(gtx from the browser) or falls back to the original text plus an external translate
link. The frontend (`localStorage: letzworld-lang`, default `lb`) renders titles/summaries
in the chosen language and localizes all UI chrome from its `UI_STRINGS` dictionary.

### Link-preview enrichment (`fetcher/lib/enrich.js`)

For `type: "article"` items with a real publisher URL (not news.google.com / bing.com)
that lack `imageUrl` or `summary` and have no `enrichedAt`: GET the page once and read
`og:image` / `twitter:image` / `og:description` / `twitter:description` / `description`
meta tags. ≤150 items per run (newest first), concurrency 6, 8 s per page, ≤3 min
total; honest User-Agent (`LetzWorldBot/2.0 (link preview; +repo URL)`), no cookies, no
consent or bot-wall handling. Every attempted item gets `enrichedAt` (unless no host at
all answered, i.e. the runner is offline). Disable with `ENRICH=0`.

## Output feeds: `public/feed-{lb,de,fr,en}.xml`

RSS 2.0 (UTF-8, with `atom:link rel="self"`, `media:thumbnail` for images, `dc:creator`
= outlet), one per site UI language, rewritten every run. Latest 50 items by
`publishedAt` (movies excluded); `<title>`/`<description>` use
`translations[<lang>]` when present (or the original when `item.lang` is that
language), else the original text. `<link>` = item `url`, `<guid isPermaLink="false">`
= item `id`. Public URLs: `https://frenkesch-beep.github.io/luxembourg-news/feed-<lang>.xml`.

## Source config: `data/sources.json`

```json
{
  "googleNews": [
    { "lang": "zh", "hl": "zh-CN", "gl": "CN", "ceid": "CN:zh-Hans", "query": "卢森堡" }
  ],
  "bingNews": [                       // Bing News RSS, one entry per market (~16)
    { "lang": "en", "mkt": "en-US", "query": "Luxembourg" },
    { "lang": "zh", "mkt": "zh-TW", "query": "盧森堡" }   // zh-CN returns nothing (Bing China)
  ],
  "outlets": [
    { "name": "Politico Europe", "country": "BE", "lang": "en",
      "feedUrl": "https://...", "keywordFilter": true }
  ],
  "youtube": [
    { "lang": "en", "query": "Luxembourg news" }
  ],
  "excludeDomains": ["rtl.lu", "wort.lu", "tageblatt.lu", "luxtimes.lu", "delano.lu",
                     "paperjam.lu", "lessentiel.lu", "chronicle.lu", "virgule.lu", "..."],
  "excludeSources": ["rtl (luxembourg|letzebuerg|...)", "radio ?latina", "..."],  // case-insensitive
                     // regexes matched against source/channel NAMES (YouTube channels,
                     // Google News source names) — catches Luxembourgish media with no .lu URL
  "movies": { "queries": ["luxembourg"] },  // QuoDB subtitle search for type:"movie" items
  "tiktok": { "queries": ["luxembourg"], "resultsPerQuery": 15 },  // Apify; ≤ once per 24 h
  "keywords": {
    "en": ["luxembourg"], "de": ["luxemburg"], "zh": ["卢森堡"], "ar": ["لوكسمبورغ"], "...": []
  }
}
```

Google News RSS URL pattern:
`https://news.google.com/rss/search?q=<query>&hl=<hl>&gl=<gl>&ceid=<ceid>`

Bing News RSS URL pattern (`fetcher/lib/bing.js`):
`https://www.bing.com/news/search?q=<query>&format=rss&mkt=<mkt>&setlang=<lang part of mkt>`
— real publisher URL = the `url=` query parameter of `<link>` (items without one are
dropped); `<News:Image>` → `imageUrl` (entity-decoded, https, sized up to the feed's
`<News:ImageMaxWidth/Height>` via Bing's `w`/`h`/`c=7` thumbnail parameters, default 700×366); `<News:Source>` → `source`;
`<description>` → `summary`; real URL hostname → `sourceDomain`.

## Filtering rules (fetcher)

1. **Exclude Luxembourgish media**: drop any item whose resolved URL domain (or the
   `<source url>` element in Google News feeds / `sourceDomain`) ends in `.lu` or is in
   `excludeDomains`, or whose source name matches `excludeSources`.
2. **Relevance**: for outlet feeds with `keywordFilter: true`, keep only items whose
   title or summary contains a keyword for that feed's language (case-insensitive;
   also always check the `en`/`fr` spellings "luxembourg"/"luxemburg" as fallback).
   Google News search feeds and YouTube results are query-scoped but still must pass
   the same keyword check on title+summary.
3. **Dedupe**: by `id` (canonical URL) and additionally by normalized title
   (lowercase, strip punctuation/whitespace) — keep the earliest-fetched copy.
   **Cross-enrichment**: when a dropped duplicate has an `imageUrl`, `summary` or real
   publisher URL (+`sourceDomain`) the kept copy lacks, they are copied onto the kept
   copy (its `id` never changes).
4. **Topic tagging**: keyword-based heuristic on title+summary (multi-language keyword
   lists live in the fetcher). Default `["other"]`.
5. Merge with previous `items.json` (accumulate history), **re-apply rules 1 and the
   false-positive guard to the whole merged set** (cleans history written by older
   versions), backfill `sourceDomain`, drop items older than 30 days, cap at ~1500
   items, sort by `publishedAt` desc. Then link-preview enrichment, translation, write
   `items.json` and the RSS feeds. `fetch.js` always ends with `process.exit(0)` unless
   a fatal error occurs.
6. Any single feed failing must not fail the run — log and continue. YouTube scraping
   is best-effort; if the page layout breaks, skip videos silently.

## Frontend requirements (`public/`)

- Pure static: vanilla HTML/CSS/JS, **no build step, no external CDNs/fonts/scripts**.
- Fetches `data/items.json` with a relative path (works locally and on GitHub Pages).
- UI: type tabs (All / Articles / Videos), language filter chips (from data),
  topic chips, source dropdown, client-side text search, newest-first cards with
  source, country, relative time, summary, image (lazy, optional).
- Foreign-language cards: show original title; add a "translate" link →
  `https://translate.google.com/?sl=auto&tl=en&text=<urlencoded title>`.
- `dir="rtl"` on card text for `ar`/`fa`/`he` items.
- Light/dark via `prefers-color-scheme` plus manual toggle.
- Show `generatedAt` as "Last updated …" in the header.
- Accessible (semantic elements, focus states), responsive down to 375px.

## GitHub Actions (`update.yml`, `v2-preview.yml`)

`v2-preview.yml` (branch `v2-redesign` only, `contents: read`, no secrets, no push/deploy):
`npm ci` → `npm test` → timed `npm run fetch` → artifact `v2-data` with `items.json`,
`feed-*.xml`, `fetch.log`, `fetch-status.txt` (`exit=<code> elapsed=<s>s …`).

`update.yml`:

- Triggers: `schedule` (hourly cron), `workflow_dispatch`, `push` to `main`.
- Job 1: checkout → setup Node 20 → `npm ci` → `npm run fetch` (env: `APIFY_TOKEN`,
  `ANTHROPIC_API_KEY` secrets, `TRANSLATE_MODEL` repo variable — all optional) → commit
  `public/data/items.json` and `public/feed-{lb,de,fr,en}.xml` if changed (skip
  gracefully when no diff).
- Job 2 (needs job 1): upload `public/` via `actions/upload-pages-artifact` →
  `actions/deploy-pages`. Permissions: `contents: write`, `pages: write`, `id-token: write`.
