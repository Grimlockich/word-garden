// Пробник №3: членство страниц в категории (с фильтром), разметка форм/имён собственных,
// документация шаблона сущ-ru. Запуск: node tools/dictionary/sources/probe-membership.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const UA = 'WordGardenDictionaryResearch/1.0 (offline word game; dictionary source audit; Node fetch)';
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function probe(name, url, { method = 'GET', saveBody = null, bodyLimit = 400000 } = {}) {
  const entry = { name, url, method, checkedAt: new Date().toISOString() };
  try {
    const res = await fetch(url, { method, headers: { 'User-Agent': UA, 'Accept-Encoding': 'identity' }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
    entry.status = res.status;
    entry.contentLength = res.headers.get('content-length');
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
const NOUNCAT = 'Категория:Русские существительные';

// Точное членство в категории (clcategories-фильтр снимает проблему лимита 50)
const titles = ['дом', 'Москва', 'Аахен', 'СССР', 'ножницы', 'дома', 'московский', 'ёлка', 'стол', 'Аарон'];
await probe('membership', q({ action: 'query', titles: titles.join('|'), prop: 'categories', clcategories: NOUNCAT, cllimit: '50' }), { saveBody: 'probe-membership.json' });
await sleep(1500);

// Размеры релевантных категорий
await probe('catinfo-forms', q({ action: 'query', titles: 'Категория:Формы существительных/ru|Категория:Pluralia tantum/ru|Категория:Аббревиатуры/ru|Категория:Субстантиваты/ru', prop: 'categoryinfo' }), { saveBody: 'probe-catinfo-forms.json' });
await sleep(1500);

// Есть ли категория собственных имён?
await probe('allcats-sobstvennye', q({ action: 'query', list: 'allcategories', acprefix: 'Русские собственные', aclimit: '20' }), { saveBody: 'probe-allcats-sobstvennye.json' });
await sleep(1500);

// Документация шаблона сущ-ru (параметры)
await probe('template-sush-ru-doc', q({ action: 'parse', page: 'Шаблон:сущ-ru/Документация', prop: 'wikitext' }), { saveBody: 'probe-template-sush-ru-doc.json', bodyLimit: 120000 });
await sleep(1500);

// Разметка формы слова «дома» и имени собственного «Аахен», повтор «ёлка»
await probe('wikitext-doma', q({ action: 'parse', page: 'дома', prop: 'wikitext' }), { saveBody: 'probe-wikitext-doma.json', bodyLimit: 20000 });
await sleep(1500);
await probe('wikitext-aachen', q({ action: 'parse', page: 'Аахен', prop: 'wikitext' }), { saveBody: 'probe-wikitext-aachen.json', bodyLimit: 20000 });
await sleep(1500);
await probe('wikitext-yolka-retry', q({ action: 'parse', page: 'ёлка', prop: 'wikitext' }), { saveBody: 'probe-wikitext-yolka.json', bodyLimit: 30000 });

writeFileSync(join(HERE, 'probe-report-3.json'), JSON.stringify(results, null, 2), 'utf8');
console.log('DONE: probe-report-3.json written');