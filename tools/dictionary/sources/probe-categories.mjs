// Пробник №2: структура категорий Викисловаря, разметка имён собственных/аббревиатур,
// датированный дамп 20261201. Запуск: node tools/dictionary/sources/probe-categories.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const UA = 'WordGardenDictionaryResearch/1.0 (offline word game; dictionary source audit; Node fetch)';
const results = [];

async function probe(name, url, { method = 'GET', saveBody = null, bodyLimit = 400000 } = {}) {
  const entry = { name, url, method, checkedAt: new Date().toISOString() };
  try {
    const res = await fetch(url, { method, headers: { 'User-Agent': UA, 'Accept-Encoding': 'identity' }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
    entry.status = res.status;
    entry.contentLength = res.headers.get('content-length');
    entry.lastModified = res.headers.get('last-modified');
    if (method === 'GET') {
      const text = await res.text();
      entry.bodyBytes = Buffer.byteLength(text, 'utf8');
      if (saveBody) {
        writeFileSync(join(HERE, saveBody), text.length > bodyLimit ? text.slice(0, bodyLimit) : text, 'utf8');
        entry.savedBody = saveBody;
        entry.bodyClipped = text.length > bodyLimit;
      }
    }
  } catch (err) { entry.error = String(err && err.message || err); }
  results.push(entry);
  console.log(JSON.stringify(entry));
  return entry;
}

const api = 'https://ru.wiktionary.org/w/api.php';
const q = (params) => `${api}?${new URLSearchParams({ format: 'json', ...params })}`;

// Подкатегории и члены категории «Русские существительные»
await probe('cat-subcats', q({ action: 'query', list: 'categorymembers', cmtitle: 'Категория:Русские существительные', cmtype: 'subcat', cmlimit: '50' }), { saveBody: 'probe-cat-subcats.json' });
await probe('cat-members-sample', q({ action: 'query', list: 'categorymembers', cmtitle: 'Категория:Русские существительные', cmtype: 'page', cmlimit: '30' }), { saveBody: 'probe-cat-members.json' });

// Категории страниц-примеров: нарицательное / имя собственное / аббревиатура / plurale tantum
await probe('page-cats-dom', q({ action: 'query', titles: 'дом', prop: 'categories', cllimit: '50' }), { saveBody: 'probe-cats-dom.json' });
await probe('page-cats-moskva', q({ action: 'query', titles: 'Москва', prop: 'categories', cllimit: '50' }), { saveBody: 'probe-cats-moskva.json' });
await probe('page-cats-sssr', q({ action: 'query', titles: 'СССР', prop: 'categories', cllimit: '50' }), { saveBody: 'probe-cats-sssr.json' });
await probe('page-cats-nozhnitsy', q({ action: 'query', titles: 'ножницы', prop: 'categories', cllimit: '50' }), { saveBody: 'probe-cats-nozhnitsy.json' });

// Wikitext имени собственного и аббревиатуры (начало страницы)
await probe('wikitext-moskva', q({ action: 'parse', page: 'Москва', prop: 'wikitext' }), { saveBody: 'probe-wikitext-moskva.json', bodyLimit: 30000 });
await probe('wikitext-sssr', q({ action: 'parse', page: 'СССР', prop: 'wikitext' }), { saveBody: 'probe-wikitext-sssr.json', bodyLimit: 30000 });
await probe('wikitext-yolka', q({ action: 'parse', page: 'ёлка', prop: 'wikitext' }), { saveBody: 'probe-wikitext-yolka.json', bodyLimit: 30000 });

// Датированный дамп 20261201: статус и размеры
await probe('dumpstatus-20261201', 'https://dumps.wikimedia.org/ruwiktionary/20261201/dumpstatus.json', { saveBody: 'probe-dumpstatus-20261201.json', bodyLimit: 100000 });
await probe('pages-articles-20261201-HEAD', 'https://dumps.wikimedia.org/ruwiktionary/20261201/ruwiktionary-20261201-pages-articles.xml.bz2', { method: 'HEAD' });
await probe('all-titles-20261201-HEAD', 'https://dumps.wikimedia.org/ruwiktionary/20261201/ruwiktionary-20261201-all-titles-in-ns0.gz', { method: 'HEAD' });
await probe('dumps-20261201-index', 'https://dumps.wikimedia.org/ruwiktionary/20261201/', { saveBody: 'probe-dumps-20261201.html' });

writeFileSync(join(HERE, 'probe-report-2.json'), JSON.stringify(results, null, 2), 'utf8');
console.log('DONE: probe-report-2.json written');