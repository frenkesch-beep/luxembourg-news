// Best-effort YouTube search scraping (newest-first). Fails soft per query.
// Handles both result formats YouTube serves: the classic `videoRenderer`
// and the newer `lockupViewModel` (contentType LOCKUP_CONTENT_TYPE_VIDEO).
import {
  sha1, passesKeyword, isFalsePositive, detectTopics, parseRelativeDate, withTimeout,
  matchesExcludedSource, stripHtml,
} from './util.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const TIMEOUT_MS = 15000;
const MAX_PER_QUERY = 15;

// Extract the ytInitialData JSON blob from a YouTube results page.
function extractInitialData(html) {
  const patterns = [
    /var ytInitialData\s*=\s*(\{.*?\})\s*;\s*<\/script>/s,
    /ytInitialData"?\]?\s*=\s*(\{.*?\})\s*;\s*<\/script>/s,
    /ytInitialData\s*=\s*(\{.*?\})\s*;/s,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m) {
      try { return JSON.parse(m[1]); } catch { /* try next */ }
    }
  }
  return null;
}

function runsText(field) {
  if (!field) return '';
  if (field.simpleText) return field.simpleText;
  if (Array.isArray(field.runs)) return field.runs.map((r) => r.text).join('');
  return '';
}

// Normalize either renderer shape into one video record.
function fromVideoRenderer(vr) {
  const thumbs = (vr.thumbnail && vr.thumbnail.thumbnails) || [];
  const handle = vr.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl || '';
  return {
    id: vr.videoId,
    title: runsText(vr.title),
    channel: runsText(vr.ownerText) || runsText(vr.longBylineText),
    handle: handle.replace(/^\//, ''),
    published: runsText(vr.publishedTimeText),
    description: runsText(vr.detailedMetadataSnippets?.[0]?.snippetText) || runsText(vr.descriptionSnippet),
    image: thumbs.length ? thumbs[thumbs.length - 1].url : null,
  };
}

function fromLockup(l) {
  const md = l.metadata?.lockupMetadataViewModel;
  const rows = (md?.metadata?.contentMetadataViewModel?.metadataRows || [])
    .map((r) => (r.metadataParts || []).map((p) => p.text?.content).filter(Boolean));
  const flat = rows.flat();
  const json = JSON.stringify(l);
  const channel = (json.match(/"Go to channel ([^"]+)"/) || [])[1] || '';
  const handle = ((json.match(/"canonicalBaseUrl":"\/(@[^"]+)"/) || [])[1]) || '';
  const sources = l.contentImage?.thumbnailViewModel?.image?.sources || [];
  return {
    id: l.contentId,
    title: md?.title?.content || '',
    channel,
    handle,
    published: flat.find((t) => /\bago\b/i.test(t)) || '',
    // The description row is the longest free-text part.
    description: flat.filter((t) => !/\bago\b/i.test(t)).sort((a, b) => b.length - a.length)[0] || '',
    image: sources.length ? sources[sources.length - 1].url : null,
  };
}

function collectVideos(node, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const el of node) collectVideos(el, acc);
    return acc;
  }
  if (node.videoRenderer?.videoId) { acc.push(fromVideoRenderer(node.videoRenderer)); return acc; }
  if (node.lockupViewModel?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' && node.lockupViewModel.contentId) {
    acc.push(fromLockup(node.lockupViewModel));
    return acc;
  }
  for (const key of Object.keys(node)) collectVideos(node[key], acc);
  return acc;
}

// Fetch + parse one YouTube query. Returns { source, kept, dropped, error, items }.
export async function fetchYouTube(cfg, keywords, excludeSources = []) {
  const label = `YouTube[${cfg.lang}${cfg.label ? '/' + cfg.label : ''}]`;
  const result = { source: label, kept: 0, dropped: 0, error: null, items: [], dropReasons: {} };
  const drop = (reason) => { result.dropped++; result.dropReasons[reason] = (result.dropReasons[reason] || 0) + 1; };
  // YouTube's own search filter: sp=EgIIBA%253D%253D = "Upload date: This month"
  // (the old "sort by upload date" CAI%253D is no longer honoured, so results
  // came back by relevance — mostly years old — and fell out of the 30-day
  // window). Overridable per query via cfg.sp. hl/gl=en for parseable dates.
  const sp = cfg.sp || 'EgIIBA%253D%253D';
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(cfg.query)}&sp=${sp}&hl=en&gl=US`;
  try {
    const res = await withTimeout(
      fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' } }),
      TIMEOUT_MS, label);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    const data = extractInitialData(html);
    if (!data) throw new Error('ytInitialData not found');
    const videos = collectVideos(data);
    const langKeywords = keywords[cfg.lang] || [];
    const now = new Date();
    const seen = new Set();
    for (const v of videos) {
      if (result.kept >= MAX_PER_QUERY) break;
      if (!v.id || seen.has(v.id)) continue;
      seen.add(v.id);
      const haystack = `${v.title} ${v.channel} ${v.description}`;
      if (!passesKeyword(`${v.title} ${v.description}`, langKeywords)) { drop('keyword'); continue; }
      if (isFalsePositive(haystack)) { drop('falsePositive'); continue; }
      // Luxembourgish channels (RTL Luxembourg, Radio Latina, …): by name,
      // and by "luxembourg/lëtzebuerg" in the @handle (e.g. @rtl.luxembourg).
      if (matchesExcludedSource(`${v.channel} ${v.handle}`, excludeSources)) { drop('excludedChannel'); continue; }
      if (/luxembourg|luxemburg|l[ëe]tzebuerg/i.test(v.handle)) { drop('luxHandle'); continue; }
      // No parseable upload date — drop rather than fabricate a fetch-time date.
      const date = parseRelativeDate(v.published, now);
      if (!date) { drop('noDate'); continue; }
      if (now - date > 30 * 86400000) { drop('olderThan30d'); continue; }
      const videoUrl = `https://www.youtube.com/watch?v=${v.id}`;
      result.items.push({
        id: sha1(videoUrl),
        title: v.title,
        url: videoUrl,
        source: v.channel || v.handle || 'YouTube',
        sourceCountry: '',
        sourceDomain: 'youtube.com',
        type: 'video',
        lang: cfg.lang,
        publishedAt: date.toISOString(),
        summary: stripHtml(v.description, 300),
        imageUrl: v.image || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
        topics: detectTopics(haystack),
      });
      result.kept++;
    }
  } catch (e) {
    result.error = e.message;
  }
  return result;
}
