// Пробник №5: ножницы/мороженое/столом, индексные страницы, npm-пакет для bz2.
// Запуск: node tools/dictionary/sources/probe-extra.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const UA = 'WordGardenDictionaryResearch/1.0 (offline word game; dictionary source audit; Node fetch)';
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function probe(name, url, { saveBody = null, bodyLimit = 400000 } = {}) {
  const entry = { name, url, checkedAt: new Date().toISOString() };
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Encoding': 'identity' }, signal: AbortSignal.timeout(60000) });
    entry.status = res.status;
    const text = await res.text();
    entry.bodyBytes = Buffer.byteLength(text, 'utf8');
    if (saveBody) {
      writeFileSync(join(HERE, saveBody), text.length > bodyLimit ? text.slice(0, bodyLimit) : text, 'utf8');
      entry.savedBody = saveBody; entry.bodyClipped = text.length > bodyLimit;
    }
  } catch (err) { entry.error = String(err && err.message || err); }
  results.push(entry);
  console.log(JSON.stringify(entry));
  return entry;
}

const api = 'https://ru.wiktionary.org/w/api.php';
const q = (params) => `${api}?${new URLSearchParams({ format: 'json', ...params })}`;

await probe('wikitext-nozhnitsy', q({ action: 'parse', page: 'ножницы', prop: 'wikitext' }), { saveBody: 'probe-wikitext-nozhnitsy.json', bodyLimit: 12000 });
await sleep(1500);
await probe('wikitext-morozhenoe', q({ action: 'parse', page: 'мороженое', prop: 'wikitext' }), { saveBody: 'probe-wikitext-morozhenoe.json', bodyLimit: 12000 });
await sleep(1500);
await probe('wikitext-stolom', q({ action: 'parse', page: 'столом', prop: 'wikitext' }), { saveBody: 'probe-wikitext-stolom.json', bodyLimit: 5000 });
await sleep(1500);
await probe('index-ru-A', q({ action: 'parse', page: 'Индекс:Русский язык/А', prop: 'wikitext' }), { saveBody: 'probe-index-ru-A.json', bodyLimit: 8000 });
await sleep(1500);
await probe('npm-unbzip2-stream', 'https://registry.npmjs.org/unbzip2-stream/latest', { saveBody: 'probe-npm-unbzip2-stream.json', bodyLimit: 8000 });

writeFileSync(join(HERE, 'probe-report-5.json'), JSON.stringify(results, null, 2), 'utf8');
console.log('DONE');