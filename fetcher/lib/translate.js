// Translates item titles + summaries into the site UI languages (lb, de, fr, en).
//
// Engine chain (first available wins; whatever it leaves untranslated falls
// through to the next):
//   1. Claude — only when ANTHROPIC_API_KEY is set. Official @anthropic-ai/sdk,
//      client.messages.parse + zodOutputFormat (structured output). Model from
//      env TRANSLATE_MODEL (default claude-opus-5-5; claude-haiku-5-5 is ~40x
//      cheaper). One request translates a batch of same-language items into all
//      four site languages at once.
//   2. Google gtx (unofficial, keyless, supports Luxembourgish) — batched:
//      items are grouped by item.lang and sent with an explicit `sl=` (with
//      sl=auto Google detects ONE language per request and leaves lines in
//      other languages untouched). Each request carries ~20 newline-joined
//      lines (inner newlines normalized away); the returned line count is
//      verified and a mismatching batch is split in half and retried. gtx is
//      abandoned for the run after 5 consecutive HTTP 429s.
//
// Results are cached on each item (`translations[lang] = {title, summary}`)
// and persist through the items.json history merge, so only new items cost
// requests. Best-effort: anything left over is retried next run, and the
// frontend has its own client-side fallback.

export const SITE_LANGS = ['lb', 'de', 'fr', 'en'];

const GTX_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const MAX_SUMMARY_CHARS = 220;
const GTX_BATCH_LINES = 20;
const GTX_BATCH_CHARS = 4000;     // POST body; keeps each request modest
const GTX_CONCURRENCY = 2;
const GTX_GAP_MS = 250;           // per-worker pause between requests
const GTX_MAX_CONSECUTIVE_429 = 5;
const GTX_MAX_REQUESTS = 1500;
const CLAUDE_BATCH_ITEMS = 20;
const CLAUDE_MAX_REQUESTS = Number(process.env.TRANSLATE_MAX_CLAUDE_REQUESTS || 60);
const TIME_BUDGET_MS = Number(process.env.TRANSLATE_BUDGET_MS || 10 * 60000);

const LANG_NAMES = {
  lb: 'Luxembourgish (Lëtzebuergesch)', de: 'German', fr: 'French', en: 'English',
};

// gtx uses a few non-ISO-639-1 codes.
const GTX_CODES = { zh: 'zh-CN', he: 'iw', jv: 'jw', fil: 'tl', nb: 'no' };
export function gtxLang(code) {
  if (!code || !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(code)) return 'auto';
  return GTX_CODES[code] || code;
}

// One line of text: no inner newlines, collapsed whitespace.
export function normalizeLine(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function sourceTexts(item) {
  const title = normalizeLine(item.title);
  let summary = normalizeLine(item.summary);
  if (summary.length > MAX_SUMMARY_CHARS) summary = summary.slice(0, MAX_SUMMARY_CHARS - 1).trimEnd() + '…';
  return { title, summary };
}

function missingLangs(item) {
  if (!item.translations || typeof item.translations !== 'object' || Array.isArray(item.translations)) {
    item.translations = {};
  }
  if (!normalizeLine(item.title)) return [];
  return SITE_LANGS.filter((l) => l !== item.lang && !item.translations[l]?.title);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Claude --

let claudeDeps = null;
async function loadClaude() {
  if (claudeDeps) return claudeDeps;
  const [{ default: Anthropic }, { zodOutputFormat }, { z }] = await Promise.all([
    import('@anthropic-ai/sdk'),
    import('@anthropic-ai/sdk/helpers/zod'),
    import('zod'),
  ]);
  // A fresh object per field keeps the JSON schema flat (no $defs/$ref).
  const pair = () => z.object({ title: z.string(), summary: z.string() });
  const Schema = z.object({
    items: z.array(z.object({ i: z.number().int(), lb: pair(), de: pair(), fr: pair(), en: pair() })),
  });
  claudeDeps = { Anthropic, format: zodOutputFormat(Schema) };
  return claudeDeps;
}

const CLAUDE_SYSTEM =
  'You translate news headlines and short news snippets about Luxembourg for a ' +
  'multilingual news aggregator. Translate every input item into Luxembourgish ' +
  '(lb, standard Lëtzebuergesch orthography — never German), German (de), French (fr) ' +
  'and English (en). Keep the meaning, tone and all proper names; output plain text ' +
  'only, one line per field. If an item\'s summary is empty, return an empty summary. ' +
  'When the source is already in a target language, copy it unchanged for that language. ' +
  'Return exactly one result per input item, using the same "i" index.';

async function translateWithClaude(items, deadline, stats) {
  const model = process.env.TRANSLATE_MODEL || 'claude-opus-5-5';
  let deps;
  try {
    deps = await loadClaude();
  } catch (e) {
    console.log(`  Claude engine unavailable (${e.message}) — using gtx only.`);
    return;
  }
  const { Anthropic, format } = deps;
  const client = new Anthropic({ maxRetries: 2, timeout: 120000 });

  // Same-language batches, newest items first.
  const byLang = new Map();
  for (const it of items) {
    if (!missingLangs(it).length) continue;
    if (!byLang.has(it.lang)) byLang.set(it.lang, []);
    byLang.get(it.lang).push(it);
  }
  const batches = [];
  for (const [lang, list] of byLang) {
    for (let i = 0; i < list.length; i += CLAUDE_BATCH_ITEMS) {
      batches.push({ lang, items: list.slice(i, i + CLAUDE_BATCH_ITEMS) });
    }
  }
  batches.sort((a, b) => Date.parse(b.items[0].publishedAt) - Date.parse(a.items[0].publishedAt));

  let consecutiveErrors = 0;
  for (const batch of batches) {
    if (stats.claudeRequests >= CLAUDE_MAX_REQUESTS || Date.now() > deadline) break;
    const input = batch.items.map((it, i) => ({ i, ...sourceTexts(it) }));
    stats.claudeRequests++;
    try {
      const response = await client.messages.parse({
        model,
        max_tokens: 16000,
        output_config: { effort: 'low', format },
        system: CLAUDE_SYSTEM,
        messages: [{
          role: 'user',
          content: `Source language (ISO 639-1): ${batch.lang}\n` +
            `Items (JSON):\n${JSON.stringify(input)}`,
        }],
      });
      if (response.stop_reason === 'refusal' || !response.parsed_output) {
        stats.claudeFailures++;
        continue; // these items fall through to gtx
      }
      consecutiveErrors = 0;
      for (const out of response.parsed_output.items) {
        const it = batch.items[out.i];
        if (!it) continue;
        const src = input[out.i];
        for (const lang of missingLangs(it)) {
          const t = out[lang];
          const title = normalizeLine(t?.title);
          const summary = src.summary ? normalizeLine(t?.summary) : '';
          if (!title || (src.summary && !summary)) continue; // left for gtx
          it.translations[lang] = { title, summary };
          stats.translated++;
          stats.byEngine.claude++;
        }
      }
    } catch (e) {
      stats.claudeFailures++;
      consecutiveErrors++;
      const status = e?.status;
      // Bad key / no access / unknown model / out of credit: stop using Claude this run.
      if ([400, 401, 403, 404].includes(status) || e instanceof Anthropic.RateLimitError ||
          consecutiveErrors >= 3) {
        console.log(`  Claude engine stopped (${status || ''} ${e.message}) — falling back to gtx.`);
        return;
      }
    }
  }
}

// ------------------------------------------------------------------- gtx --

function gtxState() {
  return { requests: 0, failures: 0, consecutive429: 0, blocked: false };
}

// One gtx request for newline-joined lines. Returns the translated array of
// lines (same length as input) or null on failure / count mismatch.
async function gtxRequest(lines, sl, tl, st) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (st.blocked || st.requests >= GTX_MAX_REQUESTS) return null;
    if (attempt > 0) await sleep(1500 * 2 ** attempt);
    st.requests++;
    try {
      const res = await fetch(`${GTX_ENDPOINT}?client=gtx&sl=${encodeURIComponent(sl)}&tl=${tl}&dt=t`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'user-agent': 'Mozilla/5.0 (compatible; LetzWorldBot/2.0; +https://github.com/frenkesch-beep/luxembourg-news)',
        },
        body: new URLSearchParams({ q: lines.join('\n') }),
        signal: AbortSignal.timeout(15000),
      });
      if (res.status === 429) {
        st.consecutive429++;
        if (st.consecutive429 >= GTX_MAX_CONSECUTIVE_429) {
          st.blocked = true;
          console.log(`  gtx: ${GTX_MAX_CONSECUTIVE_429} consecutive HTTP 429 — stopping gtx for this run.`);
          return null;
        }
        continue;
      }
      st.consecutive429 = 0;
      if (res.status >= 500) continue;
      if (!res.ok) { st.failures++; return null; }
      const data = await res.json();
      if (!Array.isArray(data?.[0])) { st.failures++; return null; }
      const out = data[0].map((seg) => (Array.isArray(seg) ? seg[0] ?? '' : '')).join('').split('\n');
      while (out.length > lines.length && !out[out.length - 1].trim()) out.pop();
      if (out.length !== lines.length) return null; // caller splits the batch
      return out.map(normalizeLine);
    } catch {
      // network / timeout — retry
    }
  }
  st.failures++;
  return null;
}

// Translate lines, splitting the batch in halves when the line count doesn't verify.
async function gtxLines(lines, sl, tl, st) {
  const out = await gtxRequest(lines, sl, tl, st);
  if (out) return out;
  if (lines.length === 1 || st.blocked) return lines.map(() => null);
  const mid = Math.ceil(lines.length / 2);
  const a = await gtxLines(lines.slice(0, mid), sl, tl, st);
  await sleep(GTX_GAP_MS);
  const b = await gtxLines(lines.slice(mid), sl, tl, st);
  return [...a, ...b];
}

async function translateWithGtx(items, deadline, stats) {
  const st = gtxState();
  // Tasks: (source lang, target lang) groups chunked into line batches.
  const groups = new Map();
  for (const it of items) {
    for (const tl of missingLangs(it)) {
      const key = `${it.lang}>${tl}`;
      if (!groups.has(key)) groups.set(key, { sl: gtxLang(it.lang), tl, items: [] });
      groups.get(key).items.push(it);
    }
  }
  const tasks = [];
  for (const g of groups.values()) {
    let cur = null;
    for (const it of g.items) {
      const src = sourceTexts(it);
      const lines = src.summary ? [src.title, src.summary] : [src.title];
      const size = lines.reduce((n, l) => n + l.length + 1, 0);
      if (!cur || cur.lines.length + lines.length > GTX_BATCH_LINES || cur.chars + size > GTX_BATCH_CHARS) {
        cur = { sl: g.sl, tl: g.tl, lines: [], chars: 0, entries: [], newest: Date.parse(it.publishedAt) || 0 };
        tasks.push(cur);
      }
      cur.entries.push({ item: it, at: cur.lines.length, hasSummary: !!src.summary });
      cur.lines.push(...lines);
      cur.chars += size;
    }
  }
  tasks.sort((a, b) => b.newest - a.newest);

  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      if (st.blocked || Date.now() > deadline || st.requests >= GTX_MAX_REQUESTS) return;
      const task = tasks[cursor++];
      const out = await gtxLines(task.lines, task.sl, task.tl, st);
      for (const e of task.entries) {
        const title = out[e.at];
        const summary = e.hasSummary ? out[e.at + 1] : '';
        if (!title || (e.hasSummary && !summary)) continue;
        if (e.item.translations[task.tl]?.title) continue;
        e.item.translations[task.tl] = { title, summary };
        stats.translated++;
        stats.byEngine.gtx++;
      }
      await sleep(GTX_GAP_MS);
    }
  };
  await Promise.all(Array.from({ length: Math.min(GTX_CONCURRENCY, tasks.length) }, worker));
  stats.requests += st.requests;
  stats.failures += st.failures;
  stats.gtxBlocked = st.blocked;
}

// ------------------------------------------------------------------ main --

// Mutates items: fills item.translations[lang] for every missing site language
// (except the item's own language, which the frontend renders from the original).
export async function translateItems(items) {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const pending = items.reduce((n, it) => n + missingLangs(it).length, 0);
  const stats = {
    pending, translated: 0, requests: 0, failures: 0, skipped: 0,
    claudeRequests: 0, claudeFailures: 0, gtxBlocked: false,
    byEngine: { claude: 0, gtx: 0 },
    engines: [],
  };
  if (pending === 0) return stats;

  if (process.env.ANTHROPIC_API_KEY) {
    stats.engines.push(`claude(${process.env.TRANSLATE_MODEL || 'claude-opus-5-5'})`);
    // Leave at least a third of the budget for the gtx fallback.
    await translateWithClaude(items, Date.now() + TIME_BUDGET_MS * 0.66, stats);
    stats.requests += stats.claudeRequests;
    stats.failures += stats.claudeFailures;
  }
  if (process.env.TRANSLATE_GTX !== '0') {
    stats.engines.push('gtx');
    await translateWithGtx(items, deadline, stats);
  }
  stats.skipped = items.reduce((n, it) => n + missingLangs(it).length, 0);
  return stats;
}
