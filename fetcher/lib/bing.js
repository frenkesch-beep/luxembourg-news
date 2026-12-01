// Bing News RSS search feeds (one per market). Unlike Google News, Bing's RSS
// carries the publisher's real article URL (in the `url=` query parameter of
// its click-tracking <link>), a thumbnail (<News:Image>), the outlet name
// (<News:Source>) and a real text snippet (<description>).
//
// URL pattern: https://www.bing.com/news/search?q=<q>&format=rss&mkt=<mkt>&setlang=<ll>
//
// Items go through the same rules as every other source: Luxembourgish media
// exclusion (domain + source name), keyword relevance, false-positive guard.
// An item whose real URL cannot be recovered is dropped — we never store a
// bing.com (or news.google.com) URL.
import {
  sha1, stripHtml, decodeEntities, domainOf, isExcludedDomain, passesKeyword,
  isFalsePositive, detectTopics, withTimeout, matchesExcludedSource, isAggregatorUrl,
  forceHttps,
} from './util.js';

const UA = 'Mozilla/5.0 (compatible; LetzWorldBot/2.0; +https://github.com/frenkesch-beep/luxembourg-news)';
const TIMEOUT_MS = 15000;

export function bingFeedUrl(cfg) {
  const setlang = (cfg.setlang || cfg.mkt || cfg.lang || 'en').split('-')[0];
  return `https://www.bing.com/news/search?q=${encodeURIComponent(cfg.query)}` +
    `&format=rss&mkt=${encodeURIComponent(cfg.mkt)}&setlang=${encodeURIComponent(setlang)}`;
}

// Text content of the first <tag>…</tag> in `block` (CDATA-aware, entity-decoded).
function tagText(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  if (!m) return '';
  let v = m[1].trim();
  const cdata = v.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdata) return cdata[1].trim();
  return decodeEntities(v);
}

// Recover the publisher URL from a Bing click-tracking link
// (http://www.bing.com/news/apiclick.aspx?…&url=https%3a%2f%2f…&…).
// Returns null when the link has no usable non-aggregator URL.
export function realUrlFromBingLink(link) {
  if (!link) return null;
  let candidate = link.trim();
  try {
    const u = new URL(candidate);
    if (isAggregatorUrl(candidate)) {
      const inner = u.searchParams.get('url');
      if (!inner) return null;
      candidate = inner;
    }
  } catch {
    return null;
  }
  try {
    const real = new URL(candidate);
    if (!/^https?:$/.test(real.protocol)) return null;
    if (isAggregatorUrl(real.href)) return null;
    return real.href;
  } catch {
    return null;
  }
}

// Bing thumbnails: decode &amp; (tagText already did) and force https. The
// <News:Image> URL (bing.com/th?id=…&pid=News) serves a small thumbnail by
// default; Bing's thumbnail service takes w/h (+ c=7 smart crop) parameters,
// so ask for the largest size the feed advertises (<News:ImageMaxWidth/Height>,
// typically 700×366) for the card / hero images.
export function bingImageUrl(raw, maxW, maxH) {
  if (!raw) return null;
  const url = forceHttps(decodeEntities(raw.trim()));
  if (!url) return null;
  try {
    const u = new URL(url);
    if (/(^|\.)bing\.com$/.test(u.hostname) && u.pathname === '/th' && !u.searchParams.has('w')) {
      const w = Number(maxW) > 0 ? Math.min(Number(maxW), 1200) : 700;
      const h = Number(maxH) > 0 ? Math.min(Number(maxH), 1200) : Math.round((w * 366) / 700);
      u.searchParams.set('w', String(w));
      u.searchParams.set('h', String(h));
      u.searchParams.set('c', '7');
      return u.href;
    }
  } catch {
    return null;
  }
  return url;
}

// Parse a Bing News RSS document into contract Items (pure; no network).
// Returns { items, dropped }.
export function parseBingRss(xml, cfg, keywords = {}, excludeDomains = [], excludeSources = []) {
  const items = [];
  let dropped = 0;
  const langKeywords = keywords[cfg.lang] || [];
  const blocks = String(xml || '').split(/<item\b[^>]*>/i).slice(1)
    .map((b) => b.split(/<\/item>/i)[0]);
  for (const block of blocks) {
    // Titles are plain text once XML-decoded (don't strip "<…>" they may contain).
    const title = tagText(block, 'title').replace(/\s+/g, ' ').trim();
    const url = realUrlFromBingLink(tagText(block, 'link'));
    const sourceName = stripHtml(tagText(block, 'News:Source'), 120);
    const summaryRaw = stripHtml(tagText(block, 'description'), 300);
    const summary = summaryRaw && summaryRaw.toLowerCase() !== title.toLowerCase() ? summaryRaw : '';
    const imageUrl = bingImageUrl(tagText(block, 'News:Image'),
      tagText(block, 'News:ImageMaxWidth'), tagText(block, 'News:ImageMaxHeight'));
    const pub = new Date(tagText(block, 'pubDate'));
    if (!title || !url || isNaN(pub)) { dropped++; continue; }
    const sourceDomain = domainOf(url);
    // Rule 1: Luxembourgish media, by real domain and by outlet name.
    if (isExcludedDomain(sourceDomain, excludeDomains)) { dropped++; continue; }
    if (matchesExcludedSource(sourceName, excludeSources)) { dropped++; continue; }
    const haystack = `${title} ${summary}`;
    // Rule 2: keyword relevance; then the landmark / coach false-positive guard.
    if (!passesKeyword(haystack, langKeywords)) { dropped++; continue; }
    if (isFalsePositive(haystack)) { dropped++; continue; }
    items.push({
      id: sha1(url),
      title,
      url,
      source: sourceName || sourceDomain,
      sourceCountry: '',
      sourceDomain,
      type: 'article',
      lang: cfg.lang,
      publishedAt: pub.toISOString(),
      summary,
      imageUrl,
      topics: detectTopics(haystack),
    });
  }
  return { items, dropped };
}

// Fetch one Bing News market feed. Returns { source, kept, dropped, error, items, diag }.
// Tries the documented RSS route (format=rss, then format=RSS). Logs per attempt:
// HTTP status, final URL host/path, content-type, byte length, raw <item> count,
// and the start of the body when no items were found — so a consent page / bot
// wall / empty channel served to CI runner IPs is visible in the job log. Such
// pages are never bypassed: the market just yields 0 items.
export async function fetchBing(cfg, keywords, excludeDomains, excludeSources = []) {
  const label = `BingNews[${cfg.lang}/${cfg.mkt}]`;
  const result = { source: label, kept: 0, dropped: 0, error: null, items: [], diag: [] };
  const base = bingFeedUrl(cfg);
  const attempts = [base, base.replace('format=rss', 'format=RSS')];
  for (const url of attempts) {
    try {
      const res = await withTimeout(
        fetch(url, {
          redirect: 'follow',
          headers: {
            'User-Agent': UA,
            Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.8',
            'Accept-Language': `${cfg.mkt},${cfg.lang};q=0.9`,
          },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }),
        TIMEOUT_MS, label);
      // fetch() transparently decodes gzip/br; strip a UTF-8 BOM if present.
      const body = (await res.text()).replace(/^﻿/, '');
      const blocks = (body.match(/<item\b/gi) || []).length;
      let final = '';
      try { const u = new URL(res.url || url); final = u.host + u.pathname; } catch { /* ignore */ }
      const line = `${label} HTTP ${res.status} ${final} type=${res.headers.get('content-type') || '?'} ` +
        `bytes=${body.length} rawItems=${blocks}` +
        (blocks === 0 ? ` body0=${JSON.stringify(body.replace(/\s+/g, ' ').slice(0, 300))}` : '');
      result.diag.push(line);
      console.log(`  [bing] ${line}`);
      if (!res.ok) { result.error = `HTTP ${res.status}`; continue; }
      if (blocks === 0) {
        result.error = /<html/i.test(body) ? 'HTML page instead of RSS (0 items)' : 'RSS with 0 items';
        continue;
      }
      const { items, dropped } = parseBingRss(body, cfg, keywords, excludeDomains, excludeSources);
      result.items = items;
      result.kept = items.length;
      result.dropped = dropped;
      result.error = null;
      return result;
    } catch (e) {
      result.error = e.cause?.message ? `${e.message} (${e.cause.message})` : e.message;
      result.diag.push(`${label} ${result.error}`);
    }
  }
  return result;
}
