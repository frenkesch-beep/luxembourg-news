// TikTok videos mentioning Luxembourg, via the Apify TikTok scraper actor
// (clockworks/tiktok-scraper). Requires APIFY_TOKEN in the environment — the
// stage is skipped (not failed) when it's absent. Sporadic by design (see
// tiktokPlan): the owner's free Apify credit is never topped up. Luxembourgish creators are
// excluded by account region (LU) and by the excludeSources name patterns.
import {
  sha1, passesKeyword, isFalsePositive, detectTopics, withTimeout, matchesExcludedSource,
  detectTextLang, isExpiredSignedUrl,
} from './util.js';

const ACTOR = 'clockworks~tiktok-scraper';
const DEFAULT_RESULTS = 10;
const TIMEOUT_MS = 240000; // actor run-sync can take a couple of minutes

// Distinctly Luxembourgish words — a caption using them means a local creator
// (de uses "ich/schön", nl "ik/mooi", so these don't collide).
const LB_CAPTION = /\b(ech|mäin?|sch[éè]in|moien|gutt|hunn|l[ëe]tzebuerg\w*)\b/i;

// TikTok (Apify — the owner's free monthly credit, never topped up): run at
// most once every `intervalDays` (default 7), never while an HTTP 402 backoff
// (`meta.tiktokBackoffUntil`, default 30 days) is active, and silently skip
// without APIFY_TOKEN. Returns { run, reason, backoffDays }.
export function tiktokPlan(cfg, meta = {}, hasToken = false, now = Date.now()) {
  const intervalDays = Number(cfg?.intervalDays) > 0 ? Number(cfg.intervalDays) : 7;
  const backoffDays = Number(cfg?.backoffDaysOn402) > 0 ? Number(cfg.backoffDaysOn402) : 30;
  if (!cfg) return { run: false, reason: '', backoffDays };
  if (!hasToken) return { run: false, reason: '', backoffDays }; // silent
  const backoff = Date.parse(meta.tiktokBackoffUntil || '') || 0;
  if (backoff > now) {
    return { run: false, reason: `Apify credit backoff until ${meta.tiktokBackoffUntil}`, backoffDays };
  }
  const last = Date.parse(meta.lastTikTokAt || '') || 0;
  if (now - last < intervalDays * 86400000) {
    return { run: false, reason: `last run ${meta.lastTikTokAt} (< ${intervalDays} days ago)`, backoffDays };
  }
  return { run: true, reason: '', backoffDays };
}

export async function fetchTikTok(cfg, keywords, excludeSources = []) {
  const result = { source: 'TikTok (Apify)', kept: 0, dropped: 0, error: null, items: [] };
  const token = process.env.APIFY_TOKEN;
  if (!token) {
    result.error = 'APIFY_TOKEN not set — skipped';
    return result;
  }
  const input = {
    searchQueries: (cfg && Array.isArray(cfg.queries) && cfg.queries.length) ? cfg.queries : ['luxembourg'],
    resultsPerPage: (cfg && Number(cfg.resultsPerQuery) > 0) ? Number(cfg.resultsPerQuery) : DEFAULT_RESULTS,
    searchSection: '/video',
    shouldDownloadVideos: false,
    shouldDownloadCovers: false,
    shouldDownloadSubtitles: false,
  };
  try {
    const res = await withTimeout(
      fetch(`https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?token=${token}&timeout=200`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      }),
      TIMEOUT_MS, 'apify tiktok');
    if (res.status === 402) {
      // Free Apify credit exhausted — not a failure of the run. fetch.js sets
      // meta.tiktokBackoffUntil (default +30 days) so we stop asking until it renews.
      result.status = 402;
      result.error = 'Apify HTTP 402 (credit exhausted) — skipped';
      return result;
    }
    if (!res.ok) throw new Error(`Apify HTTP ${res.status}`);
    const videos = await res.json();
    if (!Array.isArray(videos)) throw new Error('unexpected Apify response');
    for (const v of videos) {
      const caption = v.text || '';
      const author = v.authorMeta || {};
      const authorName = author.nickName || author.name || '';
      const url = v.webVideoUrl || (author.name && v.id ? `https://www.tiktok.com/@${author.name}/video/${v.id}` : null);
      if (!url || !caption) { result.dropped++; continue; }
      // Relevance + false positives (coach, Paris landmarks…).
      const allKeywords = Object.values(keywords).flat();
      if (!passesKeyword(caption, allKeywords)) { result.dropped++; continue; }
      if (isFalsePositive(caption)) { result.dropped++; continue; }
      // No Luxembourgish tiktokers or news sites. TikTok rarely provides the
      // account region, so also treat these as local: Luxembourg in the handle
      // (@pwc_luxembourg …) and captions written in Luxembourgish.
      if ((author.region || '').toUpperCase() === 'LU') { result.dropped++; continue; }
      if (matchesExcludedSource(`${author.name || ''} ${authorName}`, excludeSources)) { result.dropped++; continue; }
      if (/luxembourg|luxemburg|l[ëe]tzebuerg/i.test(`${author.name || ''} ${authorName}`)) { result.dropped++; continue; }
      if (LB_CAPTION.test(caption)) { result.dropped++; continue; }
      const publishedAt = v.createTimeISO || (v.createTime ? new Date(v.createTime * 1000).toISOString() : null);
      if (!publishedAt) { result.dropped++; continue; }
      result.items.push({
        id: sha1(url),
        title: caption.slice(0, 160),
        url,
        source: authorName ? `@${author.name || authorName}` : 'TikTok',
        sourceCountry: (author.region || '').length === 2 ? author.region.toUpperCase() : '',
        sourceDomain: 'tiktok.com',
        type: 'tiktok',
        // Language of the caption text itself (hashtags ignored); captions that
        // are only hashtags fall back to the query's language (cfg.lang, default en).
        lang: detectTextLang(caption, (cfg && cfg.lang) || 'en'),
        publishedAt,
        summary: caption.length > 160 ? caption : '',
        // Signed CDN cover URLs expire (x-expires); fetch.js drops them once dead.
        imageUrl: (v.videoMeta && v.videoMeta.coverUrl && !isExpiredSignedUrl(v.videoMeta.coverUrl))
          ? v.videoMeta.coverUrl : null,
        topics: detectTopics(caption),
      });
      result.kept++;
    }
  } catch (e) {
    result.error = e.message;
  }
  return result;
}
