// Our own RSS 2.0 feeds, one per site UI language: public/feed-{lb,de,fr,en}.xml.
// Latest 50 news items (movies excluded), titles/summaries in the feed's
// language when a translation exists, else the original text.
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { SITE_LANGS } from './translate.js';

export const SITE_URL = 'https://frenkesch-beep.github.io/luxembourg-news/';
const FEED_SIZE = 50;

const CHANNEL = {
  lb: { title: 'Lëtz World — Lëtzebuerg an der Weltpress', description: 'Wat déi auslännesch Press iwwer Lëtzebuerg schreift.' },
  de: { title: 'Lëtz World — Luxemburg in der Weltpresse', description: 'Was die ausländische Presse über Luxemburg schreibt.' },
  fr: { title: 'Lëtz World — Le Luxembourg dans la presse mondiale', description: 'Ce que la presse étrangère écrit sur le Luxembourg.' },
  en: { title: 'Lëtz World — Luxembourg in the world press', description: 'What the foreign press writes about Luxembourg.' },
};

// XML 1.0 text escaping (also drops characters XML 1.0 forbids).
export function xmlEscape(s) {
  return String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function localized(item, lang) {
  if (item.lang === lang) return { title: item.title, summary: item.summary || '' };
  const t = item.translations?.[lang];
  if (t?.title) return { title: t.title, summary: t.summary || item.summary || '' };
  return { title: item.title, summary: item.summary || '' };
}

export function buildFeed(items, lang, generatedAt = new Date()) {
  const ch = CHANNEL[lang] || CHANNEL.en;
  const latest = items
    .filter((it) => it && it.type !== 'movie' && it.url && it.title && !isNaN(Date.parse(it.publishedAt)))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, FEED_SIZE);
  const selfUrl = `${SITE_URL}feed-${lang}.xml`;
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xmlns:dc="http://purl.org/dc/elements/1.1/">');
  out.push('<channel>');
  out.push(`<title>${xmlEscape(ch.title)}</title>`);
  out.push(`<link>${xmlEscape(SITE_URL)}</link>`);
  out.push(`<description>${xmlEscape(ch.description)}</description>`);
  out.push(`<language>${lang}</language>`);
  out.push(`<lastBuildDate>${new Date(generatedAt).toUTCString()}</lastBuildDate>`);
  out.push('<generator>Lëtz World fetcher</generator>');
  out.push('<ttl>60</ttl>');
  out.push(`<atom:link href="${xmlEscape(selfUrl)}" rel="self" type="application/rss+xml"/>`);
  for (const it of latest) {
    const { title, summary } = localized(it, lang);
    out.push('<item>');
    out.push(`<title>${xmlEscape(title)}</title>`);
    out.push(`<link>${xmlEscape(it.url)}</link>`);
    out.push(`<guid isPermaLink="false">${xmlEscape(it.id)}</guid>`);
    out.push(`<pubDate>${new Date(it.publishedAt).toUTCString()}</pubDate>`);
    if (it.source) out.push(`<dc:creator>${xmlEscape(it.source)}</dc:creator>`);
    if (summary) out.push(`<description>${xmlEscape(summary)}</description>`);
    for (const topic of it.topics || []) out.push(`<category>${xmlEscape(topic)}</category>`);
    if (it.imageUrl && /^https?:\/\//.test(it.imageUrl)) {
      out.push(`<media:thumbnail url="${xmlEscape(it.imageUrl)}"/>`);
    }
    out.push('</item>');
  }
  out.push('</channel>');
  out.push('</rss>');
  return out.join('\n') + '\n';
}

export async function writeFeeds(items, publicDir, generatedAt = new Date()) {
  const written = [];
  for (const lang of SITE_LANGS) {
    const path = resolve(publicDir, `feed-${lang}.xml`);
    await writeFile(path, buildFeed(items, lang, generatedAt), 'utf8');
    written.push(path);
  }
  return written;
}
