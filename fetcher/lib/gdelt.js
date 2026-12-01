// GDELT DOC 2.0 API (free, keyless): recent worldwide coverage mentioning
// Luxembourg, with the publisher's REAL article URL and (often) its social
// image. Unlike Google News this needs no redirect decoding at all.
//
// URL pattern:
//   https://api.gdeltproject.org/api/v2/doc/doc?query=<q>&mode=artlist&format=json
//     &maxrecords=250&timespan=<3d>&sort=datedesc
//
// Politeness: GDELT asks for at most one request every 5 seconds, so queries
// run strictly sequentially with a gap of `gapMs` between request starts, and
// the whole stage stops after `budgetMs` (default ~3 min). GDELT sometimes
// answers with a plain-text message (rate limit, query syntax) instead of JSON
// — that is logged and the stage continues with the next query.
//
// Items go through the same rules as every other source: Luxembourgish media
// exclusion (domain + source name), keyword relevance, false-positive guard.
import {
  sha1, decodeEntities, domainOf, isExcludedDomain, passesKeyword, isFalsePositive,
  detectTopics, matchesExcludedSource, isAggregatorUrl, forceHttps,
} from './util.js';

export const GDELT_ENDPOINT = 'https://api.gdeltproject.org/api/v2/doc/doc';
const UA = 'LetzWorldBot/2.0 (news aggregator; +https://github.com/frenkesch-beep/luxembourg-news)';

export const GDELT_DEFAULTS = {
  timespan: '3d',
  maxrecords: 250,
  gapMs: 5500,       // ≥ 5 s between request starts (GDELT's published limit)
  timeoutMs: 20000,  // per request
  budgetMs: 175000,  // whole stage (≈ 3 min)
};

// GDELT `language` (English names) → ISO 639-1.
const LANG_CODES = {
  english: 'en', french: 'fr', german: 'de', spanish: 'es', portuguese: 'pt', italian: 'it',
  dutch: 'nl', polish: 'pl', russian: 'ru', ukrainian: 'uk', turkish: 'tr', arabic: 'ar',
  chinese: 'zh', japanese: 'ja', korean: 'ko', hindi: 'hi', greek: 'el', swedish: 'sv',
  romanian: 'ro', czech: 'cs', danish: 'da', norwegian: 'no', finnish: 'fi', hungarian: 'hu',
  bulgarian: 'bg', croatian: 'hr', serbian: 'sr', slovak: 'sk', slovenian: 'sl', lithuanian: 'lt',
  latvian: 'lv', estonian: 'et', hebrew: 'he', persian: 'fa', urdu: 'ur', bengali: 'bn',
  indonesian: 'id', malay: 'ms', thai: 'th', vietnamese: 'vi', catalan: 'ca', galician: 'gl',
  basque: 'eu', albanian: 'sq', macedonian: 'mk', bosnian: 'bs', icelandic: 'is', georgian: 'ka',
  armenian: 'hy', azerbaijani: 'az', kazakh: 'kk', tamil: 'ta', telugu: 'te', marathi: 'mr',
  gujarati: 'gu', punjabi: 'pa', malayalam: 'ml', kannada: 'kn', nepali: 'ne', sinhala: 'si',
  swahili: 'sw', afrikaans: 'af', tagalog: 'tl', filipino: 'tl', luxembourgish: 'lb',
};
export function gdeltLang(name, fallback = '') {
  if (!name) return fallback;
  return LANG_CODES[String(name).trim().toLowerCase()] || fallback;
}

// GDELT `sourcecountry` (English country names) → ISO 3166-1 alpha-2, best effort.
const COUNTRY_CODES = {
  'united states': 'US', 'united kingdom': 'GB', 'france': 'FR', 'germany': 'DE', 'belgium': 'BE',
  'netherlands': 'NL', 'switzerland': 'CH', 'austria': 'AT', 'italy': 'IT', 'spain': 'ES',
  'portugal': 'PT', 'ireland': 'IE', 'luxembourg': 'LU', 'poland': 'PL', 'czech republic': 'CZ',
  'czechia': 'CZ', 'slovakia': 'SK', 'hungary': 'HU', 'romania': 'RO', 'bulgaria': 'BG',
  'greece': 'GR', 'cyprus': 'CY', 'malta': 'MT', 'denmark': 'DK', 'sweden': 'SE', 'norway': 'NO',
  'finland': 'FI', 'iceland': 'IS', 'estonia': 'EE', 'latvia': 'LV', 'lithuania': 'LT',
  'slovenia': 'SI', 'croatia': 'HR', 'serbia': 'RS', 'bosnia and herzegovina': 'BA',
  'bosnia-herzegovina': 'BA', 'montenegro': 'ME', 'albania': 'AL', 'macedonia': 'MK',
  'north macedonia': 'MK', 'kosovo': 'XK', 'moldova': 'MD', 'ukraine': 'UA', 'belarus': 'BY',
  'russia': 'RU', 'turkey': 'TR', 'georgia': 'GE', 'armenia': 'AM', 'azerbaijan': 'AZ',
  'kazakhstan': 'KZ', 'canada': 'CA', 'mexico': 'MX', 'brazil': 'BR', 'argentina': 'AR',
  'chile': 'CL', 'colombia': 'CO', 'peru': 'PE', 'venezuela': 'VE', 'uruguay': 'UY',
  'ecuador': 'EC', 'bolivia': 'BO', 'paraguay': 'PY', 'cuba': 'CU', 'china': 'CN',
  'hong kong': 'HK', 'taiwan': 'TW', 'japan': 'JP', 'south korea': 'KR', 'north korea': 'KP',
  'india': 'IN', 'pakistan': 'PK', 'bangladesh': 'BD', 'sri lanka': 'LK', 'nepal': 'NP',
  'indonesia': 'ID', 'malaysia': 'MY', 'singapore': 'SG', 'thailand': 'TH', 'vietnam': 'VN',
  'philippines': 'PH', 'australia': 'AU', 'new zealand': 'NZ', 'israel': 'IL', 'iran': 'IR',
  'iraq': 'IQ', 'saudi arabia': 'SA', 'united arab emirates': 'AE', 'qatar': 'QA', 'kuwait': 'KW',
  'bahrain': 'BH', 'oman': 'OM', 'jordan': 'JO', 'lebanon': 'LB', 'syria': 'SY', 'egypt': 'EG',
  'morocco': 'MA', 'algeria': 'DZ', 'tunisia': 'TN', 'libya': 'LY', 'nigeria': 'NG', 'kenya': 'KE',
  'south africa': 'ZA', 'ghana': 'GH', 'ethiopia': 'ET', 'senegal': 'SN', 'cameroon': 'CM',
  "cote d'ivoire": 'CI', 'ivory coast': 'CI', 'cape verde': 'CV', 'angola': 'AO',
  'mozambique': 'MZ', 'monaco': 'MC', 'liechtenstein': 'LI', 'andorra': 'AD', 'san marino': 'SM',
};
export function gdeltCountry(name) {
  if (!name) return '';
  return COUNTRY_CODES[String(name).trim().toLowerCase()] || '';
}

// Readable outlet names for common domains; anything else is derived from the domain.
const KNOWN_OUTLETS = {
  'reuters.com': 'Reuters', 'apnews.com': 'AP News', 'bbc.com': 'BBC', 'bbc.co.uk': 'BBC',
  'theguardian.com': 'The Guardian', 'nytimes.com': 'The New York Times', 'ft.com': 'Financial Times',
  'bloomberg.com': 'Bloomberg', 'politico.eu': 'Politico Europe', 'euronews.com': 'Euronews',
  'lemonde.fr': 'Le Monde', 'lefigaro.fr': 'Le Figaro', 'liberation.fr': 'Libération',
  'francetvinfo.fr': 'Franceinfo', 'rtbf.be': 'RTBF', 'lesoir.be': 'Le Soir', 'lalibre.be': 'La Libre',
  'spiegel.de': 'Der Spiegel', 'faz.net': 'FAZ', 'sueddeutsche.de': 'Süddeutsche Zeitung',
  'zeit.de': 'Die Zeit', 'tagesschau.de': 'tagesschau', 'welt.de': 'Welt', 'handelsblatt.com': 'Handelsblatt',
  'swr.de': 'SWR', 'saarbruecker-zeitung.de': 'Saarbrücker Zeitung', 'volksfreund.de': 'Trierischer Volksfreund',
  'elpais.com': 'El País', 'elmundo.es': 'El Mundo', 'publico.pt': 'Público', 'rtp.pt': 'RTP',
  'corriere.it': 'Corriere della Sera', 'repubblica.it': 'la Repubblica', 'ansa.it': 'ANSA',
  'nos.nl': 'NOS', 'nu.nl': 'NU.nl', 'aljazeera.com': 'Al Jazeera', 'dw.com': 'DW',
  'france24.com': 'France 24', 'rfi.fr': 'RFI', 'yahoo.com': 'Yahoo', 'msn.com': 'MSN',
  'cnbc.com': 'CNBC', 'cnn.com': 'CNN', 'forbes.com': 'Forbes', 'wsj.com': 'The Wall Street Journal',
  'economist.com': 'The Economist', 'independent.co.uk': 'The Independent', 'telegraph.co.uk': 'The Telegraph',
  'xinhuanet.com': 'Xinhua', 'news.cn': 'Xinhua', 'chinadaily.com.cn': 'China Daily', 'tass.ru': 'TASS',
  'ria.ru': 'RIA Novosti', 'nhk.or.jp': 'NHK', 'yna.co.kr': 'Yonhap', 'aa.com.tr': 'Anadolu Agency',
};
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'or', 'ne', 'go']);

export function outletNameFromDomain(domain) {
  const d = String(domain || '').toLowerCase().replace(/^www\./, '');
  if (!d) return '';
  if (KNOWN_OUTLETS[d]) return KNOWN_OUTLETS[d];
  const parts = d.split('.');
  // Registrable label: "lemonde" of lemonde.fr, "abc" of abc.net.au.
  let i = parts.length - 2;
  if (i > 0 && SECOND_LEVEL.has(parts[i]) && parts[parts.length - 1].length === 2) i--;
  const label = parts[Math.max(0, i)] || d;
  if (label.length <= 4) return label.toUpperCase();
  return label.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// "20261130T141500Z" → "2026-11-30T14:15:00.000Z" (null if malformed).
export function parseSeenDate(s) {
  const m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})(\d{2})(\d{2})Z?$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return isNaN(d) ? null : d.toISOString();
}

export function gdeltUrl(query, opts = {}) {
  const o = { ...GDELT_DEFAULTS, ...opts };
  return `${GDELT_ENDPOINT}?query=${encodeURIComponent(query)}&mode=artlist&format=json` +
    `&maxrecords=${o.maxrecords}&timespan=${encodeURIComponent(o.timespan)}&sort=datedesc`;
}

// GDELT's JSON occasionally contains invalid escapes / raw control characters
// in titles. Parse strictly first, then with those repaired. Returns null when
// the body is not JSON at all (plain-text error / rate-limit message).
export function parseGdeltBody(body) {
  const text = String(body || '').replace(/^﻿/, '').trim();
  if (!text.startsWith('{')) return null;
  try {
    return JSON.parse(text);
  } catch {
    try {
      const fixed = text
        .replace(/[\u0000-\u001f]+/g, ' ')
        .replace(/\\(?!["\\/bfnrtu])/g, '\\\\');
      return JSON.parse(fixed);
    } catch {
      return null;
    }
  }
}

function cleanTitle(t) {
  return decodeEntities(String(t || '')).replace(/\s+/g, ' ').trim();
}

// Map GDELT artlist JSON → contract Items (pure; no network).
// `cfg.lang` is the fallback language for articles with an unknown `language`.
// Returns { items, dropped, raw }.
export function parseGdeltArticles(json, cfg = {}, keywords = {}, excludeDomains = [], excludeSources = []) {
  const articles = Array.isArray(json?.articles) ? json.articles : [];
  const items = [];
  let dropped = 0;
  for (const a of articles) {
    const title = cleanTitle(a?.title);
    let url = '';
    try {
      const u = new URL(String(a?.url || '').trim());
      if (/^https?:$/.test(u.protocol)) url = u.href;
    } catch { /* invalid */ }
    const publishedAt = parseSeenDate(a?.seendate);
    if (!title || !url || !publishedAt || isAggregatorUrl(url)) { dropped++; continue; }
    const sourceDomain = domainOf(url) || String(a?.domain || '').toLowerCase().replace(/^www\./, '');
    const source = outletNameFromDomain(a?.domain || sourceDomain) || sourceDomain;
    const sourceCountry = gdeltCountry(a?.sourcecountry);
    // Rule 1: Luxembourgish media — real domain, GDELT's domain, outlet name, LU country.
    if (isExcludedDomain(sourceDomain, excludeDomains) ||
        isExcludedDomain(String(a?.domain || '').toLowerCase(), excludeDomains) ||
        matchesExcludedSource(source, excludeSources) || sourceCountry === 'LU') {
      dropped++;
      continue;
    }
    const lang = gdeltLang(a?.language, cfg.lang || 'en');
    // Rule 2 (keyword relevance, title only — GDELT has no snippet) + false positives.
    if (!passesKeyword(title, keywords[lang] || [])) { dropped++; continue; }
    if (isFalsePositive(title)) { dropped++; continue; }
    const img = String(a?.socialimage || '').trim();
    const imageUrl = img && /^https:\/\//i.test(img) ? forceHttps(img) : null;
    items.push({
      id: sha1(url),
      title,
      url,
      source,
      sourceCountry,
      sourceDomain,
      type: 'article',
      lang,
      publishedAt,
      summary: '',
      imageUrl,
      topics: detectTopics(title),
    });
  }
  return { items, dropped, raw: articles.length };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Strip non-ASCII alternatives from "(a OR b OR 卢森堡) sourcelang:x" — used once
// as a retry when GDELT rejects a query containing native-script terms.
export function asciiOnlyQuery(q) {
  return String(q).replace(/\(([^)]*)\)/g, (m, inner) => {
    const terms = inner.split(/\s+OR\s+/i).map((t) => t.trim()).filter((t) => t && /^[\x20-\x7e]+$/.test(t));
    if (!terms.length) return m;
    return terms.length === 1 ? terms[0] : `(${terms.join(' OR ')})`;
  });
}

// Run all configured GDELT queries sequentially. Returns the usual feed result
// shape plus `fetched` (raw article count) and `diag` lines.
export async function fetchGdelt(cfg, keywords = {}, excludeDomains = [], excludeSources = [], deps = {}) {
  const result = { source: 'GDELT', kept: 0, dropped: 0, error: null, items: [], fetched: 0, diag: [] };
  if (!cfg || cfg.enabled === false || process.env.GDELT === '0') {
    result.error = 'disabled';
    return result;
  }
  const doFetch = deps.fetch || fetch;
  const wait = deps.sleep || sleep;
  const opts = {
    ...GDELT_DEFAULTS,
    ...(cfg.timespan ? { timespan: cfg.timespan } : {}),
    ...(cfg.maxrecords ? { maxrecords: cfg.maxrecords } : {}),
    ...(cfg.gapMs != null ? { gapMs: cfg.gapMs } : {}),
    ...(cfg.budgetMs ? { budgetMs: cfg.budgetMs } : {}),
  };
  const queries = Array.isArray(cfg.queries) ? cfg.queries : [];
  const start = Date.now();
  const deadline = start + opts.budgetMs;
  const seen = new Set();
  let lastStart = 0;
  let errors = 0;
  let netFailStreak = 0; // consecutive requests with no HTTP response at all

  const request = async (query) => {
    const gap = lastStart + opts.gapMs - Date.now();
    if (gap > 0) await wait(gap);
    lastStart = Date.now();
    const res = await doFetch(gdeltUrl(query, opts), {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
    const body = await res.text();
    return { status: res.status, body, json: res.ok ? parseGdeltBody(body) : null };
  };

  for (const q of queries) {
    const query = typeof q === 'string' ? q : q.query;
    const qcfg = typeof q === 'string' ? {} : q;
    if (!query) continue;
    // Next request must fit in the budget (gap + a typical response time).
    if (Date.now() + opts.gapMs + 3000 > deadline) {
      const line = `GDELT budget (${Math.round(opts.budgetMs / 1000)} s) reached — skipped remaining queries from "${query}"`;
      result.diag.push(line);
      console.log(`  [gdelt] ${line}`);
      break;
    }
    try {
      let r = await request(query);
      netFailStreak = 0;
      let used = query;
      if (!r.json && r.status < 500 && r.status !== 429 && /[^\x00-\x7f]/.test(query) &&
          Date.now() + opts.gapMs + 3000 < deadline) {
        // GDELT may reject native-script terms — retry once with the ASCII terms only.
        console.log(`  [gdelt] "${query}" → HTTP ${r.status} non-JSON ${JSON.stringify(r.body.slice(0, 160))} — retrying ASCII-only`);
        used = asciiOnlyQuery(query);
        r = await request(used);
      }
      if (!r.json) {
        errors++;
        const msg = r.body.replace(/\s+/g, ' ').trim().slice(0, 200);
        const line = `"${used}" → HTTP ${r.status} non-JSON: ${JSON.stringify(msg)}`;
        result.diag.push(line);
        console.log(`  [gdelt] ${line}`);
        if (r.status === 429 || /limit requests|rate limit|too many/i.test(msg)) await wait(opts.gapMs);
        continue;
      }
      const { items, dropped, raw } = parseGdeltArticles(r.json, qcfg, keywords, excludeDomains, excludeSources);
      result.fetched += raw;
      result.dropped += dropped;
      let added = 0;
      for (const it of items) {
        if (seen.has(it.id)) continue;
        seen.add(it.id);
        result.items.push(it);
        added++;
      }
      const line = `"${used}" → HTTP ${r.status} articles=${raw} kept=${items.length} new=${added}`;
      result.diag.push(line);
      console.log(`  [gdelt] ${line}`);
    } catch (e) {
      errors++;
      const msg = e.cause?.message ? `${e.message} (${e.cause.message})` : e.message;
      result.diag.push(`"${query}" → ${msg}`);
      console.log(`  [gdelt] "${query}" → ${msg}`);
      // Host unreachable (offline sandbox / outage): don't spend the budget waiting.
      if (++netFailStreak >= 3) {
        result.diag.push('GDELT unreachable (3 network failures in a row) — stopped');
        console.log('  [gdelt] unreachable (3 network failures in a row) — stopped');
        break;
      }
    }
  }
  result.kept = result.items.length;
  if (errors) result.error = `${errors}/${queries.length} queries failed${netFailStreak >= 3 ? ' (unreachable — stopped)' : ''}`;
  result.seconds = (Date.now() - start) / 1000;
  return result;
}
