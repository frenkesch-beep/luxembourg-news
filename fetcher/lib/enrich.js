// Link-preview enrichment: for items that point at a REAL publisher URL (not a
// news.google.com / bing.com redirect) and lack an image or a summary, fetch
// the article page once and read the standard preview metadata every site
// publishes for link sharing: og:image / twitter:image / og:description /
// twitter:description / meta description.
//
// Politeness: honest User-Agent, no cookies, no consent/bot-wall handling (a
// page that does not serve metadata to a plain GET is simply skipped), small
// per-run budget. Every attempted item gets `enrichedAt` so failures are not
// retried every hour. GDELT items (real URL, social image, no snippet) are the
// main customers; the queue is newest-first so the last-7-day items win.
import { domainOf, isAggregatorUrl, stripHtml, decodeEntities, forceHttps } from './util.js';

export const ENRICH_DEFAULTS = {
  maxItems: 250,          // per run (GDELT items all arrive without a summary)
  concurrency: 8,
  timeoutMs: 8000,        // per page
  totalBudgetMs: 180000,  // whole stage (3 min)
  maxBytes: 600 * 1024,   // stop reading the body after this (metadata lives in <head>)
};

const UA = 'LetzWorldBot/2.0 (link preview; +https://github.com/frenkesch-beep/luxembourg-news)';

// Parse <meta> tags into a lowercase name/property -> content map (first wins).
function metaMap(html) {
  const out = {};
  const head = html.split(/<\/head>/i)[0];
  const tags = head.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attrs = {};
    const re = /([a-zA-Z:_-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
    let m;
    while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? '';
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase().trim();
    if (!key || attrs.content == null) continue;
    if (!(key in out)) out[key] = decodeEntities(attrs.content).trim();
  }
  return out;
}

function resolveImage(raw, baseUrl) {
  if (!raw || /^data:/i.test(raw)) return null;
  try {
    return forceHttps(new URL(raw, baseUrl).href);
  } catch {
    return null;
  }
}

// Pure parser: page HTML -> { imageUrl, summary } (either may be null/'').
export function parseLinkPreview(html, baseUrl) {
  const meta = metaMap(String(html || ''));
  const img = meta['og:image:secure_url'] || meta['og:image'] || meta['og:image:url'] ||
    meta['twitter:image'] || meta['twitter:image:src'] || meta['image'] || '';
  const desc = meta['og:description'] || meta['twitter:description'] || meta['description'] || '';
  return {
    imageUrl: resolveImage(img, baseUrl),
    summary: stripHtml(desc, 300),
  };
}

// Which items are worth a page fetch.
export function needsEnrichment(item) {
  if (!item || item.enrichedAt) return false;
  if (item.type !== 'article') return false; // videos/tiktoks carry thumbnails; movies point at a search page
  if (!item.url || !/^https?:\/\//i.test(item.url) || isAggregatorUrl(item.url)) return false;
  return !item.imageUrl || !item.summary;
}

async function readCapped(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== 'function') return (await res.text()).slice(0, maxBytes);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      // Metadata is in <head>; stop as soon as it closed.
      if (Buffer.from(value).toString('latin1').toLowerCase().includes('</head>')) break;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

async function fetchPreview(url, opts) {
  const res = await fetch(url, {
    redirect: 'follow',
    credentials: 'omit',
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
    },
    signal: AbortSignal.timeout(opts.timeoutMs),
  });
  if (!res.ok) return { status: res.status, preview: null };
  const type = res.headers.get('content-type') || '';
  if (type && !/html/i.test(type)) return { status: res.status, preview: null };
  const html = await readCapped(res, opts.maxBytes);
  return { status: res.status, preview: parseLinkPreview(html, res.url || url) };
}

// Mutates items in place. Returns stats.
export async function enrichItems(items, options = {}) {
  const opts = { ...ENRICH_DEFAULTS, ...options };
  const stats = { candidates: 0, attempted: 0, images: 0, summaries: 0, failed: 0, stamped: 0 };
  if (process.env.ENRICH === '0') return stats;

  const queue = items.filter(needsEnrichment)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  stats.candidates = queue.length;
  const work = queue.slice(0, opts.maxItems);
  const deadline = Date.now() + opts.totalBudgetMs;
  const attempted = [];
  let reachedAnyHost = false; // did at least one request get an HTTP response?
  let cursor = 0;

  const worker = async () => {
    while (cursor < work.length && Date.now() < deadline) {
      const item = work[cursor++];
      stats.attempted++;
      attempted.push(item);
      try {
        const { preview } = await fetchPreview(item.url, opts);
        reachedAnyHost = true;
        if (!preview) { stats.failed++; continue; }
        if (!item.imageUrl && preview.imageUrl) { item.imageUrl = preview.imageUrl; stats.images++; }
        const title = (item.title || '').trim().toLowerCase();
        if (!item.summary && preview.summary && preview.summary.toLowerCase() !== title) {
          item.summary = preview.summary;
          // Cached translations were made from the title alone; redo them so
          // the new summary gets translated too.
          item.translations = {};
          stats.summaries++;
        }
        if (!item.sourceDomain) item.sourceDomain = domainOf(item.url);
      } catch {
        stats.failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency, work.length) }, worker));

  // Stamp attempts so they aren't retried every run — but only when the runner
  // actually has outbound connectivity. If not a single host answered (offline
  // sandbox, proxy outage), leave items unstamped so a later run can try them.
  if (reachedAnyHost) {
    const now = new Date().toISOString();
    for (const it of attempted) { it.enrichedAt = now; stats.stamped++; }
  }
  return stats;
}
