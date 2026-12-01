// Shared helpers for the Luxembourg news fetcher.
import crypto from 'node:crypto';

export function sha1(str) {
  return crypto.createHash('sha1').update(str, 'utf8').digest('hex');
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  laquo: '«', raquo: '»', hellip: '…', mdash: '—', ndash: '–',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', euro: '€',
};

export function decodeEntities(str) {
  if (!str) return '';
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => codePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => codePoint(parseInt(d, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, name) =>
      Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : m);
}

function codePoint(n) {
  try { return String.fromCodePoint(n); } catch { return ''; }
}

// Strip HTML tags + entities, collapse whitespace, trim to `max` chars.
export function stripHtml(input, max = 300) {
  if (!input) return '';
  let text = String(input).replace(/<[^>]*>/g, ' ');
  text = decodeEntities(text);
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > max) text = text.slice(0, max - 1).trimEnd() + '…';
  return text;
}

// Return lowercase hostname of a URL, or '' if unparseable.
export function domainOf(url) {
  if (!url) return '';
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

// True if the domain is a Luxembourgish media outlet we must exclude.
export function isExcludedDomain(domain, excludeDomains) {
  if (!domain) return false;
  const d = domain.toLowerCase();
  if (d === 'lu' || d.endsWith('.lu')) return true;
  for (const ex of excludeDomains) {
    const e = ex.toLowerCase();
    if (d === e || d.endsWith('.' + e)) return true;
  }
  return false;
}

// Case-insensitive substring keyword check (works for CJK — no word boundaries).
export function passesKeyword(text, langKeywords) {
  if (!text) return false;
  const hay = text.toLowerCase();
  const list = [...(langKeywords || []), 'luxembourg', 'luxemburg'];
  for (const kw of list) {
    if (kw && hay.includes(kw.toLowerCase())) return true;
  }
  return false;
}

// Paris landmarks + Belgian province references that mention "Luxembourg" but
// are not about the country. Drop only clear matches.
const FALSE_POSITIVE_PATTERNS = [
  'jardin du luxembourg', 'jardins du luxembourg',
  'luxembourg gardens', 'luxembourg garden',
  'palais du luxembourg', 'luxembourg palace',
  'sénat', // (only combined below)
];
const FP_REGEXES = [
  /jardins?\s+du\s+luxembourg/i,
  /luxembourg\s+gardens?/i,
  /palais\s+du\s+luxembourg/i,
  /luxembourg\s+palace/i,
  /province\s+de\s+luxembourg/i,       // Belgian province (fr)
  /province\s+du\s+luxembourg/i,       // Belgian province (fr, "du")
  /luxembourg\s+belge/i,               // Belgian province ("en Luxembourg belge")
  /provincie\s+luxemburg/i,            // Belgian province (nl)
  /provinz\s+luxemburg/i,              // Belgian province (de)
  /provincia\s+di\s+lussemburgo/i,     // Belgian province (it)
  /jard[ií][mn]s?\s+d[eo]l?\s+luxemburgo/i, // Paris garden (es "jardín del", pt "jardim do")
  /pal[áa]cio\s+d[eo]l?\s+luxemburgo/i,     // Paris palace (es/pt)
  /rue\s+de\s+luxembourg/i,            // street name (Paris/Brussels)
  /rosa[\s-]+(de\s+)?luxemburgo?/i,       // the German revolutionary (+ places named after her)
  /роз[аыеуо]\w*\s+люксембург/i,       // Rosa Luxemburg (ru/uk) — streets named after her
  /r[óo][żz][aeyę]?\s+luksemburg/i,      // Rosa Luxemburg (pl "Róża/Róży Luksemburg")
  /盧森堡公園|卢森堡公园|盧森堡宮|卢森堡宫/,    // Paris garden / palace (zh)
  /vanderlei\s+luxemburgo/i,           // Brazilian football coach
  /luxemburgo['’]s\b/i,                // English possessive of "Luxemburgo" = the coach
  /\b(dr|mr|mrs|ms|miss|prof(essor)?)\.?\s+(\w+\s+)?luxembourg\b/i, // person named Luxembourg
];

// The coach "Luxemburgo" (pt/es spelling) — excluded whenever "Luxemburgo"
// co-occurs with club-football context. For YouTube the haystack includes the
// CHANNEL name, so football channels ("GP FUTEBOL NEWS", "Diversos FC") are
// caught even when YouTube auto-translates the title to English. Country
// coverage ("Portugal x Luxemburgo", diplomacy, royals) contains none of these.
const COACH_CONTEXT =
  /(vanderlei|ancelotti|neymar|rom[áa]rio|\bneto\b|denilson|leomar|\bftf\b|\bcbf\b|palmeiras|corinthians|flamengo|cruzeiro|sele[çc][ãa]o brasileira|ex-?t[ée]cnico|t[ée]cnico|treinador|entrenador|real madrid|futebol|f[úu]tbol|football|esportes?|deportes?|\bfc\b|eliminat)/i;

export function isFalsePositive(text) {
  if (!text) return false;
  if (FP_REGEXES.some((re) => re.test(text))) return true;
  if (/luxemburgo/i.test(text) && COACH_CONTEXT.test(text)) return true;
  return false;
}

// Source/channel-name exclusion (Luxembourgish media identified by name rather
// than domain — e.g. YouTube channels). Patterns come from sources.json
// excludeSources and are treated as case-insensitive regexes.
export function matchesExcludedSource(name, patterns) {
  if (!name || !patterns) return false;
  return patterns.some((p) => {
    try {
      return new RegExp(p, 'i').test(name);
    } catch {
      return name.toLowerCase().includes(p.toLowerCase());
    }
  });
}

// Multilingual topic keyword heuristic (en/fr/de/es coverage; else -> other).
const TOPIC_KEYWORDS = {
  politics: ['government', 'minister', 'election', 'parliament', 'president', 'prime minister',
    'coalition', 'gouvernement', 'ministre', 'élection', 'parlement', 'président', 'premier ministre',
    'regierung', 'minister', 'wahl', 'parlament', 'präsident', 'kanzler',
    'gobierno', 'ministro', 'elección', 'parlamento', 'presidente'],
  economy: ['economy', 'economic', 'inflation', 'gdp', 'unemployment', 'wages', 'jobs', 'growth',
    'économie', 'inflation', 'chômage', 'croissance', 'salaire', 'emploi',
    'wirtschaft', 'arbeitslos', 'wachstum', 'löhne', 'konjunktur',
    'economía', 'crecimiento', 'empleo', 'desempleo', 'salario'],
  finance: ['bank', 'banking', 'fund', 'funds', 'investment', 'investor', 'finance', 'financial',
    'stock', 'bond', 'tax', 'budget',
    'banque', 'fonds', 'investissement', 'bourse', 'impôt', 'fiscal',
    'bank', 'fonds', 'investition', 'börse', 'steuer', 'anleihe', 'finanz',
    'banco', 'fondo', 'inversión', 'bolsa', 'impuesto', 'finanzas'],
  eu: ['european union', 'european commission', 'european parliament', 'brussels', 'eurozone',
    'meps', 'schengen', 'nato',
    'union européenne', 'commission européenne', 'parlement européen', 'bruxelles',
    'europäische union', 'europäische kommission', 'brüssel',
    'unión europea', 'comisión europea', 'bruselas'],
  sport: ['football', 'soccer', 'match', 'league', 'cup', 'olympic', 'tennis', 'cycling', 'basketball',
    'championnat', 'coupe', 'match', 'olympique', 'cyclisme',
    'fußball', 'spiel', 'liga', 'meisterschaft', 'olympia',
    'fútbol', 'partido', 'liga', 'copa', 'olímpico', 'deporte'],
  culture: ['film', 'movie', 'music', 'concert', 'festival', 'museum', 'art', 'exhibition', 'theatre',
    'musique', 'cinéma', 'exposition', 'musée', 'théâtre', 'culture',
    'musik', 'kunst', 'ausstellung', 'museum', 'kultur', 'film',
    'música', 'cine', 'exposición', 'museo', 'cultura', 'arte'],
  travel: ['travel', 'tourism', 'tourist', 'flight', 'hotel', 'airport', 'vacation', 'holiday',
    'tourisme', 'voyage', 'vol', 'aéroport', 'vacances',
    'tourismus', 'reise', 'flug', 'flughafen', 'urlaub',
    'turismo', 'viaje', 'vuelo', 'aeropuerto', 'vacaciones'],
  tech: ['tech', 'technology', 'software', 'startup', 'digital', 'satellite', 'space', 'cyber',
    'data center', 'semiconductor', 'artificial intelligence', ' ai ',
    'technologie', 'logiciel', 'numérique', 'satellite', 'espace', 'intelligence artificielle',
    'technologie', 'software', 'digital', 'weltraum', 'künstliche intelligenz',
    'tecnología', 'software', 'digital', 'satélite', 'espacio', 'inteligencia artificial'],
};

export function detectTopics(text) {
  if (!text) return ['other'];
  const hay = ' ' + text.toLowerCase() + ' ';
  const topics = [];
  for (const [topic, words] of Object.entries(TOPIC_KEYWORDS)) {
    if (words.some((w) => hay.includes(w))) topics.push(topic);
  }
  return topics.length ? topics : ['other'];
}

// Normalize a title for near-duplicate detection.
export function normalizeTitle(title) {
  return (title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();
}

// Strip a trailing " - Source Name" suffix from Google News titles.
export function stripSourceSuffix(title, sourceName) {
  if (!title) return title;
  if (sourceName && title.endsWith(' - ' + sourceName)) {
    return title.slice(0, -(sourceName.length + 3)).trim();
  }
  // Fallback: remove a trailing " - X" when X is short and looks like an outlet name.
  const m = title.match(/^(.*)\s+-\s+([^-]{2,40})$/);
  if (m && sourceName && m[2].trim() === sourceName.trim()) return m[1].trim();
  return title;
}

// Parse relative time strings like "3 days ago" -> ISO date (English youtube UI).
export function parseRelativeDate(text, now = new Date()) {
  if (!text) return null;
  // Long ("3 months ago") and YouTube's compact ("3mo ago", "19h ago") forms.
  // Alternation is longest-first so "mo" wins over "m" and "min" over "m".
  const m = text.toLowerCase().match(
    /(\d+)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mo|years?|yrs?|s|m|h|d|w|y)\s*ago/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const u = m[2];
  const unit =
    /^mo|^month/.test(u) ? 'month' :
    /^s/.test(u) ? 'second' :
    /^m/.test(u) ? 'minute' :
    /^h/.test(u) ? 'hour' :
    /^d/.test(u) ? 'day' :
    /^w/.test(u) ? 'week' : 'year';
  const ms = {
    second: 1000, minute: 60000, hour: 3600000, day: 86400000,
    week: 604800000, month: 2592000000, year: 31536000000,
  }[unit];
  return new Date(now.getTime() - n * ms);
}

// A concurrency-limited task runner. `tasks` is an array of () => Promise.
export async function runPool(tasks, limit) {
  const results = new Array(tasks.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      results[idx] = await tasks[idx]();
    }
  };
  const workers = [];
  for (let i = 0; i < Math.min(limit, tasks.length); i++) workers.push(worker());
  await Promise.all(workers);
  return results;
}

// Wrap a promise with a timeout that rejects after `ms`.
export function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms: ${label}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// True for aggregator/redirect URLs that are not the publisher's own article
// (Google News opaque redirects, Bing click-tracking links).
export function isAggregatorUrl(url) {
  const d = domainOf(url);
  return d === 'news.google.com' || d === 'bing.com' || d.endsWith('.bing.com');
}

// Upgrade http:// image URLs to https:// (the site is served over https, so
// mixed-content images would be blocked). Returns null for non-http(s) input.
export function forceHttps(url) {
  if (!url || typeof url !== 'string') return null;
  const u = url.trim();
  if (/^\/\//.test(u)) return 'https:' + u;
  if (/^http:\/\//i.test(u)) return 'https://' + u.slice(7);
  if (/^https:\/\//i.test(u)) return u;
  return null;
}

// Exclusion rule 1 applied to a finished item (used to re-filter history):
// excluded by article URL domain, by stored sourceDomain, or by source name.
export function isExcludedItem(item, excludeDomains = [], excludeSources = []) {
  if (!item) return true;
  if (isExcludedDomain(domainOf(item.url), excludeDomains)) return true;
  if (item.sourceDomain && isExcludedDomain(item.sourceDomain, excludeDomains)) return true;
  if (matchesExcludedSource(item.source, excludeSources)) return true;
  return false;
}

// False-positive guard applied to a finished item (title + summary; videos
// also include the channel name, matching the YouTube fetch-time check).
export function isFalsePositiveItem(item) {
  if (!item) return false;
  const parts = [item.title, item.summary];
  if (item.type === 'video') parts.push(item.source);
  return isFalsePositive(parts.filter(Boolean).join(' '));
}

// ---- Caption language detection (TikTok) -----------------------------------
// Captions are short and hashtag-heavy, so keyword lists (every language has
// "luxembourg"-like spellings) say nothing about the language. Strategy:
// strip hashtags/mentions/URLs/emoji, then (1) non-Latin script → language,
// (2) Latin text → stopword/diacritic scoring. Returns `fallback` when the
// remaining text is undecidable (e.g. a caption made only of hashtags).
const STOPWORDS = {
  en: ['the', 'and', 'of', 'to', 'in', 'is', 'you', 'for', 'on', 'with', 'my', 'this', 'that', 'it', 'by', 'at', 'from', 'what', 'have', 'don\'t', 'your', 'are', 'was', 'we', 'a', 'an', 'times', 'day', 'city', 'nice', 'happy', 'morning', 'over', 'vs'],
  fr: ['le', 'la', 'les', 'des', 'du', 'de', 'et', 'est', 'un', 'une', 'pour', 'avec', 'dans', 'au', 'aux', 'sur', 'qui', 'que', 'pas', 'en', 'ville', 'tu', 'je', 'vous', 'nous', 'ce', 'cette', 't\'accompagne', 'étudier', 'c\'est'],
  de: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'mit', 'ein', 'eine', 'ich', 'auf', 'für', 'den', 'dem', 'im', 'zu', 'von', 'wir', 'sie', 'es', 'auch', 'aus', 'heute', 'schön'],
  es: ['el', 'los', 'las', 'y', 'es', 'por', 'para', 'con', 'una', 'del', 'que', 'en', 'mi', 'muy', 'pero', 'como', 'más', 'este', 'esta'],
  pt: ['o', 'os', 'as', 'e', 'é', 'não', 'com', 'uma', 'do', 'da', 'dos', 'das', 'em', 'para', 'que', 'muito', 'mais', 'meu', 'minha', 'você'],
  it: ['il', 'lo', 'gli', 'e', 'è', 'non', 'con', 'una', 'di', 'della', 'del', 'che', 'per', 'sono', 'nel', 'alla', 'questo'],
  nl: ['de', 'het', 'een', 'en', 'is', 'niet', 'met', 'van', 'ik', 'op', 'voor', 'dat', 'zijn', 'naar', 'mijn', 'wij'],
  pl: ['i', 'w', 'na', 'z', 'jest', 'nie', 'się', 'to', 'do', 'że', 'jak', 'mój', 'dla', 'po'],
  tr: ['ve', 'bir', 'bu', 'için', 'ile', 'çok', 'da', 'de', 'ben', 'mi', 'gibi', 'değil'],
  sv: ['och', 'att', 'är', 'det', 'som', 'en', 'på', 'med', 'jag', 'inte', 'för', 'av'],
  ro: ['și', 'în', 'este', 'nu', 'cu', 'pe', 'la', 'din', 'o', 'un', 'care', 'să', 'pentru'],
  cs: ['a', 'je', 've', 'na', 'se', 'že', 'to', 'jsem', 'pro', 's', 'jak', 'není'],
};
const DIACRITIC_HINTS = [
  ['pl', /[ąęłńśźż]/], ['ro', /[șță]/], ['tr', /[ğış]/], ['cs', /[ěřůčš]/],
  ['pt', /[ãõ]/], ['es', /[ñ¿¡]/], ['de', /[äöüß]/], ['fr', /[éèêçàùœ]/],
];

export function detectTextLang(text, fallback = 'en') {
  const clean = String(text || '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[#@][\p{L}\p{N}_.©®]+/gu, ' ')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\u{1F1E6}-\u{1F1FF}]/gu, ' ')
    .toLowerCase();
  const letters = clean.match(/\p{L}/gu) || [];
  if (letters.length < 3) return fallback;
  const count = (re) => (clean.match(re) || []).length;
  const scripts = [
    ['ja', count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) * 3],
    ['ko', count(/\p{Script=Hangul}/gu)],
    ['zh', count(/\p{Script=Han}/gu)],
    ['ru', count(/\p{Script=Cyrillic}/gu)],
    ['ar', count(/\p{Script=Arabic}/gu)],
    ['el', count(/\p{Script=Greek}/gu)],
    ['hi', count(/\p{Script=Devanagari}/gu)],
  ].sort((a, b) => b[1] - a[1]);
  const latin = count(/\p{Script=Latin}/gu);
  if (scripts[0][1] > latin) {
    const [lang] = scripts[0];
    if (lang === 'ru' && /[іїєґ]/.test(clean)) return 'uk';
    if (lang === 'zh' && count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) > 0) return 'ja';
    return lang;
  }
  const words = clean.split(/[^\p{L}']+/u).filter(Boolean);
  const scores = {};
  for (const [lang, list] of Object.entries(STOPWORDS)) {
    const set = new Set(list);
    scores[lang] = words.filter((w) => set.has(w)).length;
  }
  for (const [lang, re] of DIACRITIC_HINTS) if (re.test(clean)) scores[lang] += 1.5;
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] === 0 || ranked[0][1] === ranked[1][1]) return fallback;
  return ranked[0][0];
}

// True when a signed CDN URL (TikTok `x-expires=<unix seconds>`) has expired.
export function isExpiredSignedUrl(url, now = Date.now()) {
  if (!url || typeof url !== 'string') return false;
  const m = url.match(/[?&]x-expires=(\d{9,11})(?:&|$)/);
  if (!m) return false;
  return Number(m[1]) * 1000 <= now;
}
