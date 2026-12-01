// Offline tests for the data pipeline. Run: npm test  (node --test fetcher/test/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { parseBingRss, realUrlFromBingLink, bingImageUrl, bingFeedUrl } from '../lib/bing.js';
import { parseLinkPreview, needsEnrichment } from '../lib/enrich.js';
import { dedupe, backfillSourceDomains } from '../lib/merge.js';
import { buildFeed, xmlEscape } from '../lib/feeds.js';
import { gtxLang, normalizeLine } from '../lib/translate.js';
import {
  parseGdeltArticles, parseGdeltBody, parseSeenDate, gdeltLang, gdeltCountry, outletNameFromDomain,
  gdeltUrl, fetchGdelt,
} from '../lib/gdelt.js';
import { tiktokPlan } from '../lib/tiktok.js';
import {
  isExcludedItem, isFalsePositiveItem, isAggregatorUrl, forceHttps, domainOf,
  isFalsePositive, matchesExcludedSource, detectTextLang, isExpiredSignedUrl, isExcludedDomain,
} from '../lib/util.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(resolve(here, 'fixtures', name), 'utf8');
const sources = JSON.parse(readFileSync(resolve(here, '../../data/sources.json'), 'utf8'));
const { keywords, excludeDomains, excludeSources } = sources;

test('sources.json has ~16 Bing markets with lang/mkt/query', () => {
  assert.ok(Array.isArray(sources.bingNews) && sources.bingNews.length >= 14);
  for (const m of sources.bingNews) {
    assert.match(m.lang, /^[a-z]{2}$/);
    assert.match(m.mkt, /^[a-z]{2}-[A-Z]{2}$/);
    assert.ok(m.query);
    assert.ok(keywords[m.lang], `keywords for ${m.lang}`);
  }
  assert.equal(sources.bingNewsEnabled, false, 'Bing is off by default (HTML on runner IPs)');
});

test('sources.json: sporadic TikTok, one combined GDELT query, many outlet feeds', () => {
  assert.deepEqual(sources.tiktok.queries, ['luxembourg']);
  assert.equal(sources.tiktok.resultsPerQuery, 10);
  assert.equal(sources.tiktok.intervalDays, 7);
  assert.equal(sources.tiktok.backoffDaysOn402, 30);
  const g = sources.gdelt;
  assert.equal(g.enabled, true);
  assert.ok(g.queries.length >= 1 && g.queries.length <= 2);
  assert.ok(!/sourcelang/.test(g.queries[0].query));
  assert.match(g.queries[0].query, /luxembourg OR luxemburg OR luxemburgo OR lussemburgo OR luksemburg/);
  assert.ok(g.gapMs >= 10000 && g.budgetMs <= 60000 && g.timeoutMs >= 20000);
  // outlets: 60+ foreign feeds, unique names/URLs, no .lu, known languages
  const o = sources.outlets;
  assert.ok(o.length >= 60, `outlets: ${o.length}`);
  assert.equal(new Set(o.map((x) => x.name)).size, o.length);
  assert.equal(new Set(o.map((x) => x.feedUrl || x.siteUrl)).size, o.length);
  for (const x of o) {
    const url = x.feedUrl || x.siteUrl;
    assert.match(url, /^https:\/\//, `${x.name}: feedUrl or siteUrl`);
    assert.ok(!isExcludedDomain(domainOf(url), excludeDomains), url);
    assert.ok(!matchesExcludedSource(x.name, excludeSources), `${x.name} matches excludeSources`);
    assert.ok(keywords[x.lang], `keywords for ${x.lang}`);
    assert.equal(typeof x.keywordFilter, 'boolean');
  }
  assert.ok(o.some((x) => x.keywordFilter === false), 'has Luxembourg topic feeds');
});

test('parseGdeltArticles: real URLs, https images, lang/country mapping, filters', () => {
  const json = parseGdeltBody(fixture('gdelt-artlist.json'));
  assert.ok(json, 'repairs invalid escapes in GDELT JSON');
  const { items, dropped, raw, reasons } = parseGdeltArticles(json, { lang: 'en' }, keywords, excludeDomains, excludeSources);
  assert.equal(raw, 11);
  assert.deepEqual(items.map((i) => i.sourceDomain),
    ['reuters.com', 'lemonde.fr', 'xinhuanet.com', 'example-news.co.uk']);
  // dropped: wort.lu, RTL Today (name), LU source country, Jardin du Luxembourg,
  // off-topic, bad seendate, news.google.com
  assert.equal(dropped, 7);
  assert.deepEqual(reasons, {
    excludedDomain: 1, excludedSource: 1, luCountry: 1, falsePositive: 1, keyword: 1, invalid: 1, aggregator: 1,
  });
  const [reuters, lemonde, xinhua, ex] = items;
  assert.equal(reuters.url, 'https://www.reuters.com/world/europe/luxembourg-pm-visits-kyiv-2026-11-30/');
  assert.equal(reuters.id, createHash('sha1').update(reuters.url).digest('hex'));
  assert.equal(reuters.source, 'Reuters');
  assert.equal(reuters.sourceCountry, 'GB');
  assert.equal(reuters.lang, 'en');
  assert.equal(reuters.publishedAt, '2026-11-30T14:15:00.000Z');
  assert.equal(reuters.imageUrl, 'https://www.reuters.com/resizer/abc.jpg');
  assert.equal(reuters.summary, '');
  assert.equal(reuters.type, 'article');
  assert.equal(lemonde.title, 'Le Luxembourg et la fiscalité des fonds');
  assert.equal(lemonde.lang, 'fr');
  assert.equal(lemonde.source, 'Le Monde');
  assert.equal(lemonde.sourceCountry, 'FR');
  assert.equal(lemonde.imageUrl, null, 'http images are skipped');
  assert.equal(xinhua.lang, 'zh');
  assert.equal(xinhua.imageUrl, null);
  assert.equal(xinhua.source, 'Xinhua');
  assert.equal(ex.source, 'Example News');
  for (const it of items) {
    assert.ok(!isAggregatorUrl(it.url));
    assert.ok(!isExcludedItem(it, excludeDomains, excludeSources));
    assert.ok(!isFalsePositiveItem(it));
    assert.ok(it.topics.length >= 1);
  }
});

test('GDELT helpers', () => {
  assert.equal(parseSeenDate('20261130T141500Z'), '2026-11-30T14:15:00.000Z');
  assert.equal(parseSeenDate('2026-11-30'), null);
  assert.equal(gdeltLang('Portuguese'), 'pt');
  assert.equal(gdeltLang('Klingon', 'en'), 'en');
  assert.equal(gdeltCountry('United States'), 'US');
  assert.equal(gdeltCountry('Atlantis'), '');
  assert.equal(outletNameFromDomain('www.theguardian.com'), 'The Guardian');
  assert.equal(outletNameFromDomain('abc.net.au'), 'ABC');
  assert.equal(outletNameFromDomain('irish-times.ie'), 'Irish Times');
  assert.equal(parseGdeltBody('Please limit requests to one every 5 seconds'), null);
  assert.equal(parseGdeltBody('{}').articles, undefined);
  assert.equal(gdeltUrl('(luxembourg OR luxemburg) sourcelang:french', { timespan: '3d' }),
    'https://api.gdeltproject.org/api/v2/doc/doc?query=(luxembourg%20OR%20luxemburg)%20sourcelang%3Afrench' +
    '&mode=artlist&format=json&maxrecords=250&timespan=3d&sort=datedesc');
});

test('fetchGdelt: 429 → one retry after 15 s, then quiet give-up; second query only after success', async () => {
  const cfg = { queries: [{ query: 'a' }, { query: 'b' }], gapMs: 10000, retry429Ms: 15000, budgetMs: 60000 };
  const waits = [];
  const sleep = async (ms) => { waits.push(ms); };
  const rl = 'Please limit requests to one every 5 seconds or contact someone@example.org for larger queries.';
  // 1) success, then the second query after a ≥ 10 s gap; cross-query duplicates counted
  let calls = [];
  let r = await fetchGdelt(cfg, keywords, excludeDomains, excludeSources, {
    sleep, get: async (url) => { calls.push(url); return { status: 200, body: fixture('gdelt-artlist.json') }; },
  });
  assert.equal(calls.length, 2);
  assert.equal(r.fetched, 22);
  assert.equal(r.kept, 4);
  assert.equal(r.reasons.duplicate, 4);
  assert.equal(r.error, null);
  assert.ok(waits.some((ms) => ms > 9000 && ms <= 10000), 'gap before the second request');
  // 2) 429 twice → exactly one retry after 15 s, no second query, no throw, e-mail redacted
  calls = []; waits.length = 0;
  r = await fetchGdelt(cfg, keywords, excludeDomains, excludeSources, {
    sleep, get: async (url) => { calls.push(url); return { status: 429, body: rl }; },
  });
  assert.equal(calls.length, 2);
  assert.ok(waits.includes(15000));
  assert.equal(r.items.length, 0);
  assert.match(r.error, /429/);
  assert.ok(r.diag.every((l) => !l.includes('@example.org')));
  // 3) 429 then success
  calls = [];
  r = await fetchGdelt({ ...cfg, queries: [{ query: 'a' }] }, keywords, excludeDomains, excludeSources, {
    sleep, get: async (url) => { calls.push(url); return calls.length === 1 ? { status: 429, body: rl } : { status: 200, body: fixture('gdelt-artlist.json') }; },
  });
  assert.equal(calls.length, 2);
  assert.equal(r.kept, 4);
  // 4) network failure → give up, no second query
  calls = [];
  r = await fetchGdelt(cfg, keywords, excludeDomains, excludeSources, {
    sleep, get: async (url) => { calls.push(url); throw new Error('connect timeout'); },
  });
  assert.equal(calls.length, 1);
  assert.match(r.error, /network/);
  const off = await fetchGdelt({ enabled: false, queries: [{ query: 'x' }] }, keywords, [], [],
    { get: async () => { throw new Error('must not be called'); } });
  assert.equal(off.items.length, 0);
});

test('topic feeds (keywordFilter:false) keep all on-topic items; generic-looking ones get keyword-filtered', async () => {
  const { parseOutletFeed } = await import('../lib/rss.js');
  const mk = (titles) => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${titles.map((t, i) =>
    `<item><title>${t}</title><link>https://ex.com/${i}</link><pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate>` +
    `<enclosure url="https://ex.com/${i}.jpg" type="image/jpeg"/></item>`).join('')}</channel></rss>`;
  const topic = await parseOutletFeed(mk(['Luxembourg PM in Paris', 'Grand Duke visits Japan', 'Statec: growth 1%',
    'Luxembourg budget', 'Fund industry hits record']), { name: 'T', lang: 'en', keywordFilter: false }, keywords, excludeDomains);
  assert.equal(topic.kept, 5);
  assert.equal(topic.items[1].imageUrl, 'https://ex.com/1.jpg');
  const generic = await parseOutletFeed(mk(['Luxembourg PM in Paris', 'a', 'b', 'c', 'd', 'e', 'f', 'g']),
    { name: 'G', lang: 'en', keywordFilter: false }, keywords, excludeDomains);
  assert.equal(generic.kept, 1);
  assert.match(generic.note, /looks generic/);
});

test('tiktokPlan: weekly at most, 402 backoff, silent without token', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const cfg = sources.tiktok;
  assert.deepEqual(tiktokPlan(cfg, {}, false, now), { run: false, reason: '', backoffDays: 30 });
  assert.equal(tiktokPlan(cfg, {}, true, now).run, true);
  assert.equal(tiktokPlan(cfg, { lastTikTokAt: '2026-11-26T00:00:00Z' }, true, now).run, false);
  assert.equal(tiktokPlan(cfg, { lastTikTokAt: '2026-11-23T00:00:00Z' }, true, now).run, true);
  const bo = tiktokPlan(cfg, { lastTikTokAt: '2026-10-01T00:00:00Z', tiktokBackoffUntil: '2026-12-20T00:00:00Z' }, true, now);
  assert.equal(bo.run, false);
  assert.match(bo.reason, /backoff/);
  assert.equal(tiktokPlan(cfg, { tiktokBackoffUntil: '2026-11-30T00:00:00Z' }, true, now).run, true);
  assert.equal(tiktokPlan(null, {}, true, now).run, false);
});

test('enrichment picks up GDELT items (real URL, image, no summary)', () => {
  assert.equal(needsEnrichment({ type: 'article', url: 'https://www.reuters.com/x', imageUrl: 'https://i/x.jpg', summary: '' }), true);
});

test('bingFeedUrl builds the documented URL', () => {
  assert.equal(
    bingFeedUrl({ lang: 'de', mkt: 'de-DE', query: 'Luxemburg' }),
    'https://www.bing.com/news/search?q=Luxemburg&format=rss&mkt=de-DE&setlang=de');
});

test('realUrlFromBingLink extracts the publisher URL and rejects aggregators', () => {
  assert.equal(
    realUrlFromBingLink('http://www.bing.com/news/apiclick.aspx?ref=FexRss&aid=&tid=X&url=https%3a%2f%2fwww.reuters.com%2fa%2fb%2f&c=1&mkt=en-us'),
    'https://www.reuters.com/a/b/');
  assert.equal(realUrlFromBingLink('http://www.bing.com/news/apiclick.aspx?ref=FexRss&tid=X'), null);
  assert.equal(realUrlFromBingLink('https://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fnews.google.com%2frss%2farticles%2fX'), null);
  assert.equal(realUrlFromBingLink('https://www.bing.com/x?url=javascript%3aalert(1)'), null);
  assert.equal(realUrlFromBingLink('https://example.org/story'), 'https://example.org/story');
});

test('bingImageUrl decodes &amp;, forces https and requests the large size', () => {
  assert.equal(bingImageUrl('http://www.bing.com/th?id=OVFT.a&amp;pid=News'),
    'https://www.bing.com/th?id=OVFT.a&pid=News&w=700&h=366&c=7');
  assert.equal(bingImageUrl('http://www.bing.com/th?id=OVFT.a&amp;pid=News', '640', '360'),
    'https://www.bing.com/th?id=OVFT.a&pid=News&w=640&h=360&c=7');
  assert.equal(bingImageUrl('https://www.bing.com/th?id=X&w=300&h=200'), 'https://www.bing.com/th?id=X&w=300&h=200');
  assert.equal(bingImageUrl('http://img.example.com/a.jpg'), 'https://img.example.com/a.jpg');
});

test('parseBingRss: real URLs, images, sources, summaries, filters', () => {
  const cfg = { lang: 'en', mkt: 'en-US', query: 'Luxembourg' };
  const { items, dropped } = parseBingRss(fixture('bing-en-US.xml'), cfg, keywords, excludeDomains, excludeSources);
  const urls = items.map((i) => i.url);
  assert.deepEqual(urls, [
    'https://www.reuters.com/markets/europe/luxembourg-central-bank-housing-2026-11-30/',
    'https://www.japantimes.co.jp/news/2026/11/29/japan/luxembourg-grand-duke-visit/',
    'https://www.ft.com/content/abc-123',
  ]);
  // dropped: luxtimes.lu, Luxembourg Gardens, rtl.lu, off-topic, missing url
  assert.equal(dropped, 5);
  for (const it of items) {
    assert.ok(!isAggregatorUrl(it.url), 'no bing/google URL');
    assert.equal(it.sourceDomain, domainOf(it.url));
    assert.equal(it.type, 'article');
    assert.equal(it.lang, 'en');
    assert.match(it.id, /^[0-9a-f]{40}$/);
    assert.ok(it.topics.length >= 1);
    assert.ok(!isNaN(Date.parse(it.publishedAt)));
  }
  const [reuters, jt, ft] = items;
  assert.equal(reuters.source, 'Reuters');
  assert.equal(reuters.imageUrl, 'https://www.bing.com/th?id=OVFT.abcDEF123&pid=News&w=700&h=366&c=7');
  assert.match(reuters.summary, /higher rates & tighter lending/);
  assert.equal(reuters.publishedAt, '2026-11-30T14:03:00.000Z');
  assert.equal(jt.source, 'The Japan Times');
  assert.equal(ft.title, "Luxembourg economy grows 1.2% — and that's a <surprise>");
  assert.equal(ft.summary, 'Statec data show Luxembourg growth beat forecasts.');
  assert.equal(ft.imageUrl, 'https://www.bing.com/th?id=OVFT.ft&pid=News&w=700&h=366&c=7');
  for (const it of items) assert.match(it.imageUrl || 'https://', /^https:\/\//);
});

test('parseLinkPreview reads og:image / og:description in any attribute order', () => {
  const p = parseLinkPreview(fixture('article.html'), 'http://example.com/news/1');
  assert.equal(p.imageUrl, 'https://cdn.example.com/img/lux-growth.jpg?w=1200&h=630');
  assert.equal(p.summary, "Statec data show Luxembourg's economy grew 1.2% in Q3 & beat forecasts.");
  const rel = parseLinkPreview('<head><meta name="twitter:image" content="/i.png"></head>', 'https://ex.org/a/b');
  assert.equal(rel.imageUrl, 'https://ex.org/i.png');
  assert.equal(rel.summary, '');
  assert.equal(parseLinkPreview('<html></html>', 'https://ex.org').imageUrl, null);
});

test('needsEnrichment only targets real-URL articles missing data', () => {
  const base = { type: 'article', url: 'https://www.reuters.com/x', imageUrl: null, summary: '' };
  assert.equal(needsEnrichment(base), true);
  assert.equal(needsEnrichment({ ...base, url: 'https://news.google.com/rss/articles/abc' }), false);
  assert.equal(needsEnrichment({ ...base, url: 'https://www.bing.com/news/apiclick.aspx?x' }), false);
  assert.equal(needsEnrichment({ ...base, enrichedAt: '2026-12-01T00:00:00Z' }), false);
  assert.equal(needsEnrichment({ ...base, imageUrl: 'https://x/y.jpg', summary: 'S' }), false);
  assert.equal(needsEnrichment({ ...base, type: 'movie' }), false);
});

test('dedupe cross-enriches the kept copy from title duplicates', () => {
  const google = {
    id: 'g1', title: 'Luxembourg central bank warns on housing', url: 'https://news.google.com/rss/articles/CBM1',
    source: 'Reuters', sourceDomain: 'reuters.com', type: 'article', imageUrl: null, summary: '',
    translations: { de: { title: 'Luxemburgs Zentralbank warnt', summary: '' } },
  };
  const bing = {
    id: 'b1', title: 'Luxembourg Central Bank warns on housing!', url: 'https://www.reuters.com/x',
    source: 'Reuters', sourceDomain: 'reuters.com', type: 'article', imageUrl: 'https://www.bing.com/th?id=1',
    summary: 'House prices fell.', translations: {},
  };
  const out = dedupe([google, bing]);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 'g1');
  assert.equal(out[0].url, 'https://www.reuters.com/x');
  assert.equal(out[0].imageUrl, 'https://www.bing.com/th?id=1');
  assert.equal(out[0].summary, 'House prices fell.');
  assert.deepEqual(out[0].translations, {}, 'title-only translations are redone with the summary');
  // id duplicates enrich too, and existing values are never overwritten
  const a = { id: 'x', title: 'A', url: 'https://a.com/1', imageUrl: 'https://a/1.jpg', summary: 'keep' };
  const b = { id: 'x', title: 'A2', url: 'https://a.com/1', imageUrl: 'https://a/2.jpg', summary: 'other' };
  const o2 = dedupe([a, b]);
  assert.equal(o2.length, 1);
  assert.equal(o2[0].imageUrl, 'https://a/1.jpg');
  assert.equal(o2[0].summary, 'keep');
});

test('backfillSourceDomains derives domains from URLs and outlet names', () => {
  const items = [
    { type: 'article', source: 'Reuters', url: 'https://www.reuters.com/a', sourceDomain: 'reuters.com' },
    { type: 'article', source: 'Reuters', url: 'https://news.google.com/rss/articles/x' },
    { type: 'article', source: 'Le Monde', url: 'https://www.lemonde.fr/a' },
    { type: 'article', source: 'Mystery', url: 'https://news.google.com/rss/articles/y' },
  ];
  backfillSourceDomains(items);
  assert.deepEqual(items.map((i) => i.sourceDomain), ['reuters.com', 'reuters.com', 'lemonde.fr', undefined]);
});

test('history filters catch excluded outlets and false positives', () => {
  assert.ok(isExcludedItem({ url: 'https://www.wort.lu/x', source: 'x' }, excludeDomains, excludeSources));
  assert.ok(isExcludedItem({ url: 'https://news.google.com/rss/articles/x', sourceDomain: 'rtl.lu', source: 'RTL' }, excludeDomains, excludeSources));
  assert.ok(isExcludedItem({ url: 'https://news.google.com/rss/articles/x', source: 'Luxemburger Wort' }, excludeDomains, excludeSources));
  assert.ok(!isExcludedItem({ url: 'https://www.bbc.com/x', sourceDomain: 'bbc.com', source: 'BBC' }, excludeDomains, excludeSources));
  assert.ok(isFalsePositiveItem({ type: 'article', title: 'Vanderlei Luxemburgo deixa o clube', summary: '' }));
  assert.ok(isFalsePositiveItem({ type: 'article', title: 'Picnic', summary: 'In the Jardin du Luxembourg today' }));
  assert.ok(!isFalsePositiveItem({ type: 'article', title: 'Luxembourg raises minimum wage', summary: '' }));
  assert.ok(isFalsePositive('Luxembourg Gardens'));
  assert.ok(isFalsePositive('Ремонт улицы Розы Люксембург в Иркутске'));
  assert.ok(isFalsePositive('Spór o tablicę Róży Luksemburg'));
  assert.ok(isFalsePositive('Rosa-Luxemburg-Gymnasium'));
  assert.ok(isFalsePositive('游客涌入卢森堡公园'));
  assert.ok(!isFalsePositive('Премьер Люксембурга посетил Киев'));
  assert.ok(matchesExcludedSource('RTL Today', excludeSources));
});

test('forceHttps / isAggregatorUrl helpers', () => {
  assert.equal(forceHttps('http://a.com/x.jpg'), 'https://a.com/x.jpg');
  assert.equal(forceHttps('//a.com/x.jpg'), 'https://a.com/x.jpg');
  assert.equal(forceHttps('data:image/png;base64,xx'), null);
  assert.ok(isAggregatorUrl('https://news.google.com/rss/articles/x'));
  assert.ok(isAggregatorUrl('http://www.bing.com/news/apiclick.aspx'));
  assert.ok(!isAggregatorUrl('https://www.reuters.com/'));
});

test('translate helpers: explicit gtx source codes and line normalization', () => {
  assert.equal(gtxLang('zh'), 'zh-CN');
  assert.equal(gtxLang('he'), 'iw');
  assert.equal(gtxLang('de'), 'de');
  assert.equal(gtxLang(''), 'auto');
  assert.equal(normalizeLine(' a\nb\r\n  c '), 'a b c');
});

test('buildFeed writes valid RSS 2.0 with translated titles, latest 50', () => {
  const items = [];
  for (let i = 0; i < 60; i++) {
    items.push({
      id: `id${i}`, title: `Titre ${i} <&>`, url: `https://ex.fr/${i}?a=1&b=2`, source: 'Le Monde',
      type: 'article', lang: 'fr', publishedAt: new Date(Date.UTC(2026, 10, 1, i % 24, i)).toISOString(),
      summary: i % 2 ? 'Résumé' : '', imageUrl: i === 0 ? 'https://img.ex/1.jpg' : null, topics: ['politics'],
      translations: { en: { title: `Title ${i}`, summary: i % 2 ? 'Summary' : '' } },
    });
  }
  items.push({ id: 'movie', title: 'Film (1999)', url: 'https://imdb.com/x', type: 'movie', lang: 'en', publishedAt: '2099-01-01T00:00:00Z', topics: [] });
  const en = buildFeed(items, 'en', new Date('2026-12-01T00:00:00Z'));
  const fr = buildFeed(items, 'fr', new Date('2026-12-01T00:00:00Z'));
  assert.match(en, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0"/);
  assert.equal((en.match(/<item>/g) || []).length, 50);
  assert.ok(!en.includes('Film (1999)'));
  assert.match(en, /<title>Title \d+<\/title>/);
  assert.match(fr, /<title>Titre \d+ &lt;&amp;&gt;<\/title>/);
  assert.match(en, /<link>https:\/\/ex\.fr\/\d+\?a=1&amp;b=2<\/link>/);
  assert.match(en, /<language>en<\/language>/);
  assert.match(en, /<atom:link href="https:\/\/frenkesch-beep\.github\.io\/luxembourg-news\/feed-en\.xml" rel="self"/);
  // Well-formedness smoke check: no raw ampersands outside entities.
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;)/.test(en));
  assert.equal(xmlEscape('a\u0001b'), 'ab');
});

test('detectTextLang: caption language from text, hashtags ignored', () => {
  assert.equal(detectTextLang("If you don't suffer from acrophobia, you don't know what the Lord has done for you. #acrophobia #luxembourg"), 'en');
  assert.equal(detectTextLang("Étudier au Luxembourg en 2027, New World Assistance t'accompagne. #luxembourg🇱🇺 #etudes"), 'fr');
  assert.equal(detectTextLang('Ich liebe Luxemburg und die Stadt'), 'de');
  assert.equal(detectTextLang('Премьер Люксембурга посетил Киев'), 'ru');
  assert.equal(detectTextLang('ルクセンブルクの旅'), 'ja');
  assert.equal(detectTextLang('#CapCut #luxembourg🇱🇺', 'en'), 'en');
  assert.equal(detectTextLang('#CapCut #luxembourg🇱🇺', 'de'), 'de', 'undecidable → fallback');
});

test('isExpiredSignedUrl detects dead TikTok CDN URLs', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const dead = 'https://p16-common-sign.tiktokcdn.com/tos/abc~tplv.image?dr=14575&x-expires=1794967200&x-signature=xyz';
  const live = 'https://p16-common-sign.tiktokcdn.com/tos/abc~tplv.image?x-expires=1899999999&x-signature=xyz';
  assert.equal(isExpiredSignedUrl(dead, now), true);
  assert.equal(isExpiredSignedUrl(live, now), false);
  assert.equal(isExpiredSignedUrl('https://www.bing.com/th?id=X', now), false);
});

test('parseOutletFeed: images from media:content / content:encoded / media:thumbnail, summaries', async () => {
  const { parseOutletFeed } = await import('../lib/rss.js');
  const r = await parseOutletFeed(fixture('outlet.xml'),
    { name: 'Example', lang: 'en', country: 'GB', keywordFilter: true }, keywords, excludeDomains);
  assert.equal(r.error, null);
  assert.equal(r.kept, 3);
  assert.equal(r.dropped, 1);
  assert.deepEqual(r.items.map((i) => i.imageUrl), [
    'https://img.example-news.com/a.jpg',
    'https://www.example-news.com/images/space.webp',
    'https://img.example-news.com/pod.png',
  ]);
  assert.equal(r.items[0].summary, 'Ministers meet in Luxembourg next week.');
  assert.equal(r.items[0].sourceDomain, 'example-news.com');
});

// ---- Google News → publisher article matching (gnmatch.js) ----
import {
  discoverFeedLinks, stripTitleSuffix, normalizeForMatch, titleSimilarity, findMatch, matchGoogleNewsItems,
} from '../lib/gnmatch.js';

test('discoverFeedLinks: <link rel=alternate> RSS/Atom from <head>, resolved, comments skipped, RSS first', () => {
  const links = discoverFeedLinks(fixture('publisher-home.html'), 'https://www.journal-exemple.fr/');
  assert.deepEqual(links, [
    'https://www.journal-exemple.fr/rss/une.xml?x=1&y=2',
    'https://www.journal-exemple.fr/atom.xml',
  ]);
  assert.deepEqual(discoverFeedLinks('<html><head></head></html>', 'https://x.com/'), []);
});

test('title normalization and fuzzy matching', () => {
  assert.equal(stripTitleSuffix('Luxembourg PM visits Kyiv - Reuters', 'Reuters'), 'Luxembourg PM visits Kyiv');
  assert.equal(stripTitleSuffix('Frontaliers : nouvelles règles pour le télétravail | Le Journal Exemple'),
    'Frontaliers : nouvelles règles pour le télétravail');
  assert.equal(stripTitleSuffix('A - B'), 'A - B', 'short titles are left alone');
  assert.equal(normalizeForMatch("L'économie  du Luxembourg — +1,2 % !"), 'l economie du luxembourg 1 2');
  assert.equal(titleSimilarity('Le Luxembourg veut attirer plus de fonds d’investissement',
    "LE LUXEMBOURG veut attirer plus de fonds d'investissement"), 1);
  assert.ok(titleSimilarity('Luxembourg PM visits Kyiv and pledges more aid',
    'Luxembourg PM visits Kyiv, pledges more aid') >= 0.8);
  assert.ok(titleSimilarity('Luxembourg PM visits Kyiv', 'Luxembourg PM visits Paris') < 0.8);
  assert.equal(titleSimilarity('卢森堡首相会见中国代表团', '卢森堡首相会见中国代表团'), 1);
  assert.ok(titleSimilarity('卢森堡首相会见中国代表团成员', '卢森堡首相会见美国代表团') < 0.8);
  assert.equal(titleSimilarity('Luxembourg', 'Luxembourg news'), 0, 'too short to fuzzy-match');
});

test('findMatch requires the same site and a close title', () => {
  const item = { title: 'Luxembourg PM visits Kyiv, pledges more aid - Reuters', source: 'Reuters', sourceDomain: 'reuters.com' };
  const entries = [
    { title: 'Luxembourg PM visits Kyiv, pledges more aid', link: 'https://www.other.com/x' },
    { title: 'Luxembourg PM visits Kyiv , pledges more aid', link: 'https://www.reuters.com/world/x/' },
    { title: 'Luxembourg PM visits Kyiv, pledges more aid', link: 'https://news.google.com/rss/articles/X' },
  ];
  assert.equal(findMatch(item, entries).link, 'https://www.reuters.com/world/x/');
  assert.equal(findMatch({ ...item, sourceDomain: 'bbc.com' }, entries), null);
});

test('matchGoogleNewsItems: GDELT cross-match, then feed discovery + matching, cache in meta', async () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const gn = (id, title, source, domain, extra = {}) => ({
    id, title, source, sourceDomain: domain, url: `https://news.google.com/rss/articles/${id}`, type: 'article',
    lang: 'fr', publishedAt: '2026-11-30T10:00:00Z', summary: '', imageUrl: null, translations: { en: { title: 't', summary: '' } }, ...extra,
  });
  const items = [
    gn('a', 'Le Luxembourg veut attirer plus de fonds d’investissement', 'Le Journal Exemple', 'journal-exemple.fr'),
    gn('b', 'Frontaliers : nouvelles règles pour le télétravail avec le Luxembourg - Le Journal Exemple', 'Le Journal Exemple', 'journal-exemple.fr'),
    gn('c', 'Luxembourg PM visits Kyiv, pledges more aid', 'Reuters', 'reuters.com'),
    gn('d', 'Luxembourg story with no feed anywhere', 'Nofeed', 'nofeed.example'),
    gn('old', 'Le Luxembourg veut attirer plus de fonds', 'Le Journal Exemple', 'journal-exemple.fr', { publishedAt: '2026-10-01T00:00:00Z' }),
  ];
  const gdelt = [{ url: 'https://www.reuters.com/world/europe/lux-pm-kyiv/', title: 'Luxembourg PM visits Kyiv , pledges more aid',
    domain: 'reuters.com', imageUrl: 'https://www.reuters.com/i.jpg' }];
  const requested = [];
  const fakeFetch = async (url) => {
    requested.push(url);
    const ok = (body, finalUrl = url) => ({ ok: true, status: 200, url: finalUrl, text: async () => body });
    if (url === 'https://journal-exemple.fr/') return ok(fixture('publisher-home.html'), 'https://www.journal-exemple.fr/');
    if (url === 'https://www.journal-exemple.fr/rss/une.xml?x=1&y=2') return ok(fixture('publisher-feed.xml'));
    if (url.startsWith('https://nofeed.example')) return { ok: false, status: 404, url, text: async () => '' };
    throw new Error(`unexpected ${url}`);
  };
  const meta = {};
  const stats = await matchGoogleNewsItems(items, meta, gdelt, { fetch: fakeFetch, now, excludeDomains });
  assert.equal(stats.candidates, 4);
  assert.equal(stats.viaGdelt, 1);
  assert.equal(stats.viaFeeds, 2);
  assert.equal(stats.domainsProbed, 2);
  assert.equal(stats.feedsFound, 1);
  const [a, b, c, d, old] = items;
  assert.equal(a.id, 'a', 'id stays stable');
  assert.equal(a.url, 'https://www.journal-exemple.fr/economie/le-luxembourg-veut-attirer-plus-de-fonds-123.html');
  assert.equal(a.imageUrl, 'https://img.journal-exemple.fr/fonds.jpg');
  assert.equal(a.summary, 'Le Grand-Duché mise sur la finance durable.');
  assert.deepEqual(a.translations, {}, 'retranslated with the new summary');
  assert.equal(b.url, 'https://www.journal-exemple.fr/frontaliers/teletravail-456.html');
  assert.equal(c.url, 'https://www.reuters.com/world/europe/lux-pm-kyiv/');
  assert.equal(c.imageUrl, 'https://www.reuters.com/i.jpg');
  assert.match(d.url, /news\.google\.com/);
  assert.match(old.url, /news\.google\.com/, 'only recent items are candidates');
  assert.equal(meta.publisherFeeds['journal-exemple.fr'].feed, 'https://www.journal-exemple.fr/rss/une.xml?x=1&y=2');
  assert.equal(meta.publisherFeeds['nofeed.example'].feed, null);
  assert.ok(requested.every((u) => !u.includes('news.google.com')), 'never requests Google News redirects');

  // Next run: cached feed fetched directly; cached "none" not re-probed within 14 days.
  requested.length = 0;
  const more = [gn('e', 'Météo : la neige arrive sur la Lorraine', 'Le Journal Exemple', 'journal-exemple.fr'),
    gn('f', 'Another Luxembourg story here today', 'Nofeed', 'nofeed.example')];
  const s2 = await matchGoogleNewsItems(more, meta, [], { fetch: fakeFetch, now, excludeDomains });
  assert.deepEqual(requested, ['https://www.journal-exemple.fr/rss/une.xml?x=1&y=2']);
  assert.equal(s2.viaFeeds, 1);
  // Unreachable hosts are not cached as "none".
  const m3 = {};
  await matchGoogleNewsItems([gn('g', 'Some Luxembourg headline for testing', 'X', 'down.example')], m3, [],
    { fetch: async () => { throw new Error('ENOTFOUND'); }, now, excludeDomains });
  assert.equal(m3.publisherFeeds['down.example'], undefined);
});

test('resolveSiteFeed: tag page → <link rel=alternate> or <page>/feed/, cached in meta', async () => {
  const { resolveSiteFeed } = await import('../lib/gnmatch.js');
  const feed = fixture('publisher-feed.xml');
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    const ok = (body) => ({ ok: true, status: 200, url, text: async () => body });
    if (url === 'https://blog.example/tag/luxembourg/') return ok('<html><head><title>x</title></head></html>');
    if (url === 'https://blog.example/tag/luxembourg/feed/') return ok(feed);
    return { ok: false, status: 404, url, text: async () => '' };
  };
  const meta = {};
  assert.equal(await resolveSiteFeed('https://blog.example/tag/luxembourg/', meta, { fetch: fakeFetch }),
    'https://blog.example/tag/luxembourg/feed/');
  calls.length = 0;
  assert.equal(await resolveSiteFeed('https://blog.example/tag/luxembourg/', meta, { fetch: fakeFetch }),
    'https://blog.example/tag/luxembourg/feed/');
  assert.equal(calls.length, 0, 'cached');
  assert.ok(isFalsePositive('Inondations dans la province du Luxembourg'));
  assert.ok(isFalsePositive('Arlon, en Luxembourg belge, sous la neige'));
});

test('removeGoogleNewsDuplicates drops GN copies of stories we have from a real source', async () => {
  const { removeGoogleNewsDuplicates } = await import('../lib/merge.js');
  const art = (id, title, url, extra = {}) => ({
    id, title, url, type: 'article', lang: 'en', publishedAt: '2026-11-30T10:00:00Z', source: 'X',
    summary: '', imageUrl: null, topics: ['other'], translations: {}, ...extra,
  });
  const g = (id, title, domain, extra = {}) => art(id, title, `https://news.google.com/rss/articles/${id}`, { sourceDomain: domain, ...extra });
  const items = [
    art('r1', 'Luxembourg PM visits Kyiv, pledges more aid', 'https://www.reuters.com/a', { sourceDomain: 'reuters.com', summary: 'S' }),
    art('r2', '卢森堡首相会见中国代表团', 'https://www.xinhuanet.com/b', { sourceDomain: 'xinhuanet.com', lang: 'zh' }),
    art('r3', 'Luxembourg fund industry hits a new record in October', 'https://www.ft.com/c', { sourceDomain: 'ft.com' }),
    // same site, 0.8 ≤ overlap: dropped; translations with summary + topics carried over
    g('g1', 'Luxembourg PM visits Kyiv and pledges more aid - Reuters', 'reuters.com', {
      source: 'Reuters', topics: ['politics'],
      translations: { de: { title: 'Luxemburgs Premier in Kiew', summary: 'Z' }, fr: { title: 'Titre seul', summary: '' } } }),
    // CJK, exact match on another site (similarity 1 ≥ 0.9): dropped
    g('g2', '卢森堡首相会见中国代表团', 'chinanews.com.cn', { lang: 'zh' }),
    // different outlet, similarity between 0.8 and 0.9: kept
    g('g3', 'Luxembourg fund industry hits a new record in September', 'bloomberg.com'),
    // different language: kept
    g('g4', 'Luxembourg PM visits Kyiv, pledges more aid', 'reuters.com', { lang: 'fr' }),
    // far apart in time: kept
    g('g5', 'Luxembourg PM visits Kyiv, pledges more aid', 'reuters.com', { publishedAt: '2026-10-01T00:00:00Z' }),
    // unrelated: kept
    g('g6', 'Luxembourg wins Eurovision comeback vote', 'bbc.com'),
  ];
  const { items: out, removed } = removeGoogleNewsDuplicates(items);
  assert.equal(removed, 2);
  assert.deepEqual(out.map((i) => i.id), ['r1', 'r2', 'r3', 'g3', 'g4', 'g5', 'g6']);
  const r1 = out[0];
  assert.deepEqual(r1.translations, { de: { title: 'Luxemburgs Premier in Kiew', summary: 'Z' } },
    'title-only translations are not carried onto an item with a summary');
  assert.deepEqual(r1.topics, ['politics']);
});
