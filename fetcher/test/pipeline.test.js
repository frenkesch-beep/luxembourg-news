// Offline tests for the data pipeline. Run: npm test  (node --test fetcher/test/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { parseBingRss, realUrlFromBingLink, bingImageUrl, bingFeedUrl } from '../lib/bing.js';
import { parseLinkPreview, needsEnrichment } from '../lib/enrich.js';
import { dedupe, backfillSourceDomains } from '../lib/merge.js';
import { buildFeed, xmlEscape } from '../lib/feeds.js';
import { gtxLang, normalizeLine } from '../lib/translate.js';
import {
  isExcludedItem, isFalsePositiveItem, isAggregatorUrl, forceHttps, domainOf,
  isFalsePositive, matchesExcludedSource, detectTextLang, isExpiredSignedUrl,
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
  assert.equal(sources.tiktok.resultsPerQuery, 15);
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
