// Пробник №4: скачивание малых файлов hunspell ru_RU (pinned commit), SHA-256, анализ формата;
// полная разметка страницы-формы «дома», «столом»; статистика all-titles-in-ns0.
// Запуск: node tools/dictionary/sources/probe-hunspell.mjs
// Большие файлы скачиваются во временный каталог, в репозиторий кладутся только малые пробники.
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const TMP = join(process.env.TEMP || 'C:\\Users\\79033\\AppData\\Local\\Temp', 'opencode', 'wg-dict-probe');
mkdirSync(TMP, { recursive: true });
const UA = 'WordGardenDictionaryResearch/1.0 (offline word game; dictionary source audit; Node fetch)';
const COMMIT = '79195b017e6d70151337856c59e7d13d311d6630'; // LibreOffice/dictionaries master, 2026-11-24
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function download(name, url, dest) {
  const entry = { name, url, checkedAt: new Date().toISOString() };
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(180000) });
  entry.status = res.status;
  if (!res.ok) { entry.error = 'HTTP ' + res.status; results.push(entry); console.log(JSON.stringify(entry)); return null; }
  const buf = Buffer.from(await res.arrayBuffer());
  entry.bytes = buf.length;
  entry.sha256 = sha256(buf);
  writeFileSync(dest, buf);
  entry.savedTo = dest;
  results.push(entry);
  console.log(JSON.stringify(entry));
  return buf;
}

// --- hunspell ru_RU ---
const dicBuf = await download('ru_RU.dic', `https://raw.githubusercontent.com/LibreOffice/dictionaries/${COMMIT}/ru_RU/ru_RU.dic`, join(TMP, 'ru_RU.dic'));
const affBuf = await download('ru_RU.aff', `https://raw.githubusercontent.com/LibreOffice/dictionaries/${COMMIT}/ru_RU/ru_RU.aff`, join(HERE, 'ru_RU.aff'));
const readmeBuf = await download('README_ru_RU.txt', `https://raw.githubusercontent.com/LibreOffice/dictionaries/${COMMIT}/ru_RU/README_ru_RU.txt`, join(HERE, 'README_ru_RU.txt'));

if (dicBuf) {
  const text = dicBuf.toString('utf8');
  const lines = text.split('\n');
  const declaredCount = parseInt(lines[0], 10);
  const entries = lines.slice(1).filter((l) => l.trim().length > 0);
  // статистика флагов
  const flagCount = new Map();
  let withFlags = 0, upperFirst = 0, allUpper = 0, withHyphen = 0, withYo = 0;
  const lenHist = {};
  for (const e of entries) {
    const slash = e.indexOf('/');
    const word = slash === -1 ? e : e.slice(0, slash);
    const flags = slash === -1 ? '' : e.slice(slash + 1);
    if (flags) { withFlags++; for (const f of flags) flagCount.set(f, (flagCount.get(f) || 0) + 1); }
    if (/^[А-ЯЁ]/.test(word)) upperFirst++;
    if (/^[А-ЯЁ0-9]+$/.test(word) && word.length > 1) allUpper++;
    if (word.includes('-')) withHyphen++;
    if (word.includes('ё') || word.includes('Ё')) withYo++;
    const L = word.length; lenHist[L] = (lenHist[L] || 0) + 1;
  }
  const has = (w) => entries.some((e) => (e.indexOf('/') === -1 ? e : e.slice(0, e.indexOf('/'))) === w);
  const stats = {
    declaredCount, actualEntries: entries.length, withFlags,
    distinctFlags: flagCount.size,
    topFlags: [...flagCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40),
    upperFirst, allUpper, withHyphen, withYo,
    lenHist,
    probes: { 'Москва': has('Москва'), 'Аарон': has('Аарон'), 'СССР': has('СССР'), 'дом': has('дом'), 'ёлка': has('ёлка'), 'елка': has('елка'), 'стол': has('стол'), 'ножницы': has('ножницы') },
    sampleLines: entries.slice(0, 40),
  };
  writeFileSync(join(HERE, 'probe-hunspell-stats.json'), JSON.stringify(stats, null, 2), 'utf8');
  writeFileSync(join(HERE, 'ru_RU.dic.sample.txt'), lines.slice(0, 120).join('\n') + '\n', 'utf8');
  console.log('STATS:', JSON.stringify({ declaredCount, actualEntries: entries.length, withFlags, distinctFlags: flagCount.size, upperFirst, allUpper, withHyphen, withYo, probes: stats.probes }));
}

// --- полные wikitext страниц-форм ---
const api = 'https://ru.wiktionary.org/w/api.php';
const q = (params) => `${api}?${new URLSearchParams({ format: 'json', ...params })}`;
for (const page of ['дома', 'столом']) {
  const entry = { name: 'wikitext-' + page, url: q({ action: 'parse', page, prop: 'wikitext' }), checkedAt: new Date().toISOString() };
  try {
    const res = await fetch(entry.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
    entry.status = res.status;
    const j = await res.json();
    const wt = j.parse && j.parse.wikitext && j.parse.wikitext['*'] || '';
    entry.bodyBytes = Buffer.byteLength(wt, 'utf8');
    writeFileSync(join(HERE, `probe-wikitext-${page === 'дома' ? 'doma-full' : 'stolom'}.json`), JSON.stringify(j), 'utf8');
    // показать морфологические шаблоны страницы
    const templates = [...wt.matchAll(/\{\{(сущ[^|}]*|форма[^|}]*|adv[^|}]*|прил[^|}]*)/g)].map((m) => m[1]);
    entry.morphTemplates = templates;
    const catLinks = [...wt.matchAll(/\[\[Категория:([^\]|]+)/g)].map((m) => m[1]);
    entry.categories = catLinks;
  } catch (err) { entry.error = String(err && err.message || err); }
  results.push(entry);
  console.log(JSON.stringify(entry));
  await sleep(1500);
}

// --- all-titles-in-ns0.gz (9,3 МБ): верхняя оценка объёма ---
const titlesBuf = await download('all-titles-in-ns0.gz', 'https://dumps.wikimedia.org/ruwiktionary/20261201/ruwiktionary-20261201-all-titles-in-ns0.gz', join(TMP, 'all-titles.gz'));
if (titlesBuf) {
  const titles = gunzipSync(titlesBuf).toString('utf8').split('\n').filter(Boolean);
  const cyrLower = /^[а-яё]+$/;
  let cyrLowerCount = 0, len38 = 0, upperFirstCount = 0;
  for (const t of titles) {
    if (cyrLower.test(t)) { cyrLowerCount++; if (t.length >= 3 && t.length <= 8) len38++; }
    if (/^[А-ЯЁ]/.test(t)) upperFirstCount++;
  }
  const tstats = { totalTitles: titles.length, cyrLowercaseOnly: cyrLowerCount, cyrLowerLen3to8: len38, upperFirst: upperFirstCount, sample: titles.slice(0, 15) };
  writeFileSync(join(HERE, 'probe-titles-stats.json'), JSON.stringify(tstats, null, 2), 'utf8');
  console.log('TITLES:', JSON.stringify(tstats));
}

writeFileSync(join(HERE, 'probe-report-4.json'), JSON.stringify(results, null, 2), 'utf8');
console.log('DONE: probe-report-4.json written; TMP=' + TMP);