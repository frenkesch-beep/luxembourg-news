// RSS fetching for Google News locale feeds and outlet feeds.
import Parser from 'rss-parser';
import {
  sha1, stripHtml, domainOf, isExcludedDomain, passesKeyword, isFalsePositive,
  detectTopics, stripSourceSuffix, withTimeout, matchesExcludedSource, forceHttps,
} from './util.js';

const UA = 'Mozilla/5.0 (compatible; LetzWorldBot/2.0; +https://github.com/frenkesch-beep/luxembourg-news)';
const FEED_TIMEOUT_MS = 10000;
// A keywordFilter:false (Luxembourg topic/tag) feed in which fewer than this
// share of items name Luxembourg is probably a generic feed (dead tag URL
// redirected to the front page) — keyword-filter it after all.
const TOPIC_FEED_MIN_SHARE = 0.15;

const parser = new Parser({
  timeout: FEED_TIMEOUT_MS,
  headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml, */*' },
  customFields: {
    item: [
      ['media:content', 'mediaContent', { keepArray: true }],
      ['media:thumbnail', 'mediaThumbnail'],
      ['media:group', 'mediaGroup'],
      ['image', 'itemImage'],
    ],
  },
});

function attrUrl(node) {
  if (!node) return null;
  if (typeof node === 'string') return node;
  if (node.$ && node.$.url) return node.$.url;
  if (node.url) return node.url;
  return null;
}

const IMG_EXT = /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i;

function firstImgInHtml(html) {
  if (!html || typeof html !== 'string') return null;
  const m = html.match(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/i);
  return m ? m[1] : null;
}

// Image for an RSS item: enclosure (image), media:content / media:thumbnail
// (also inside media:group), <image>, or the first <img> in the HTML content.
// Relative/protocol-relative URLs are resolved against the item link; http is
// upgraded to https.
export function pickImage(item) {
  const candidates = [];
  const enc = item.enclosure;
  if (enc && enc.url && (!enc.type || /^image\//i.test(enc.type) || IMG_EXT.test(enc.url))) candidates.push(enc.url);
  const mc = item.mediaContent;
  for (const m of Array.isArray(mc) ? mc : mc ? [mc] : []) {
    const type = m?.$?.type || '';
    const medium = m?.$?.medium || '';
    const u = attrUrl(m);
    if (u && (/^image\//i.test(type) || medium === 'image' || (!type && !medium) || IMG_EXT.test(u))) candidates.push(u);
  }
  if (item.mediaThumbnail) candidates.push(attrUrl(Array.isArray(item.mediaThumbnail) ? item.mediaThumbnail[0] : item.mediaThumbnail));
  const g = item.mediaGroup;
  if (g) {
    for (const key of ['media:thumbnail', 'media:content']) {
      const v = g[key];
      for (const m of Array.isArray(v) ? v : v ? [v] : []) candidates.push(attrUrl(m));
    }
  }
  if (item.itemImage) candidates.push(attrUrl(item.itemImage) || item.itemImage?.url?.[0]);
  candidates.push(firstImgInHtml(item['content:encoded']), firstImgInHtml(item.content));
  for (const c of candidates) {
    if (!c || typeof c !== 'string' || /^data:/i.test(c)) continue;
    try {
      const abs = forceHttps(new URL(c.trim(), item.link || undefined).href);
      if (abs) return abs;
    } catch { /* try next */ }
  }
  return null;
}

async function fetchRaw(url) {
  const res = await withTimeout(
    fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    }),
    FEED_TIMEOUT_MS, url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

// Parse each <item> block from raw XML to recover the Google News <source url="...">.
function extractSourceUrls(xml) {
  const out = [];
  const blocks = xml.split(/<item\b[^>]*>/i).slice(1);
  for (const block of blocks) {
    const m = block.match(/<source\s+url="([^"]*)"[^>]*>([^<]*)<\/source>/i);
    out.push(m ? { url: m[1], name: m[2] } : { url: null, name: null });
  }
  return out;
}

export function summarize(item, isGoogle) {
  if (isGoogle) return ''; // Google News "content" is just an <a> link to the article.
  const raw = item.contentSnippet || item.content || item.summary || item['content:encoded'] || '';
  const s = stripHtml(raw, 300);
  const t = (item.title || '').trim();
  if (s && t && s.toLowerCase() === t.toLowerCase()) return '';
  return s;
}

// Fetch one Google News locale feed. Returns { source, kept, dropped, error, items }.
export async function fetchGoogleNews(cfg, keywords, excludeDomains, excludeSources = []) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(cfg.query)}&hl=${cfg.hl}&gl=${cfg.gl}&ceid=${encodeURIComponent(cfg.ceid)}`;
  const label = `GoogleNews[${cfg.lang}/${cfg.gl}]`;
  const result = { source: label, kept: 0, dropped: 0, error: null, items: [] };
  try {
    const xml = await fetchRaw(url);
    const feed = await parser.parseString(xml);
    const sources = extractSourceUrls(xml);
    const langKeywords = keywords[cfg.lang] || [];
    feed.items.forEach((item, i) => {
      const src = sources[i] || { url: null, name: null };
      const sourceName = src.name || item.source || '';
      const cleanTitle = stripSourceSuffix(item.title || '', sourceName);
      const link = item.link || '';
      const sourceDomain = domainOf(src.url);

      // Rule 1: exclude Luxembourgish media (check <source url> domain and name).
      if (isExcludedDomain(sourceDomain, excludeDomains) || isExcludedDomain(domainOf(link), excludeDomains)) {
        result.dropped++; return;
      }
      if (matchesExcludedSource(sourceName, excludeSources)) { result.dropped++; return; }
      const haystack = `${cleanTitle} ${summarize(item, true)}`;
      // Rule 2: keyword relevance.
      if (!passesKeyword(haystack, langKeywords)) { result.dropped++; return; }
      // False-positive guard (Paris landmarks / Belgian province).
      if (isFalsePositive(cleanTitle)) { result.dropped++; return; }

      const publishedAt = isoDate(item);
      if (!publishedAt) { result.dropped++; return; }
      result.items.push({
        id: sha1(link || cleanTitle),
        title: cleanTitle,
        url: link,
        source: sourceName || 'Google News',
        sourceCountry: '',
        // Publisher domain from <source url> — the article URL itself is an
        // opaque news.google.com redirect (deliberately NOT decoded). The
        // frontend uses it for the favicon fallback.
        sourceDomain,
        type: 'article',
        lang: cfg.lang,
        publishedAt,
        summary: '',
        imageUrl: pickImage(item),
        topics: detectTopics(cleanTitle),
      });
      result.kept++;
    });
  } catch (e) {
    result.error = e.message;
  }
  return result;
}

// Fetch one outlet feed. Returns { source, kept, dropped, error, items }.
export async function fetchOutlet(cfg, keywords, excludeDomains) {
  try {
    return await parseOutletFeed(await fetchRaw(cfg.feedUrl), cfg, keywords, excludeDomains);
  } catch (e) {
    const msg = e.name === 'TimeoutError' || e.name === 'AbortError' ? 'timeout'
      : e.cause?.code || e.cause?.message || e.message;
    return { source: cfg.name, kept: 0, dropped: 0, error: String(msg).slice(0, 80), items: [] };
  }
}

// Parse one outlet feed's XML (pure apart from the XML parser).
export async function parseOutletFeed(xml, cfg, keywords, excludeDomains) {
  const label = `${cfg.name}`;
  const result = { source: label, kept: 0, dropped: 0, error: null, items: [] };
  try {
    const feed = await parser.parseString(String(xml).replace(/^\uFEFF/, ''));
    const langKeywords = keywords[cfg.lang] || [];
    let keywordFilter = cfg.keywordFilter !== false;
    if (!keywordFilter && feed.items.length >= 5) {
      const hits = feed.items.filter((it) =>
        passesKeyword(`${it.title || ''} ${summarize(it, false)} ${(it.categories || []).map((c) => (typeof c === 'string' ? c : c?._ || '')).join(' ')}`, langKeywords)).length;
      if (hits / feed.items.length < TOPIC_FEED_MIN_SHARE) {
        keywordFilter = true;
        result.note = `topic feed looks generic (${hits}/${feed.items.length} mention Luxembourg) — keyword-filtered`;
      }
    }
    for (const item of feed.items) {
      const link = item.link || '';
      const domain = domainOf(link);
      // Rule 1
      if (isExcludedDomain(domain, excludeDomains)) { result.dropped++; continue; }
      const title = (item.title || '').trim();
      const summary = summarize(item, false);
      const haystack = `${title} ${summary}`;
      // Rule 2 (keywordFilter:false only for Luxembourg topic/tag feeds)
      if (keywordFilter && !passesKeyword(haystack, langKeywords)) { result.dropped++; continue; }
      if (isFalsePositive(haystack)) { result.dropped++; continue; }
      const publishedAt = isoDate(item);
      if (!publishedAt) { result.dropped++; continue; }
      result.items.push({
        id: sha1(link || title),
        title,
        url: link,
        source: cfg.name,
        sourceCountry: cfg.country || '',
        sourceDomain: domain,
        type: 'article',
        lang: cfg.lang,
        publishedAt,
        summary,
        imageUrl: pickImage(item),
        topics: detectTopics(haystack),
      });
      result.kept++;
    }
  } catch (e) {
    result.error = e.message;
  }
  return result;
}

// Parse any RSS/Atom document into plain entries (pure apart from the XML parser).
export async function parseFeedEntries(xml) {
  const feed = await parser.parseString(String(xml).replace(/^\uFEFF/, ''));
  return (feed.items || []).map((it) => ({
    title: (it.title || '').trim(),
    link: (it.link || '').trim(),
    summary: summarize(it, false),
    imageUrl: pickImage(it),
    publishedAt: isoDate(it),
  }));
}

function isoDate(item) {
  if (item.isoDate) {
    const d = new Date(item.isoDate);
    if (!isNaN(d)) return d.toISOString();
  }
  if (item.pubDate) {
    const d = new Date(item.pubDate);
    if (!isNaN(d)) return d.toISOString();
  }
  return null;
}
