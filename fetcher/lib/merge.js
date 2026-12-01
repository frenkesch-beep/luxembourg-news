// History merge helpers: dedupe with cross-enrichment, sourceDomain backfill.
import { normalizeTitle, domainOf, isAggregatorUrl } from './util.js';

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
