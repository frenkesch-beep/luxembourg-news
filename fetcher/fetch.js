#!/usr/bin/env node
// Luxembourg News Aggregator — fetcher entry point.
// Fetches Google News locale feeds, GDELT DOC 2.0 (real publisher URLs), outlet
// RSS feeds, YouTube search results, QuoDB movies and (weekly, if credit allows)
// TikTok; Bing News is off by default (bingNewsEnabled). Filters per CONTRACT.md, merges with
// prior history, enriches link previews, translates, and writes
// public/data/items.json plus public/feed-{lb,de,fr,en}.xml.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  runPool, isExcludedItem, isFalsePositiveItem, detectTextLang, isExpiredSignedUrl,
} from './lib/util.js';
import { dedupe, backfillSourceDomains, removeGoogleNewsDuplicates } from './lib/merge.js';
import { fetchGoogleNews, fetchOutlet } from './lib/rss.js';
import { fetchBing } from './lib/bing.js';
import { fetchGdelt } from './lib/gdelt.js';
import { enrichItems } from './lib/enrich.js';
import { matchGoogleNewsItems, resolveSiteFeed } from './lib/gnmatch.js';
import { writeFeeds } from './lib/feeds.js';
import { fetchYouTube } from './lib/youtube.js';
import { fetchMovies } from './lib/movies.js';
import { fetchTikTok, tiktokPlan } from './lib/tiktok.js';
import { translateItems, SITE_LANGS } from './lib/translate.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const SOURCES_PATH = resolve(ROOT, 'data/sources.json');
const PUBLIC_DIR = resolve(ROOT, 'public');
const OUTPUT_PATH = resolve(PUBLIC_DIR, 'data/items.json');

const CONCURRENCY = 10;
const WINDOW_DAYS = 30;
const MAX_ITEMS = 1500;
const DAY_MS = 86400000;

async function main() {
  const t0 = Date.now();
  const sources = JSON.parse(await readFile(SOURCES_PATH, 'utf8'));
  const {
    googleNews = [], bingNews = [], outlets = [], youtube = [], excludeDomains = [], keywords = {},
    excludeSources = [], movies = null, tiktok = null, gdelt = null,
  } = sources;
  // Bing News serves an HTML page (0 RSS items) to GitHub runner IPs in every
  // market, so it is off unless explicitly enabled (config or env BING=1).
  const bingEnabled = sources.bingNewsEnabled === true || process.env.BING === '1';

  const { items: prior, meta: priorMeta } = await loadPrior();
  const meta = { ...priorMeta };

  const tk = tiktokPlan(tiktok, meta, !!process.env.APIFY_TOKEN, Date.now());
  const runTikTok = tk.run;

  // Build all feed tasks (RSS first, then YouTube, then movies).
  const tasks = [];
  for (const cfg of googleNews) tasks.push(() => fetchGoogleNews(cfg, keywords, excludeDomains, excludeSources));
  if (bingEnabled) {
    for (const cfg of bingNews) tasks.push(() => fetchBing(cfg, keywords, excludeDomains, excludeSources));
  } else if (bingNews.length) {
    console.log('Bing News: disabled (bingNewsEnabled=false) — 0 requests.');
  }
  for (const cfg of outlets) {
    tasks.push(async () => {
      // `siteUrl` outlets: feed autodiscovered from the page, cached in meta.
      if (!cfg.feedUrl && cfg.siteUrl) {
        let feedUrl = null;
        try { feedUrl = await resolveSiteFeed(cfg.siteUrl, meta); } catch { /* none */ }
        if (!feedUrl) return { source: cfg.name, kept: 0, dropped: 0, error: 'no feed discovered', items: [] };
        return fetchOutlet({ ...cfg, feedUrl }, keywords, excludeDomains);
      }
      return fetchOutlet(cfg, keywords, excludeDomains);
    });
  }
  for (const cfg of youtube) tasks.push(() => fetchYouTube(cfg, keywords, excludeSources));
  if (movies) tasks.push(() => fetchMovies(movies));
  if (runTikTok) tasks.push(() => fetchTikTok(tiktok, keywords, excludeSources));
  if (tiktok && !runTikTok && tk.reason) console.log(`TikTok: ${tk.reason} — skipped.`);

  // GDELT runs sequentially (≥ 5 s between requests) alongside the feed pool.
  const gdeltPromise = gdelt
    ? fetchGdelt(gdelt, keywords, excludeDomains, excludeSources).catch((e) => ({
      source: 'GDELT', kept: 0, dropped: 0, error: e.message, items: [], fetched: 0,
    }))
    : Promise.resolve(null);

  console.log(`Fetching ${tasks.length} feeds (concurrency ${CONCURRENCY})${gdelt ? ' + GDELT (1–2 queries)' : ''}…`);
  const results = await runPool(tasks, CONCURRENCY);
  const gdeltResult = await gdeltPromise;
  if (gdeltResult) results.push(gdeltResult);

  if (runTikTok) {
    const r = results.find((x) => x.source.startsWith('TikTok'));
    // Stamp every attempt (also 402 "credit exhausted") so the paid actor is
    // never called more often than tiktok.intervalDays.
    const nowIso = new Date().toISOString();
    meta.lastTikTokAt = nowIso;
    meta.lastTikTokResult = r?.error ? `error: ${r.error}` : `ok: ${r?.kept ?? 0} kept`;
    if (r?.status === 402) {
      meta.tiktokBackoffUntil = new Date(Date.now() + tk.backoffDays * DAY_MS).toISOString();
      console.log(`TikTok: Apify HTTP 402 — backing off until ${meta.tiktokBackoffUntil}.`);
    }
  }

  // Collect fresh items.
  const fresh = [];
  for (const r of results) fresh.push(...r.items);

  // Merge with prior history (discard sample data). Prior items FIRST: dedupe
  // keeps the first occurrence, and the earliest-fetched copy must win (contract
  // rule 3) — Google News re-issues new redirect URLs for the same story, so a
  // fresh copy winning the title-dedupe would discard the cached translations.
  const merged = [...prior, ...fresh];

  // Re-apply exclusion + false-positive rules to the WHOLE merged set, so
  // history written by older fetcher versions (or before a pattern was added
  // to sources.json) is cleaned up too.
  let filteredOut = 0;
  const clean = merged.filter((it) => {
    if (!it || !it.id || !it.url) return false;
    if (isExcludedItem(it, excludeDomains, excludeSources) || isFalsePositiveItem(it)) {
      filteredOut++;
      return false;
    }
    return true;
  });

  const deduped = dedupe(clean);
  backfillSourceDomains(deduped);
  const repaired = repairItems(deduped, tiktok);

  // Rule 5: 30-day window, sort desc, cap. Movies are timeless (publishedAt is
  // the film's release year) — exempt from the window and the cap.
  const cutoff = Date.now() - WINDOW_DAYS * 86400000;
  const now = Date.now();
  const movieItems = deduped.filter((it) => it.type === 'movie');
  let items = deduped.filter((it) => {
    if (it.type === 'movie') return false;
    const t = Date.parse(it.publishedAt);
    return !isNaN(t) && t >= cutoff && t <= now + 86400000; // tolerate slight clock skew
  });
  items.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  if (items.length > MAX_ITEMS) items = items.slice(0, MAX_ITEMS);
  movieItems.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  items = [...items, ...movieItems];

  // Real URLs for Google News items, legitimately: GDELT cross-match + the
  // publishers' own RSS feeds (never decoding news.google.com redirects).
  console.log('\nMatching Google News items to publisher articles…');
  const gstats = await matchGoogleNewsItems(items, meta, gdeltResult?.allArticles || [], { excludeDomains });
  items = dropUrlDuplicates(items);
  // Hide Google News copies of stories we already have from a real source
  // (fresh + history, every run).
  const gnDup = removeGoogleNewsDuplicates(items);
  items = gnDup.items;
  const gnDupLine = `GN duplicates removed: ${gnDup.removed}`;
  console.log(gnDupLine);
  const gnLine = `GN matching: ${gstats.candidates} candidates, ${gstats.viaFeeds} matched via publisher feeds, ` +
    `${gstats.viaGdelt} via GDELT, domains probed ${gstats.domainsProbed} (feeds found ${gstats.feedsFound})`;
  console.log(gnLine);

  // Link previews (og:image / og:description) for real-URL items lacking them.
  console.log('\nEnriching link previews…');
  const estats = await enrichItems(items);

  // Translate titles/summaries into the site UI languages (cached per item).
  console.log(`\nTranslating into site languages (${SITE_LANGS.join(', ')})…`);
  const tstats = await translateItems(items);

  const generatedAt = new Date().toISOString();
  const output = { generatedAt, meta, items };
  await writeFile(OUTPUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  await writeFeeds(items, PUBLIC_DIR, generatedAt);

  // Where did this run's fresh videos go? (fetch → filters → dedupe → window/cap)
  const freshVideoIds = new Set(fresh.filter((it) => it.type === 'video').map((it) => it.id));
  const countIn = (list) => list.filter((it) => freshVideoIds.has(it.id)).length;
  const ytReasons = {};
  for (const r of results) {
    for (const [k, v] of Object.entries(r.dropReasons || {})) ytReasons[k] = (ytReasons[k] || 0) + v;
  }
  const videoFunnel = {
    fetched: freshVideoIds.size,
    afterFilters: countIn(clean),
    afterDedupe: countIn(deduped),
    inOutput: countIn(items),
    fetchDropReasons: ytReasons,
  };

  let gdeltStats = null;
  if (gdeltResult) {
    const gIds = new Set(gdeltResult.items.map((it) => it.id));
    const gOut = items.filter((it) => gIds.has(it.id));
    gdeltStats = {
      fetched: gdeltResult.fetched || 0,
      kept: gdeltResult.kept || 0,
      withImage: gdeltResult.items.filter((it) => it.imageUrl).length,
      inOutput: gOut.length,
      outWithSummary: gOut.filter((it) => it.summary).length,
      reasons: gdeltResult.reasons || {},
      error: gdeltResult.error,
      seconds: gdeltResult.seconds,
    };
  }

  printSummary(results, items, {
    tstats, estats, filteredOut, repaired, videoFunnel, gdeltStats, outletCfgs: outlets, gnLine, gnDupLine,
    seconds: (Date.now() - t0) / 1000,
  });
}

// Per-run fixes applied to fresh AND history items:
//  - TikTok `lang` re-detected from the caption text (older runs tagged nearly
//    every caption "fr" because "luxembourg" is a French keyword);
//  - signed CDN image URLs past their `x-expires` are dropped so the frontend
//    never receives a dead image (it falls back to its favicon panel).
function repairItems(items, tiktokCfg) {
  let relabeled = 0;
  let expired = 0;
  for (const it of items) {
    if (it.type === 'tiktok') {
      const lang = detectTextLang(`${it.title || ''} ${it.summary || ''}`, (tiktokCfg && tiktokCfg.lang) || 'en');
      if (lang !== it.lang) { it.lang = lang; relabeled++; }
    }
    if (it.imageUrl && isExpiredSignedUrl(it.imageUrl)) { it.imageUrl = null; expired++; }
  }
  return { relabeled, expired };
}

// After Google News matching an item may now share its real URL with another
// item (e.g. a GDELT copy whose title differed slightly). Keep the first,
// copying over an image / summary it lacks.
function dropUrlDuplicates(items) {
  const seen = new Map();
  const out = [];
  for (const it of items) {
    const key = it.type === 'movie' ? `movie:${it.id}` : it.url;
    const kept = seen.get(key);
    if (kept) {
      if (!kept.imageUrl && it.imageUrl) kept.imageUrl = it.imageUrl;
      if (!kept.summary && it.summary) { kept.summary = it.summary; kept.translations = { ...(it.translations || {}) }; }
      continue;
    }
    seen.set(key, it);
    out.push(it);
  }
  return out;
}

async function loadPrior() {
  try {
    const raw = JSON.parse(await readFile(OUTPUT_PATH, 'utf8'));
    const items = Array.isArray(raw.items) ? raw.items : [];
    const meta = raw.meta && typeof raw.meta === 'object' && !Array.isArray(raw.meta) ? raw.meta : {};
    // Discard sample seed data (ids start with "sample").
    const real = items.filter((it) => it && typeof it.id === 'string' && !it.id.startsWith('sample'));
    if (real.length !== items.length) {
      console.log(`Discarded ${items.length - real.length} sample items from prior output.`);
    }
    return { items: real, meta };
  } catch {
    return { items: [], meta: {} };
  }
}

function printSummary(results, items, {
  tstats, estats, filteredOut, repaired, videoFunnel, gdeltStats, outletCfgs = [], gnLine = '', gnDupLine = '', seconds,
}) {
  console.log('\n=== Feed summary ===');
  const pad = (s, n) => String(s).padEnd(n);
  console.log(`${pad('SOURCE', 26)} ${pad('KEPT', 6)} ${pad('DROPPED', 8)} ERROR`);
  let totalErrors = 0;
  for (const r of results) {
    if (r.error) totalErrors++;
    console.log(`${pad(r.source, 26)} ${pad(r.kept, 6)} ${pad(r.dropped, 8)} ${r.error ? 'ERR: ' + r.error : ''}`);
  }

  const byLang = {};
  const byType = {};
  for (const it of items) {
    byLang[it.lang] = (byLang[it.lang] || 0) + 1;
    byType[it.type] = (byType[it.type] || 0) + 1;
  }
  const weekAgo = Date.now() - 7 * 86400000;
  const recent = items.filter((it) => it.type !== 'movie' && Date.parse(it.publishedAt) >= weekAgo);
  const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : 'n/a');
  console.log('\n=== Output ===');
  console.log(`Total items: ${items.length}  (history items removed by exclusion/false-positive filters: ${filteredOut})`);
  console.log(`Languages (${Object.keys(byLang).length}):`, JSON.stringify(byLang));
  console.log('Types:', JSON.stringify(byType));
  console.log(`Last 7 days: ${recent.length} items — image ${pct(recent.filter((i) => i.imageUrl).length, recent.length)}, ` +
    `summary ${pct(recent.filter((i) => i.summary).length, recent.length)}, ` +
    `sourceDomain ${pct(recent.filter((i) => i.sourceDomain).length, recent.length)}`);
  console.log(`Feeds with errors: ${totalErrors}/${results.length}`);
  if (gdeltStats) {
    console.log(`GDELT: ${gdeltStats.fetched} fetched, kept ${gdeltStats.kept}, with image ${gdeltStats.withImage}` +
      ` (in output ${gdeltStats.inOutput}, with summary ${gdeltStats.outWithSummary}` +
      `${gdeltStats.seconds != null ? `; ${gdeltStats.seconds.toFixed(0)} s` : ''})` +
      ` — dropped by reason ${JSON.stringify(gdeltStats.reasons)}${gdeltStats.error ? ` — ${gdeltStats.error}` : ''}`);
  }
  if (gnLine) console.log(gnLine);
  if (gnDupLine) console.log(gnDupLine);
  const outletNames = new Set(outletCfgs.map((o) => o.name));
  const outletResults = results.filter((r) => outletNames.has(r.source));
  const outletErrors = outletResults.filter((r) => r.error);
  console.log(`Outlets: ${outletResults.length} feeds, ${outletResults.reduce((n, r) => n + r.kept, 0)} items kept, ` +
    `${outletErrors.length} with errors` +
    (outletErrors.length ? ` — ${outletErrors.map((r) => `${r.source} (${r.error})`).join('; ')}` : ''));
  const generic = outletResults.filter((r) => r.note);
  if (generic.length) console.log(`Outlet topic feeds that look generic: ${generic.map((r) => r.source).join('; ')}`);
  if (videoFunnel) {
    console.log(`Videos: fetched ${videoFunnel.fetched} → after filters ${videoFunnel.afterFilters} → ` +
      `after dedupe ${videoFunnel.afterDedupe} → in output ${videoFunnel.inOutput}; ` +
      `dropped at fetch by reason ${JSON.stringify(videoFunnel.fetchDropReasons)}`);
  }
  if (repaired) {
    console.log(`Repairs: ${repaired.relabeled} TikTok language labels fixed, ${repaired.expired} expired signed image URLs dropped`);
  }
  if (estats) {
    console.log(`Link previews: ${estats.attempted}/${estats.candidates} candidates fetched — ` +
      `+${estats.images} images, +${estats.summaries} summaries, ${estats.failed} failed` +
      (estats.attempted && !estats.stamped ? ' (no host reachable — not stamped, will retry)' : ''));
  }
  if (tstats) {
    const fully = items.filter((it) =>
      SITE_LANGS.every((l) => l === it.lang || it.translations?.[l]?.title)
    ).length;
    console.log(
      `Translations [${tstats.engines.join(' → ') || 'none needed'}]: ${tstats.translated} new ` +
        `(gtx ${tstats.byEngine.gtx}; ${tstats.requests} requests, ` +
        `${tstats.failures} failed${tstats.gtxBlocked ? ', gtx rate-limited' : ''}, ${tstats.skipped} deferred) — ` +
        `${fully}/${items.length} items fully translated`
    );
  }
  console.log(`Done in ${seconds.toFixed(1)} s.`);
}

main()
  .then(() => {
    // Force exit: lingering keep-alive sockets (Apify/undici) can hold the
    // event loop open indefinitely after all work is done.
    process.exit(0);
  })
  .catch((e) => {
    console.error('Fatal:', e);
    process.exit(1);
  });
