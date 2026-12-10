// Word Garden — агент 11-dictionary-sources.
// Пробник фактической доступности источников русского словаря.
// Запуск: node tools/dictionary/sources/probe-availability.mjs
// Результат печатается в stdout (JSON-строки) и сохраняется в probe-report.json рядом со скриптом.
// Только HEAD/GET небольших страниц; гигабайтные дампы НЕ скачиваются.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const UA = 'WordGardenDictionaryResearch/1.0 (offline word game; dictionary source audit; Node fetch)';
const results = [];

async function probe(name, url, { method = 'HEAD', saveBody = null, bodyLimit = 200000 } = {}) {
  const started = new Date().toISOString();
  const entry = { name, url, method, checkedAt: started };
  try {
    const res = await fetch(url, {
      method,
      headers: { 'User-Agent': UA, 'Accept-Encoding': 'identity' },
      redirect: 'follow',
      signal: AbortSignal.timeout(60000),
    });
    entry.status = res.status;
    entry.finalUrl = res.url;
    entry.contentType = res.headers.get('content-type');
    entry.contentLength = res.headers.get('content-length');
    entry.lastModified = res.headers.get('last-modified');
    entry.etag = res.headers.get('etag');
    if (method === 'GET') {
      const text = await res.text();
      entry.bodyBytes = Buffer.byteLength(text, 'utf8');
      if (saveBody) {
        const clipped = text.length > bodyLimit ? text.slice(0, bodyLimit) : text;
        writeFileSync(join(HERE, saveBody), clipped, 'utf8');
        entry.savedBody = saveBody;
        entry.bodyClipped = text.length > bodyLimit;
      }
    }
  } catch (err) {
    entry.error = String(err && err.message || err);
  }
  results.push(entry);
  console.log(JSON.stringify(entry));
  return entry;
}

// --- 1. Дампы русского Викисловаря ---
await probe('dumps-index', 'https://dumps.wikimedia.org/ruwiktionary/', { method: 'GET', saveBody: 'probe-dumps-index.html' });
await probe('dumps-latest-index', 'https://dumps.wikimedia.org/ruwiktionary/latest/', { method: 'GET', saveBody: 'probe-dumps-latest.html' });
await probe('pages-articles-latest-HEAD', 'https://dumps.wikimedia.org/ruwiktionary/latest/ruwiktionary-latest-pages-articles.xml.bz2');
await probe('dumpstatus-latest', 'https://dumps.wikimedia.org/ruwiktionary/latest/dumpstatus.json', { method: 'GET', saveBody: 'probe-dumpstatus.json' });
await probe('all-titles-ns0-HEAD', 'https://dumps.wikimedia.org/ruwiktionary/latest/ruwiktionary-latest-all-titles-in-ns0.gz');
await probe('abstract-HEAD', 'https://dumps.wikimedia.org/ruwiktionary/latest/ruwiktionary-latest-abstract.xml.gz');

// --- 2. Hunspell ru_RU (LibreOffice/dictionaries) ---
await probe('gh-commit-master', 'https://api.github.com/repos/LibreOffice/dictionaries/commits/master', { method: 'GET', saveBody: 'probe-gh-commit.json', bodyLimit: 20000 });
await probe('ru-dic-HEAD', 'https://raw.githubusercontent.com/LibreOffice/dictionaries/master/ru_RU/ru_RU.dic');
await probe('ru-aff-HEAD', 'https://raw.githubusercontent.com/LibreOffice/dictionaries/master/ru_RU/ru_RU.aff');
await probe('ru-readme', 'https://raw.githubusercontent.com/LibreOffice/dictionaries/master/ru_RU/README_ru_RU.txt', { method: 'GET', saveBody: 'probe-README_ru_RU.txt' });

// --- 3. API русского Викисловаря: категории и образцы wikitext ---
const api = 'https://ru.wiktionary.org/w/api.php';
await probe('api-cat-nouns', `${api}?action=query&titles=${encodeURIComponent('Категория:Русские существительные')}&prop=categoryinfo&format=json`, { method: 'GET', saveBody: 'probe-api-cat-nouns.json' });
await probe('api-cat-nouns-alt', `${api}?action=query&titles=${encodeURIComponent('Категория:Существительные/ru')}&prop=categoryinfo&format=json`, { method: 'GET', saveBody: 'probe-api-cat-nouns-alt.json' });
await probe('api-allcategories-prefix', `${api}?action=query&list=allcategories&acprefix=${encodeURIComponent('Русские')}&aclimit=50&format=json`, { method: 'GET', saveBody: 'probe-api-allcategories.json' });
await probe('api-wikitext-dom', `${api}?action=parse&page=${encodeURIComponent('дом')}&prop=wikitext&format=json`, { method: 'GET', saveBody: 'probe-api-dom.json', bodyLimit: 60000 });

writeFileSync(join(HERE, 'probe-report.json'), JSON.stringify(results, null, 2), 'utf8');
console.log('DONE: probe-report.json written');