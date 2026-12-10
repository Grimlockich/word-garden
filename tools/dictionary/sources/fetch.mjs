// Word Garden — воспроизводимая загрузка источников словаря (агент 11-dictionary-sources).
// Без npm-зависимостей (Node >= 20, проверено на Node 24). Dev-only инструмент.
//
// Использование:
//   node tools/dictionary/sources/fetch.mjs wiktionary   # дамп страниц 20261201 (~340 МБ) + dumpstatus.json
//   node tools/dictionary/sources/fetch.mjs hunspell     # ru_RU.dic/.aff/README (~3,5 МБ, pinned commit)
//   node tools/dictionary/sources/fetch.mjs titles       # all-titles-in-ns0.gz (~9,3 МБ, для кросс-проверок)
//   node tools/dictionary/sources/fetch.mjs all          # всё перечисленное
//   node tools/dictionary/sources/fetch.mjs verify       # только проверить хэши уже скачанного
//   node tools/dictionary/sources/fetch.mjs check        # лёгкая проверка доступности без скачивания (HEAD + dumpstatus)
//
// Каталог загрузки: tools/dictionary/sources/download/ (содержимое не коммитится, см. download/.gitignore).
// Переопределение: переменная окружения WG_DICT_DOWNLOAD_DIR.
//
// Целостность:
//   - дамп Викисловаря: SHA-1 сверяется с ОФИЦИАЛЬНЫМ dumpstatus.json (скачивается заново и сравнивается
//     с зафиксированным в sources-manifest.json; расхождение = жёсткая ошибка, источник изменился);
//   - hunspell и titles: SHA-256 сверяется с зафиксированными в sources-manifest.json значениями
//     (получены реальным скачиванием 2026-12-10).
// Поддерживается докачка (HTTP Range) для серверов, отдающих 206.

import { createWriteStream, createReadStream, existsSync, statSync, mkdirSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const MANIFEST = JSON.parse(readFileSync(join(HERE, 'sources-manifest.json'), 'utf8'));
const DOWNLOAD_DIR = process.env.WG_DICT_DOWNLOAD_DIR || join(HERE, 'download');
const UA = 'WordGardenDictionaryFetch/1.0 (Word Garden offline word game; pinned dictionary sources; Node fetch)';
const TIMEOUT_MS = 10 * 60 * 1000;

mkdirSync(DOWNLOAD_DIR, { recursive: true });

function hashFile(path) {
  return new Promise((resolve, reject) => {
    const sha1 = createHash('sha1');
    const sha256 = createHash('sha256');
    const s = createReadStream(path);
    s.on('data', (c) => { sha1.update(c); sha256.update(c); });
    s.on('error', reject);
    s.on('end', () => resolve({ sha1: sha1.digest('hex'), sha256: sha256.digest('hex') }));
  });
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} для ${url}`);
  return res.json();
}

// Скачивание с докачкой и потоковым хэшированием.
async function downloadFile(url, dest, expectedBytes) {
  let start = 0;
  if (existsSync(dest)) {
    const size = statSync(dest).size;
    if (expectedBytes && size === expectedBytes) {
      console.log(`  уже скачан (${size} байт), проверяю хэш…`);
      return { resumed: false, alreadyComplete: true };
    }
    if (size > 0 && size < (expectedBytes ?? Infinity)) start = size; // попробуем докачку
  }
  const headers = { 'User-Agent': UA, 'Accept-Encoding': 'identity' };
  if (start > 0) headers['Range'] = `bytes=${start}-`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 200 && start > 0) {
    console.log('  сервер не поддержал Range — начинаю заново');
    start = 0;
    unlinkSync(dest);
  } else if (res.status !== 200 && res.status !== 206) {
    throw new Error(`HTTP ${res.status} для ${url}`);
  }
  const flags = start > 0 ? 'a' : 'w';
  const total = res.headers.get('content-range')
    ? parseInt(res.headers.get('content-range').split('/')[1], 10)
    : (expectedBytes ?? null);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest, { flags }));
  const finalSize = statSync(dest).size;
  if (expectedBytes && finalSize !== expectedBytes) {
    throw new Error(`размер не совпал: ${finalSize} != ${expectedBytes} (${url})`);
  }
  return { resumed: start > 0, alreadyComplete: false, bytes: finalSize, total };
}

async function verifyIntegrity(dest, { sha1, sha256, bytes }, label) {
  const size = statSync(dest).size;
  if (bytes && size !== bytes) throw new Error(`${label}: размер ${size} != ожидаемый ${bytes}`);
  const h = await hashFile(dest);
  if (sha1 && h.sha1 !== sha1) throw new Error(`${label}: SHA-1 не совпал!\n  получен:  ${h.sha1}\n  ожидается: ${sha1}`);
  if (sha256 && h.sha256 !== sha256) throw new Error(`${label}: SHA-256 не совпал!\n  получен:  ${h.sha256}\n  ожидается: ${sha256}`);
  console.log(`  OK ${label}: ${size} байт, sha1=${h.sha1}${sha256 ? `, sha256=${h.sha256}` : ''}`);
  return { bytes: size, ...h };
}

const report = { startedAt: new Date().toISOString(), downloadDir: DOWNLOAD_DIR, items: [] };

async function item(name, fn) {
  console.log(`\n=== ${name} ===`);
  const entry = { name, startedAt: new Date().toISOString() };
  try {
    entry.result = await fn();
    entry.ok = true;
  } catch (err) {
    entry.ok = false;
    entry.error = String(err && err.message || err);
    console.error('  ОШИБКА:', entry.error);
    process.exitCode = 1;
  }
  entry.finishedAt = new Date().toISOString();
  report.items.push(entry);
}

async function wiktionaryDump() {
  const w = MANIFEST.wiktionary;
  const pa = w.pagesArticles;
  // 1. Официальный статус дампа: job завершён и хэш совпадает с зафиксированным.
  const status = await fetchJson(w.dumpStatusUrl);
  const job = status.jobs[w.dumpStatusJob];
  if (!job || job.status !== 'done') throw new Error(`dumpstatus: job ${w.dumpStatusJob} не done (${job && job.status})`);
  const official = job.files[pa.file];
  if (!official) throw new Error(`dumpstatus: файл ${pa.file} отсутствует в job`);
  if (official.sha1 !== pa.sha1) throw new Error(`upstream SHA-1 изменился: ${official.sha1} != зафиксированный ${pa.sha1}. Источник обновился — требуется решение координатора о новой версии словаря.`);
  if (official.size !== pa.bytes) throw new Error(`upstream размер изменился: ${official.size} != ${pa.bytes}`);
  writeFileSync(join(DOWNLOAD_DIR, 'dumpstatus-20261201.json'), JSON.stringify(status, null, 2));
  console.log('  dumpstatus: job done, официальный SHA-1 совпадает с манифестом');
  // 2. Скачивание и проверка.
  const dest = join(DOWNLOAD_DIR, pa.file);
  const dl = await downloadFile(pa.url, dest, pa.bytes);
  const h = await verifyIntegrity(dest, pa, 'pages-articles.xml.bz2');
  return { file: pa.file, url: pa.url, ...dl, ...h, officialSha1Match: true };
}

async function wiktionaryTitles() {
  const t = MANIFEST.wiktionary.allTitlesNs0;
  const dest = join(DOWNLOAD_DIR, t.file);
  const dl = await downloadFile(t.url, dest, t.bytes);
  const h = await verifyIntegrity(dest, t, 'all-titles-in-ns0.gz');
  return { file: t.file, url: t.url, ...dl, ...h };
}

async function hunspell() {
  const hs = MANIFEST.hunspell;
  const results = [];
  for (const [name, f] of Object.entries(hs.files)) {
    const dest = join(DOWNLOAD_DIR, name);
    const dl = await downloadFile(f.url, dest, f.bytes);
    const h = await verifyIntegrity(dest, f, name);
    results.push({ file: name, url: f.url, commit: hs.commit, ...dl, ...h });
  }
  return { commit: hs.commit, files: results };
}

async function verifyOnly() {
  const results = [];
  const checks = [
    [join(DOWNLOAD_DIR, MANIFEST.wiktionary.pagesArticles.file), MANIFEST.wiktionary.pagesArticles, 'pages-articles'],
    [join(DOWNLOAD_DIR, MANIFEST.wiktionary.allTitlesNs0.file), MANIFEST.wiktionary.allTitlesNs0, 'all-titles'],
    ...Object.entries(MANIFEST.hunspell.files).map(([n, f]) => [join(DOWNLOAD_DIR, n), f, n]),
  ];
  for (const [path, spec, label] of checks) {
    if (!existsSync(path)) { results.push({ label, present: false }); console.log(`  нет файла: ${label}`); continue; }
    const h = await verifyIntegrity(path, spec, label);
    results.push({ label, present: true, ...h });
  }
  return results;
}

async function checkOnly() {
  const w = MANIFEST.wiktionary;
  const status = await fetchJson(w.dumpStatusUrl);
  const job = status.jobs[w.dumpStatusJob];
  const official = job && job.files[w.pagesArticles.file];
  const statusOk = job && job.status === 'done' && official && official.sha1 === w.pagesArticles.sha1 && official.size === w.pagesArticles.bytes;
  console.log(`  dumpstatus: job=${job && job.status}, официальный sha1 совпадает с манифестом: ${Boolean(official && official.sha1 === w.pagesArticles.sha1)}`);
  if (!statusOk) throw new Error('dumpstatus не совпадает с манифестом — источник изменился или недоступен');
  const urls = [
    w.pagesArticles.url,
    w.allTitlesNs0.url,
    ...Object.values(MANIFEST.hunspell.files).map((f) => f.url),
  ];
  const heads = [];
  for (const url of urls) {
    const res = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA, 'Accept-Encoding': 'identity' }, signal: AbortSignal.timeout(60000) });
    heads.push({ url, status: res.status, contentLength: res.headers.get('content-length') });
    console.log(`  HEAD ${res.status} ${res.headers.get('content-length') || '?'} байт — ${url}`);
    if (!res.ok) throw new Error(`HEAD ${res.status} для ${url}`);
  }
  return { dumpStatusOk: statusOk, heads };
}

const cmd = process.argv[2] || 'all';
if (cmd === 'wiktionary' || cmd === 'all') await item('wiktionary-dump', wiktionaryDump);
if (cmd === 'titles' || cmd === 'all') await item('wiktionary-titles', wiktionaryTitles);
if (cmd === 'hunspell' || cmd === 'all') await item('hunspell-ru_RU', hunspell);
if (cmd === 'verify') await item('verify', verifyOnly);
if (cmd === 'check') await item('check', checkOnly);
if (!['wiktionary', 'titles', 'hunspell', 'all', 'verify', 'check'].includes(cmd)) {
  console.error('Неизвестная команда. Используйте: wiktionary | hunspell | titles | all | verify | check');
  process.exitCode = 2;
}

report.finishedAt = new Date().toISOString();
writeFileSync(join(DOWNLOAD_DIR, 'fetch-report.json'), JSON.stringify(report, null, 2));
console.log(`\nОтчёт: ${join(DOWNLOAD_DIR, 'fetch-report.json')}`);