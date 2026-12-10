// Разовая уборка пробников: чистые полные копии вместо обрезанных, удаление заменённых файлов.
// Запуск: node tools/dictionary/sources/probe-cleanup.mjs
import { writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const UA = 'WordGardenDictionaryResearch/1.0 (offline word game; dictionary source audit; Node fetch)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = 'https://ru.wiktionary.org/w/api.php';
const q = (p) => `${api}?${new URLSearchParams({ format: 'json', ...p })}`;

// 1. Полные копии небольших страниц (без обрезки JSON)
for (const [page, file] of [['ножницы', 'probe-wikitext-nozhnitsy.json'], ['сутки', 'probe-wikitext-sutki.json'], ['брюки', 'probe-wikitext-bryuki.json'], ['Аарон', 'probe-wikitext-aaron.json']]) {
  const res = await fetch(q({ action: 'parse', page, prop: 'wikitext' }), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  const j = await res.json();
  writeFileSync(join(HERE, file), JSON.stringify(j), 'utf8');
  console.log('refetched', page, res.status, Buffer.byteLength(JSON.stringify(j)));
  await sleep(1500);
}

// 2. Москва: полная страница 115 КБ — сохраняем только декодированное начало (морфология + топоним)
{
  const res = await fetch(q({ action: 'parse', page: 'Москва', prop: 'wikitext' }), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  const j = await res.json();
  const wt = j.parse.wikitext['*'];
  writeFileSync(join(HERE, 'probe-wikitext-moskva-head.txt'), wt.slice(0, 1500), 'utf8');
  console.log('moskva head saved, full bytes:', Buffer.byteLength(wt));
  await sleep(1500);
}

// 3. Чистая выжимка commit GitHub вместо обрезанного JSON
{
  const res = await fetch('https://api.github.com/repos/LibreOffice/dictionaries/commits/master', { headers: { 'User-Agent': UA, 'Accept': 'application/vnd.github+json' }, signal: AbortSignal.timeout(60000) });
  const j = await res.json();
  const slim = { sha: j.sha, commitDate: j.commit.committer.date, message: j.commit.message, htmlUrl: j.html_url, checkedAt: new Date().toISOString() };
  writeFileSync(join(HERE, 'probe-gh-commit.json'), JSON.stringify(slim, null, 2), 'utf8');
  console.log('gh commit slim:', slim.sha, slim.commitDate);
}

// 4. Удаление заменённых/пустых файлов
for (const f of ['probe-wikitext-doma.json', 'probe-wikitext-sssr.json', 'probe-wikitext-moskva.json', 'probe-dumpstatus.json', 'probe-template-sush-ru-old-doc.json']) {
  const p = join(HERE, f);
  if (existsSync(p)) { unlinkSync(p); console.log('removed', f); }
}
console.log('CLEANUP DONE');