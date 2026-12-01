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
│   ├── lib/                 ← rss, gdelt, gnmatch, bing (off), youtube, movies, tiktok, enrich, merge, translate, feeds, util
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
    ├── update.yml           ← hourly fetch + Pages deploy (pipeline agent)
    └── v2-preview.yml       ← v2-redesign only: fetch on a runner, commit outputs + preview/ logs back
```

**Everything is free.** No paid APIs, no API keys required: Google News RSS, GDELT
DOC 2.0, outlet RSS, YouTube search pages, QuoDB and gtx are keyless. TikTok uses the
owner's *free* Apify credit (optional `APIFY_TOKEN`) and is throttled to protect it.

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
                                             // the TikTok stage runs at most once per
                                             // tiktok.intervalDays (default 7 days)
    "lastTikTokResult": "ok: 12 kept",       // or "error: Apify HTTP 402 (credit exhausted) — skipped"
    "tiktokBackoffUntil": "2026-08-07T03:17:00Z", // optional; set to now + tiktok.backoffDaysOn402
                                             // (default 30 days) after an Apify HTTP 402 —
                                             // TikTok is skipped until then
    "publisherFeeds": {                      // feed-discovery cache (gnmatch.js), bounded to ~3000 keys
      "lemonde.fr": { "feed": "https://www.lemonde.fr/rss/une.xml", "checkedAt": "…" },
      "nofeed.example": { "feed": null, "checkedAt": "…" },   // "none": re-checked after 14 days
      "site:https://www.welt.de/themen/luxemburg/": { "feed": "…", "checkedAt": "…" } // siteUrl outlets
    }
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
          news.google.com/rss/articles/… redirect (we do NOT decode it) unless the real
          article is found legitimately: a title-duplicate from another source (dedupe
          copies its URL), or Google News matching (gnmatch.js, below) against GDELT
          articles / the publisher's own RSS feed. The item's id never changes. GDELT (and Bing, when enabled) items
          always carry the real publisher URL — never a bing.com or news.google.com URL.",
  "source": "outlet name, e.g. \"BBC News\"",
  "sourceCountry": "ISO 3166-1 alpha-2 or \"\" if unknown (GDELT: mapped from its English
          sourcecountry name, best effort)",
  "sourceDomain": "publisher hostname without www., e.g. \"reuters.com\" — optional/may be absent
          or \"\" when unknown. Google News: from the feed's <source url>; GDELT / Bing / outlets:
          from the real article URL; YouTube \"youtube.com\", TikTok \"tiktok.com\",
          movies \"quodb.com\"; history items are backfilled from their URL or from
          another item of the same outlet name. Frontend uses it for the favicon
          fallback (https://www.google.com/s2/favicons?domain=<sourceDomain>&sz=64).",
  "type": "article" | "video" | "tiktok" | "movie",
      // movie = film whose script mentions Luxembourg (QuoDB); publishedAt is the
      //         release year, exempt from the 30-day window/cap
      // tiktok = via Apify TikTok scraper; requires APIFY_TOKEN env (GitHub secret),
      //          stage skipped silently when absent; LU-region creators excluded.
      //          Sporadic to protect the owner's FREE Apify credit (never topped up):
      //          ≤ once per tiktok.intervalDays (7), one query × resultsPerQuery (10),
      //          after HTTP 402 skipped until meta.tiktokBackoffUntil (+30 days)
  "lang": "ISO 639-1 code of the item's language (TikTok: detected from the caption text with
          hashtags/emoji stripped — script + stopword heuristic; hashtag-only captions fall back
          to tiktok.lang, default \"en\"; re-detected for history items every run)",
  "publishedAt": "ISO-8601 UTC",
  "summary": "plain-text snippet, may be \"\" — strip HTML (feed snippet, else og:description
          from link-preview enrichment; GDELT items start with \"\" and get it from enrichment)",
  "imageUrl": "https://... or null (feed image / GDELT socialimage (https only) / Bing
          <News:Image> thumbnail / og:image or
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

Engine: **Google gtx only** (`translate.googleapis.com/translate_a/single?client=gtx`,
keyless, free) — grouped by `item.lang` with an explicit `sl=` (never `sl=auto` for a
mixed batch), ~20 newline-joined lines per POST (inner newlines normalized), the
returned line count is verified and a mismatching batch is split in half. Stops for
the run after 5 consecutive HTTP 429s (gtx is rate-limited on GitHub runner IPs).
Disable with `TRANSLATE_GTX=0`. There is no paid/LLM engine (the former Claude path,
`ANTHROPIC_API_KEY` / `TRANSLATE_MODEL`, was removed: everything must be free).

Total translation time budget per run: `TRANSLATE_BUDGET_MS` (default 10 min). Whatever
the runner leaves untranslated, the frontend translates client-side
(gtx from the browser) or falls back to the original text plus an external translate
link. The frontend (`localStorage: letzworld-lang`, default `lb`) renders titles/summaries
in the chosen language and localizes all UI chrome from its `UI_STRINGS` dictionary.

### Google News matching (`fetcher/lib/gnmatch.js`)

Runs after merge/window, before link-preview enrichment. Candidates: `type:"article"`
items of the last 7 days whose `url` is still a news.google.com redirect and which have
a `sourceDomain`. Google News redirect URLs are **never requested or decoded**.

1. **GDELT cross-match** (no network): against every article GDELT returned this run,
   including those dropped by the keyword rule — same site (equal host or subdomain)
   + fuzzy title.
2. **Publisher feeds**: the remaining candidates' domains, most candidates first, ≤ 40
   per run, concurrency 6, 8 s per request, ≤ 2 min: feed URL from
   `meta.publisherFeeds[domain]`, else discovered from the homepage's
   `<link rel="alternate" type="application/rss+xml|atom+xml">` (comment feeds skipped),
   else `/feed`, `/rss`, `/rss.xml`, `/feed.xml`, `/atom.xml`, `/index.xml`. "none" is cached
   and re-checked after 14 days; unreachable hosts are not cached; a cached feed that
   fails is forgotten (rediscovered next run). Honest User-Agent, no cookies.

Title matching: strip the " - Source" / " | Brand" suffix, lowercase, strip diacritics
and punctuation, collapse whitespace; match on equal normalized titles or token overlap
|A∩B| / max(|A|,|B|) ≥ 0.8 (word tokens; character bigrams for CJK/Thai; < 3 tokens
never fuzzy-match), and the article link must be on the item's own site. On a match:
`url` = real article URL, missing `imageUrl` (https) / `summary` copied (translations
reset when a summary is added); `id` unchanged. Items that end up sharing a URL are
merged (first kept). Log: `GN matching: X candidates, Y matched via publisher feeds, Z via
GDELT, domains probed D (feeds found F)`. Disable with `GNMATCH=0`.

### Link-preview enrichment (`fetcher/lib/enrich.js`)

For `type: "article"` items with a real publisher URL (not news.google.com / bing.com)
that lack `imageUrl` or `summary` and have no `enrichedAt` — mainly GDELT items, which
have real URLs but no snippet: GET the page once and read
`og:image` / `twitter:image` / `og:description` / `twitter:description` / `description`
meta tags. ≤250 items per run (newest first), concurrency 8, 8 s per page, ≤3 min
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
  "gdelt": {                          // GDELT DOC 2.0 API (free, keyless) — see below
    "enabled": true, "timespan": "2d", "maxrecords": 250, "gapMs": 10000, "retry429Ms": 15000,
    "timeoutMs": 20000, "budgetMs": 60000,
    "queries": [ { "lang": "en", "query": "(luxembourg OR luxemburg OR luxemburgo OR lussemburgo OR luksemburg OR lucembursko)" },
                 { "lang": "en", "query": "(lüksemburg OR люксембург OR … OR 卢森堡)" } ]  // 2nd only if 1st succeeded
  },
  "bingNewsEnabled": false,           // Bing is OFF: 0 requests unless true (or env BING=1)
  "bingNews": [                       // Bing News RSS, one entry per market (~16)
    { "lang": "en", "mkt": "en-US", "query": "Luxembourg" },
    { "lang": "zh", "mkt": "zh-TW", "query": "盧森堡" }   // zh-CN returns nothing (Bing China)
  ],
  "outlets": [                        // ~120 direct RSS/Atom feeds of foreign outlets
    { "name": "Politico Europe", "country": "BE", "lang": "en",
      "feedUrl": "https://...", "keywordFilter": true },   // generic feed → keyword-filtered
    { "name": "Der Spiegel – Luxemburg", "country": "DE", "lang": "de",
      "feedUrl": "https://www.spiegel.de/thema/luxemburg/index.rss", "keywordFilter": false },
                                       // Luxembourg topic/tag feed → every item kept (FP guard still applies)
    { "name": "Funds Europe", "country": "GB", "lang": "en",
      "siteUrl": "https://funds-europe.com/", "keywordFilter": true }   // feed autodiscovered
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
  "tiktok": { "queries": ["luxembourg"], "resultsPerQuery": 10,     // Apify (free credit):
              "intervalDays": 7, "backoffDaysOn402": 30 },           // ≤ once per 7 days
  "keywords": {
    "en": ["luxembourg"], "de": ["luxemburg"], "zh": ["卢森堡"], "ar": ["لوكسمبورغ"], "...": []
  }
}
```

Google News RSS URL pattern:
`https://news.google.com/rss/search?q=<query>&hl=<hl>&gl=<gl>&ceid=<ceid>`

GDELT DOC 2.0 URL pattern (`fetcher/lib/gdelt.js`):
`https://api.gdeltproject.org/api/v2/doc/doc?query=<q>&mode=artlist&format=json&maxrecords=250&timespan=2d&sort=datedesc`
— GDELT allows 1 request / 5 s per IP and GitHub runner IPs are shared (per-language
queries 5.5 s apart got HTTP 429), so: **one combined query per run** (all Latin
spellings, no `sourcelang`); a second (native-script) query only if the first
succeeded, ≥ `gapMs` (10 s) later. HTTP 429 → one retry after `retry429Ms` (15 s), then
the stage gives up quietly; a network error or non-JSON answer also ends the stage for
the run. Requests use `node:https` with a 20 s connect/response timeout (fetch's connect
timeout is fixed at 10 s); whole stage ≤ `budgetMs` (60 s), in parallel with the other
feeds. Mapping: `url` → `url` (real publisher URL), `socialimage` → `imageUrl` (https
only, empty skipped), `domain` → `sourceDomain`, readable `source` name derived from the
domain, `seendate` (`YYYYMMDDTHHMMSSZ`) → `publishedAt`, `language` (English name) →
ISO 639-1 `lang`, `sourcecountry` → `sourceCountry` (best effort), `summary` = "" (filled
by link-preview enrichment), `id` = sha1(url). Same exclusion / keyword / false-positive
rules — the keyword check runs on the **title only** (GDELT has no snippet and matches
the query against full text, so most drops are titles that never name Luxembourg);
items whose `sourcecountry` is Luxembourg are dropped too. Drops are counted per reason
(`invalid`, `aggregator`, `excludedDomain`, `excludedSource`, `luCountry`, `keyword`,
`falsePositive`, `duplicate`) and logged. Disable with `"enabled": false` or env `GDELT=0`.

Outlet feeds (`fetcher/lib/rss.js`): 10 s timeout per feed; a dead feed logs its error
and the run continues (the summary prints one `Outlets: … with errors — name (error); …`
line for pruning). `imageUrl` from enclosure / `media:content` / `media:thumbnail` /
`media:group` / `<image>` / first `<img>` in the content; `summary` from the item
snippet. An outlet may give `siteUrl` (a homepage or section/tag page) instead of
`feedUrl`: its feed is autodiscovered (`<link rel="alternate">`, else `<page>/feed/`, else
the common paths) and cached in `meta.publisherFeeds["site:<siteUrl>"]`; no feed →
error `no feed discovered`. `keywordFilter: false` marks a Luxembourg topic/tag feed: all items are kept,
unless fewer than 15 % of the feed's items name Luxembourg (dead tag URL redirected to a
generic feed), in which case it is keyword-filtered and flagged in the log.

**Bing News is disabled by default** (`bingNewsEnabled: false` → zero requests): from
GitHub Actions runner IPs Bing answers every market with an HTML page instead of RSS
(`HTTP 200 type=text/html bytes≈140000 rawItems=0`), so it only cost time. The code is
kept for local / future use (`bingNewsEnabled: true` or env `BING=1`).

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
   **Google News duplicates** (`removeGoogleNewsDuplicates` in `merge.js`, after Google News
   matching, on fresh + history items every run): a Google News item (news.google.com
   URL) whose title fuzzy-matches an article with a real URL — same normalization and
   token overlap as gnmatch.js (character bigrams for CJK), ≥ 0.8 on the same site or
   ≥ 0.9 across different outlets, same `lang`, published ≤ 7 days apart — is dropped.
   The real-URL item is kept and gains the translations it lacks (title-only ones only
   if it has no summary) and the topics it lacks. Log: `GN duplicates removed: N`.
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

`v2-preview.yml` (branch `v2-redesign` only, `contents: write`, no secrets, no Pages deploy):
`npm ci` → `npm test` → timed `npm run fetch` → copy `fetch.log` + `fetch-status.txt`
(`exit=<code> elapsed=<s>s …`) into `preview/` → artifact `v2-data` → commit
`public/data/items.json`, `public/feed-*.xml`, `preview/` as "Preview data …" and
`git push origin HEAD:v2-redesign` (with `git pull --rebase` retries). The push step is
guarded by `if: github.ref == 'refs/heads/v2-redesign'` and never pushes to `main`;
the push trigger's `paths` exclude `public/**` and `preview/**` (no loop).

`update.yml`:

- Triggers: `schedule` (hourly cron), `workflow_dispatch`, `push` to `main`.
- Job 1: checkout → setup Node 20 → `npm ci` → `npm run fetch` (env: optional `APIFY_TOKEN`
  secret — no other keys) → commit
  `public/data/items.json` and `public/feed-{lb,de,fr,en}.xml` if changed (skip
  gracefully when no diff).
- Job 2 (needs job 1): upload `public/` via `actions/upload-pages-artifact` →
  `actions/deploy-pages`. Permissions: `contents: write`, `pages: write`, `id-token: write`.
