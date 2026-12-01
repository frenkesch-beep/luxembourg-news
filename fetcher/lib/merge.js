// History merge helpers: dedupe with cross-enrichment, sourceDomain backfill.
import { normalizeTitle, domainOf, isAggregatorUrl } from './util.js';
import { titleKey, keySimilarity, stripTitleSuffix, sameSite } from './gnmatch.js';

// Rule 3: dedupe by id, then by normalized title; the first-seen copy is kept.
// Cross-enrichment: when a dropped duplicate has an image, a summary or a real
// publisher URL that the kept copy lacks, copy them onto the kept copy (e.g. a
// Bing copy of a story first seen via Google News supplies the thumbnail,
// snippet and real URL). The kept copy's id never changes.
export function dedupe(list) {
  const byId = new Map();
  const byTitle = new Map();
  const out = [];
  for (const it of list) {
    if (!it || !it.id || !it.url) continue;
    const tnorm = normalizeTitle(it.title);
    const kept = byId.get(it.id) || (tnorm && byTitle.get(tnorm));
    if (kept) {
      crossEnrich(kept, it);
      continue;
    }
    byId.set(it.id, it);
    if (tnorm) byTitle.set(tnorm, it);
    out.push(it);
  }
  return out;
}

function crossEnrich(kept, dup) {
  if (kept === dup || kept.type === 'movie') return;
  if (!kept.imageUrl && dup.imageUrl) kept.imageUrl = dup.imageUrl;
  if (!kept.summary && dup.summary) {
    kept.summary = dup.summary;
    // Cached translations were made without a summary — take the duplicate's
    // if it has complete ones, else let them be redone with the summary.
    const dupTr = dup.translations || {};
    const complete = Object.values(dupTr).some((t) => t?.title && t?.summary);
    kept.translations = complete ? { ...dupTr } : {};
  }
  if (isAggregatorUrl(kept.url) && dup.url && !isAggregatorUrl(dup.url)) {
    kept.url = dup.url;
    kept.sourceDomain = dup.sourceDomain || domainOf(dup.url);
  }
  if (!kept.sourceDomain && dup.sourceDomain) kept.sourceDomain = dup.sourceDomain;
}

// Fill sourceDomain where derivable: from the item's own real URL, or (Google
// News items stored before sourceDomain existed) from another item of the
// same outlet name that has one.
export function backfillSourceDomains(items) {
  const byName = new Map();
  for (const it of items) {
    if (it.sourceDomain && it.source && it.type === 'article' && !byName.has(it.source.toLowerCase())) {
      byName.set(it.source.toLowerCase(), it.sourceDomain);
    }
  }
  for (const it of items) {
    if (it.sourceDomain) continue;
    if (!isAggregatorUrl(it.url)) {
      const d = domainOf(it.url);
      if (d) { it.sourceDomain = d; continue; }
    }
    const d = it.source && byName.get(it.source.toLowerCase());
    if (d) it.sourceDomain = d;
  }
}

// Google News items (opaque news.google.com URL) whose story we already have
// from a real source are dropped: fuzzy title match (normalized, token overlap
// ≥ 0.8 on the same site, or ≥ 0.9 across different outlets), same language,
// published within `maxDays` of each other. The real-URL item is kept and gets
// any translations / topics it lacks. Runs on fresh + history items every run.
// Returns { items, removed }.
export function removeGoogleNewsDuplicates(items, { sameSiteMin = 0.8, crossSiteMin = 0.9, maxDays = 7 } = {}) {
  const real = [];
  for (const it of items) {
    if (it && it.type === 'article' && it.url && !isAggregatorUrl(it.url) && it.title) {
      real.push({ it, key: titleKey(stripTitleSuffix(it.title, it.source)), t: Date.parse(it.publishedAt) || 0,
        site: it.sourceDomain || domainOf(it.url) });
    }
  }
  // Index real items by token, so each Google News item is compared only with
  // items that share at least one title token.
  const byToken = new Map();
  real.forEach((r, i) => {
    for (const tok of r.key.tokens) {
      if (!byToken.has(tok)) byToken.set(tok, []);
      byToken.get(tok).push(i);
    }
  });
  const drop = new Set();
  for (const it of items) {
    if (!it || it.type !== 'article' || !isAggregatorUrl(it.url) || !it.title) continue;
    const key = titleKey(stripTitleSuffix(it.title, it.source));
    const t = Date.parse(it.publishedAt) || 0;
    const seen = new Set();
    let best = null;
    let bestScore = 0;
    for (const tok of key.tokens) {
      for (const i of byToken.get(tok) || []) {
        if (seen.has(i)) continue;
        seen.add(i);
        const r = real[i];
        if (r.it.lang !== it.lang || Math.abs(r.t - t) > maxDays * 86400000) continue;
        const score = keySimilarity(key, r.key);
        const min = sameSite(r.site, it.sourceDomain) ? sameSiteMin : crossSiteMin;
        if (score >= min && score > bestScore) { best = r.it; bestScore = score; }
      }
    }
    if (!best) continue;
    carryOver(best, it);
    drop.add(it);
  }
  return { items: items.filter((it) => !drop.has(it)), removed: drop.size };
}

function carryOver(kept, gn) {
  const tr = gn.translations && typeof gn.translations === 'object' ? gn.translations : {};
  if (!kept.translations || typeof kept.translations !== 'object' || Array.isArray(kept.translations)) kept.translations = {};
  for (const [lang, t] of Object.entries(tr)) {
    if (lang === kept.lang || kept.translations[lang]?.title || !t?.title) continue;
    // A title-only translation would leave the kept item's summary untranslated.
    if (kept.summary && !t.summary) continue;
    kept.translations[lang] = { ...t };
  }
  const topics = new Set([...(kept.topics || []), ...(gn.topics || [])]);
  if (topics.size > 1) topics.delete('other');
  kept.topics = [...topics];
  if (!kept.sourceDomain && gn.sourceDomain) kept.sourceDomain = gn.sourceDomain;
}
