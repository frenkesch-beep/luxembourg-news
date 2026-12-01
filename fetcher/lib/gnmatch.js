// Google News items carry an opaque news.google.com redirect URL, which we
// deliberately do NOT decode. This stage finds the real article legitimately,
// from data the publishers publish themselves:
//
//  1. GDELT cross-match: every article GDELT returned this run (including
//     those our keyword rule dropped — they are still real articles) is
//     matched on same domain + fuzzy title.
//  2. Publisher-feed matching: for the outlets (sourceDomain) of recent Google
//     News items, discover the publisher's own public RSS/Atom feed (homepage
//     <link rel="alternate">, else /feed, /rss, /rss.xml …), cache it per
//     domain in meta.publisherFeeds, fetch it and match titles.
//
// On a match the item's `url` becomes the real article URL (its `id` stays
// stable) and a missing image / summary is copied; link-preview enrichment
// then fills the rest. Politeness: honest User-Agent, no cookies, ≤ 40
// domains per run, concurrency 6, 8 s per request, ≤ 2 min total.
import { domainOf, isAggregatorUrl, isExcludedDomain, decodeEntities } from './util.js';
import { parseFeedEntries } from './rss.js';

export const GNMATCH_DEFAULTS = {
  maxDomains: 40,
  concurrency: 6,
  timeoutMs: 8000,
  budgetMs: 120000,
  recentDays: 7,
  noneRecheckDays: 14,
  maxCacheEntries: 3000,
  minOverlap: 0.8,
};

const UA = 'LetzWorldBot/2.0 (feed discovery; +https://github.com/frenkesch-beep/luxembourg-news)';
const COMMON_FEED_PATHS = ['/feed', '/rss', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml'];
const DAY = 86400000;

// ---------------------------------------------------------------- titles --

// Strip a trailing " - Source" / " | Source" / " – Source" suffix (Google News
// appends the outlet name; publisher <title>s often append their brand too).
export function stripTitleSuffix(title, source = '') {
  let t = String(title || '').trim();
  if (source) {
    const esc = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\s+[-–—|·:]\\s+${esc}\\s*$`, 'i'), '');
  }
  // Generic: a short last segment after " - " / " | " that looks like a brand.
  const m = t.match(/^(.{20,}?)\s+[-–—|]\s+([^-–—|]{2,40})$/);
  if (m && m[2].split(/\s+/).length <= 5) t = m[1];
  return t.trim();
}

export function normalizeForMatch(title) {
  return decodeEntities(String(title || ''))
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')                 // diacritics
    .replace(/[^\p{L}\p{N}]+/gu, ' ')        // punctuation → space
    .replace(/\s+/g, ' ')
    .trim();
}

// Word tokens; for scripts written without spaces (CJK) character bigrams.
export function titleTokens(norm) {
  const words = norm.split(' ').filter(Boolean);
  if (words.length >= 3 || !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(norm)) {
    return new Set(words);
  }
  const s = norm.replace(/ /g, '');
  const grams = new Set();
  for (let i = 0; i < s.length - 1; i++) grams.add(s.slice(i, i + 2));
  return grams;
}

// Precomputed comparison key for a title (normalized form + token set).
export function titleKey(title) {
  const norm = normalizeForMatch(title);
  return { norm, compact: norm.replace(/ /g, ''), tokens: titleTokens(norm) };
}

// Similarity in [0,1] of two title keys: 1 for equal normalized titles, else
// token overlap |A∩B| / max(|A|,|B|) (titles with < 3 tokens never fuzzy-match).
export function keySimilarity(ka, kb) {
  if (!ka.norm || !kb.norm) return 0;
  if (ka.norm === kb.norm || ka.compact === kb.compact) return 1;
  const A = ka.tokens;
  const B = kb.tokens;
  if (A.size < 3 || B.size < 3) return 0;
  let common = 0;
  for (const t of A) if (B.has(t)) common++;
  return common / Math.max(A.size, B.size);
}

// Similarity in [0,1] of two titles (strict: ≥ 0.8 means ≥ 80 % shared tokens).
export function titleSimilarity(a, b) {
  return keySimilarity(titleKey(a), titleKey(b));
}

// Same outlet: equal hosts or one a subdomain of the other (www./edition.).
export function sameSite(a, b) {
  if (!a || !b) return false;
  return a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
}

// Best entry for an item among `entries` [{ title, link, imageUrl?, summary? }].
export function findMatch(item, entries, minOverlap = GNMATCH_DEFAULTS.minOverlap) {
  const want = stripTitleSuffix(item.title, item.source);
  let best = null;
  let bestScore = 0;
  for (const e of entries) {
    if (!e || !e.link || !e.title) continue;
    const d = domainOf(e.link);
    if (!d || isAggregatorUrl(e.link) || !sameSite(d, item.sourceDomain)) continue;
    const score = Math.max(titleSimilarity(want, e.title), titleSimilarity(want, stripTitleSuffix(e.title)));
    if (score >= minOverlap && score > bestScore) { best = e; bestScore = score; }
  }
  return best;
}

// --------------------------------------------------------- autodiscovery --

// <link rel="alternate" type="application/rss+xml|atom+xml" href="…"> URLs
// from a homepage, resolved against `baseUrl`, RSS first.
export function discoverFeedLinks(html, baseUrl) {
  const out = [];
  const head = String(html || '').split(/<\/head>/i)[0];
  for (const tag of head.match(/<link\b[^>]*>/gi) || []) {
    const attrs = {};
    const re = /([a-zA-Z:_-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
    let m;
    while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? '');
    const rel = (attrs.rel || '').toLowerCase().split(/\s+/);
    const type = (attrs.type || '').toLowerCase();
    if (!rel.includes('alternate') || !/application\/(rss|atom)\+xml/.test(type) || !attrs.href) continue;
    if (/comments/i.test(attrs.title || '') || /comments/i.test(attrs.href)) continue;
    try {
      const u = new URL(attrs.href, baseUrl).href;
      if (!out.includes(u)) out.push(u);
    } catch { /* ignore */ }
  }
  return out.sort((a, b) => Number(/atom/i.test(a)) - Number(/atom/i.test(b)));
}

function looksLikeFeed(body) {
  return /<(rss|feed|rdf:RDF)\b/i.test(String(body).slice(0, 2000));
}

async function get(url, timeoutMs, fetchImpl) {
  const res = await fetchImpl(url, {
    redirect: 'follow',
    headers: {
      'User-Agent': UA,
      Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.5',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = res.ok ? (await res.text()).slice(0, 2_000_000) : '';
  return { ok: res.ok, status: res.status, url: res.url || url, body };
}

// Find and fetch the feed of a page (homepage or section/tag page): its
// <link rel="alternate"> feeds, else <page>/feed/ (WordPress section feeds),
// else common paths at the origin. Returns { feedUrl, entries, reached }.
export async function discoverFeed(home, opts, fetchImpl = fetch, deadline = Date.now() + 30000) {
  const tryFeed = async (url) => {
    if (Date.now() > deadline) return null;
    try {
      const r = await get(url, opts.timeoutMs, fetchImpl);
      reached = true;
      if (!r.ok || !looksLikeFeed(r.body)) return null;
      const entries = await parseFeedEntries(r.body);
      return entries.length ? { feedUrl: url, entries } : null;
    } catch {
      return null;
    }
  };
  let homeUrl = home;
  let reached = false; // did the host answer at all? (else don't cache "none")
  try {
    const r = await get(home, opts.timeoutMs, fetchImpl);
    reached = true;
    if (r.ok) {
      homeUrl = r.url;
      for (const link of discoverFeedLinks(r.body, r.url).slice(0, 3)) {
        const f = await tryFeed(link);
        if (f) return f;
      }
    }
  } catch { /* fall through to common paths */ }
  let origin = '';
  let paths = [];
  try {
    const u = new URL(homeUrl);
    origin = u.origin;
    if (u.pathname !== '/') paths.push(u.origin + u.pathname.replace(/\/?$/, '/') + 'feed/');
  } catch { return { feedUrl: null, entries: [], reached }; }
  paths = paths.concat(COMMON_FEED_PATHS.map((p) => origin + p));
  for (const p of paths) {
    const f = await tryFeed(p);
    if (f) return f;
  }
  return { feedUrl: null, entries: [], reached };
}

// ------------------------------------------------------------------ apply --

function applyMatch(item, e, excludeDomains) {
  if (isExcludedDomain(domainOf(e.link), excludeDomains)) return false; // never point at Luxembourgish media
  item.url = e.link;
  if (!item.imageUrl && e.imageUrl && /^https:\/\//i.test(e.imageUrl)) item.imageUrl = e.imageUrl;
  const title = (item.title || '').trim().toLowerCase();
  if (!item.summary && e.summary && e.summary.toLowerCase() !== title) {
    item.summary = e.summary;
    item.translations = {}; // redo with the summary
  }
  return true;
}

// Mutates items (and meta.publisherFeeds). `gdeltArticles`: every article
// GDELT returned this run, as { url, title, domain, imageUrl }.
export async function matchGoogleNewsItems(items, meta, gdeltArticles = [], options = {}) {
  const opts = { ...GNMATCH_DEFAULTS, ...options };
  const fetchImpl = options.fetch || fetch;
  const now = options.now || Date.now();
  const stats = { candidates: 0, viaFeeds: 0, viaGdelt: 0, domainsProbed: 0, feedsFound: 0, feedErrors: 0 };
  if (process.env.GNMATCH === '0') return stats;

  const cutoff = now - opts.recentDays * DAY;
  const isCandidate = (it) => it.type === 'article' && it.url && isAggregatorUrl(it.url) &&
    it.sourceDomain && !isAggregatorUrl(`https://${it.sourceDomain}/`) && Date.parse(it.publishedAt) >= cutoff;
  let candidates = items.filter(isCandidate);
  stats.candidates = candidates.length;

  // 1) GDELT cross-match (no network).
  if (gdeltArticles.length) {
    const entries = gdeltArticles.map((a) => ({
      title: a.title, link: a.url, imageUrl: a.imageUrl || null, summary: '',
    }));
    for (const it of candidates) {
      const e = findMatch(it, entries, opts.minOverlap);
      if (e && applyMatch(it, e, opts.excludeDomains || [])) stats.viaGdelt++;
    }
    candidates = candidates.filter((it) => isAggregatorUrl(it.url));
  }

  // 2) Publisher feeds, domains with the most recent candidates first.
  const byDomain = new Map();
  for (const it of candidates) {
    if (!byDomain.has(it.sourceDomain)) byDomain.set(it.sourceDomain, []);
    byDomain.get(it.sourceDomain).push(it);
  }
  const cache = (meta.publisherFeeds && typeof meta.publisherFeeds === 'object') ? meta.publisherFeeds : {};
  meta.publisherFeeds = cache;
  const domains = [...byDomain.keys()]
    .filter((d) => {
      const c = cache[d];
      if (c && !c.feed && now - (Date.parse(c.checkedAt) || 0) < opts.noneRecheckDays * DAY) return false;
      return true;
    })
    .sort((a, b) => byDomain.get(b).length - byDomain.get(a).length ||
      Math.max(...byDomain.get(b).map((i) => Date.parse(i.publishedAt))) -
      Math.max(...byDomain.get(a).map((i) => Date.parse(i.publishedAt))))
    .slice(0, opts.maxDomains);

  const deadline = Date.now() + opts.budgetMs;
  let cursor = 0;
  const worker = async () => {
    while (cursor < domains.length && Date.now() < deadline) {
      const domain = domains[cursor++];
      stats.domainsProbed++;
      let entries = [];
      const cached = cache[domain];
      try {
        if (cached && cached.feed) {
          const r = await get(cached.feed, opts.timeoutMs, fetchImpl);
          if (r.ok && looksLikeFeed(r.body)) {
            entries = await parseFeedEntries(r.body);
            stats.feedsFound++;
          } else {
            stats.feedErrors++;
            delete cache[domain]; // rediscover next run
            continue;
          }
        } else {
          const f = await discoverFeed(`https://${domain}/`, opts, fetchImpl, deadline);
          // Budget ran out mid-probe, or host unreachable: don't cache "none".
          if (!f.feedUrl && (Date.now() > deadline || !f.reached)) continue;
          cache[domain] = { feed: f.feedUrl, checkedAt: new Date(now).toISOString() };
          if (!f.feedUrl) continue;
          entries = f.entries;
          stats.feedsFound++;
        }
      } catch {
        stats.feedErrors++;
        continue;
      }
      for (const it of byDomain.get(domain)) {
        const e = findMatch(it, entries, opts.minOverlap);
        if (e && applyMatch(it, e, opts.excludeDomains || [])) stats.viaFeeds++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency, domains.length) }, worker));

  // Bound the cache (oldest checks dropped first).
  const keys = Object.keys(cache);
  if (keys.length > opts.maxCacheEntries) {
    keys.sort((a, b) => (Date.parse(cache[a].checkedAt) || 0) - (Date.parse(cache[b].checkedAt) || 0))
      .slice(0, keys.length - opts.maxCacheEntries).forEach((k) => delete cache[k]);
  }
  return stats;
}

// Outlet entries with `siteUrl` instead of `feedUrl`: discover the feed of
// that page once and cache it in meta.publisherFeeds under "site:<url>"
// (a "none" result is re-checked after noneRecheckDays). Returns the feed URL or null.
export async function resolveSiteFeed(siteUrl, meta, options = {}) {
  const opts = { ...GNMATCH_DEFAULTS, ...options };
  const now = options.now || Date.now();
  const cache = (meta.publisherFeeds && typeof meta.publisherFeeds === 'object') ? meta.publisherFeeds : {};
  meta.publisherFeeds = cache;
  const key = `site:${siteUrl}`;
  const c = cache[key];
  if (c && c.feed) return c.feed;
  if (c && now - (Date.parse(c.checkedAt) || 0) < opts.noneRecheckDays * DAY) return null;
  const f = await discoverFeed(siteUrl, opts, options.fetch || fetch, Date.now() + 30000);
  if (f.feedUrl || f.reached) cache[key] = { feed: f.feedUrl, checkedAt: new Date(now).toISOString() };
  return f.feedUrl;
}
