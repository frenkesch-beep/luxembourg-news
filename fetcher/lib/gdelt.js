// GDELT DOC 2.0 API (free, keyless): recent worldwide coverage mentioning
// Luxembourg, with the publisher's REAL article URL and (often) its social
// image. Unlike Google News this needs no redirect decoding at all.
//
// URL pattern:
//   https://api.gdeltproject.org/api/v2/doc/doc?query=<q>&mode=artlist&format=json
//     &maxrecords=250&timespan=<3d>&sort=datedesc
//
// Politeness: GDELT allows one request per 5 s per IP, and GitHub runner IPs
// are shared, so even 5.5 s spacing got HTTP 429s. Hence: ONE combined query
// per run (all Latin spellings, no sourcelang), optionally a second one only
// if the first succeeded and ≥ `gapMs` (10 s) later. HTTP 429 → wait
// `retry429Ms` (15 s), retry once, then give up quietly. Connect/read timeout
// 20 s (node:https — fetch()'s connect timeout is fixed at 10 s); whole stage
// ≤ `budgetMs` (~60 s). Plain-text answers are logged, never thrown.
//
// Items go through the same rules as every other source: Luxembourgish media
// exclusion (domain + source name), keyword relevance, false-positive guard.
import https from 'node:https';
import {
  sha1, decodeEntities, domainOf, isExcludedDomain, passesKeyword, isFalsePositive,
  detectTopics, matchesExcludedSource, isAggregatorUrl, forceHttps,
} from './util.js';

export const GDELT_ENDPOINT = 'https://api.gdeltproject.org/api/v2/doc/doc';
const UA = 'LetzWorldBot/2.0 (news aggregator; +https://github.com/frenkesch-beep/luxembourg-news)';

export const GDELT_DEFAULTS = {
  timespan: '2d',
  maxrecords: 250,
  gapMs: 10000,      // between request starts (GDELT's limit is 5 s; runner IPs are shared)
  retry429Ms: 15000, // one retry after an HTTP 429
  timeoutMs: 20000,  // connect + response, per request
  budgetMs: 60000,   // whole stage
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
  const all = []; // every valid article (incl. dropped ones) — for Google News cross-matching
  const reasons = {};
  const drop = (why) => { reasons[why] = (reasons[why] || 0) + 1; };
  for (const a of articles) {
    const title = cleanTitle(a?.title);
    let url = '';
    try {
      const u = new URL(String(a?.url || '').trim());
      if (/^https?:$/.test(u.protocol)) url = u.href;
    } catch { /* invalid */ }
    const publishedAt = parseSeenDate(a?.seendate);
    if (!title || !url || !publishedAt) { drop('invalid'); continue; }
    if (isAggregatorUrl(url)) { drop('aggregator'); continue; }
    const sourceDomain = domainOf(url) || String(a?.domain || '').toLowerCase().replace(/^www\./, '');
    const rawImg = String(a?.socialimage || '').trim();
    all.push({ url, title, domain: sourceDomain, imageUrl: /^https:\/\//i.test(rawImg) ? rawImg : null });
    const source = outletNameFromDomain(a?.domain || sourceDomain) || sourceDomain;
    const sourceCountry = gdeltCountry(a?.sourcecountry);
    // Rule 1: Luxembourgish media — real domain, GDELT's domain, outlet name, LU country.
    if (isExcludedDomain(sourceDomain, excludeDomains) ||
        isExcludedDomain(String(a?.domain || '').toLowerCase(), excludeDomains)) { drop('excludedDomain'); continue; }
    if (matchesExcludedSource(source, excludeSources)) { drop('excludedSource'); continue; }
    if (sourceCountry === 'LU') { drop('luCountry'); continue; }
    const lang = gdeltLang(a?.language, cfg.lang || 'en');
    // Rule 2 (keyword relevance, title only — GDELT has no snippet; it matches
    // the query against the full text, so many titles never name Luxembourg).
    if (!passesKeyword(title, keywords[lang] || [])) { drop('keyword'); continue; }
    if (isFalsePositive(title)) { drop('falsePositive'); continue; }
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
  const dropped = Object.values(reasons).reduce((n, v) => n + v, 0);
  return { items, dropped, raw: articles.length, reasons, all };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// GET via node:https so the connect timeout can exceed undici's fixed 10 s.
function httpsGet(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout after ${timeoutMs}ms`)));
    req.on('error', reject);
  });
}

// GDELT's rate-limit text contains a contact e-mail; keep it out of our logs.
const redact = (s) => String(s).replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>');

// Run the configured GDELT queries (normally one, at most two). Returns the
// usual feed result shape plus `fetched` (raw article count), `reasons`
// (drops by category) and `diag` lines.
export async function fetchGdelt(cfg, keywords = {}, excludeDomains = [], excludeSources = [], deps = {}) {
  const result = {
    source: 'GDELT', kept: 0, dropped: 0, error: null, items: [], fetched: 0, reasons: {}, diag: [], allArticles: [],
  };
  if (!cfg || cfg.enabled === false || process.env.GDELT === '0') {
    result.error = 'disabled';
    return result;
  }
  const get = deps.get || httpsGet;
  const wait = deps.sleep || sleep;
  const opts = { ...GDELT_DEFAULTS };
  for (const k of Object.keys(GDELT_DEFAULTS)) if (cfg[k] != null) opts[k] = cfg[k];
  const queries = (Array.isArray(cfg.queries) ? cfg.queries : []).slice(0, Number(cfg.maxQueries) || 2);
  const start = Date.now();
  const deadline = start + opts.budgetMs;
  const seen = new Set();
  let lastStart = 0;
  const log = (line) => { result.diag.push(line); console.log(`  [gdelt] ${line}`); };
  const fits = (delay) => Date.now() + delay + 5000 <= deadline;

  const request = async (query) => {
    const gap = lastStart ? lastStart + opts.gapMs - Date.now() : 0;
    if (gap > 0) await wait(gap);
    lastStart = Date.now();
    const timeout = Math.max(3000, Math.min(opts.timeoutMs, deadline - Date.now()));
    const r = await get(gdeltUrl(query, opts), timeout);
    const ok = r.status >= 200 && r.status < 300;
    return { ...r, json: ok ? parseGdeltBody(r.body) : null };
  };

  for (const q of queries) {
    const query = typeof q === 'string' ? q : q.query;
    const qcfg = typeof q === 'string' ? {} : q;
    if (!query) continue;
    if (lastStart && !fits(Math.max(0, lastStart + opts.gapMs - Date.now()))) {
      log(`budget (${Math.round(opts.budgetMs / 1000)} s) — skipped "${query}"`);
      break;
    }
    let r;
    try {
      r = await request(query);
      if (r.status === 429 && fits(opts.retry429Ms)) {
        log(`"${query}" → HTTP 429 — retrying once in ${opts.retry429Ms / 1000} s`);
        await wait(opts.retry429Ms);
        lastStart = 0;
        r = await request(query);
      }
    } catch (e) {
      const msg = e.cause?.message ? `${e.message} (${e.cause.message})` : e.message;
      log(`"${query}" → ${msg} — giving up for this run`);
      result.error = `network: ${msg}`;
      break;
    }
    if (!r.json) {
      const msg = redact(String(r.body || '').replace(/\s+/g, ' ').trim().slice(0, 160));
      log(`"${query}" → HTTP ${r.status} non-JSON: ${JSON.stringify(msg)} — giving up for this run`);
      result.error = r.status === 429 ? 'HTTP 429 (rate-limited) — skipped' : `HTTP ${r.status} non-JSON`;
      break; // a further query would only hit the same limit / error
    }
    const { items, raw, reasons, all } = parseGdeltArticles(r.json, qcfg, keywords, excludeDomains, excludeSources);
    result.fetched += raw;
    result.allArticles.push(...all);
    let added = 0;
    for (const it of items) {
      if (seen.has(it.id)) { reasons.duplicate = (reasons.duplicate || 0) + 1; continue; }
      seen.add(it.id);
      result.items.push(it);
      added++;
    }
    for (const [k, v] of Object.entries(reasons)) result.reasons[k] = (result.reasons[k] || 0) + v;
    log(`"${query}" → HTTP ${r.status} articles=${raw} kept=${added} dropped=${JSON.stringify(reasons)}`);
  }
  result.kept = result.items.length;
  result.dropped = Object.values(result.reasons).reduce((n, v) => n + v, 0);
  result.seconds = (Date.now() - start) / 1000;
  return result;
}
