# tools/dictionary/sources — материалы агента 11-dictionary-sources

Исследование и фиксация источников русского словаря для Word Garden.
Основной документ: **`docs/dictionary-sources.md`** (рекомендация, контракт нормализации/фильтрации,
план получения, требования к пайплайну для агента 12).

## Файлы

| Файл | Назначение |
| --- | --- |
| `sources-manifest.json` | Зафиксированные URL, размеры, хэши, лицензии, commit/dump-даты |
| `fetch.mjs` | Воспроизводимая загрузка с проверкой целостности (Node ≥ 20, без зависимостей) |
| `download/` | Каталог загрузки (содержимое не коммитится, см. `download/.gitignore`) |
| `README_ru_RU.txt` | Лицензия hunspell ru_RU (BSD-подобная), полная копия с pinned commit |
| `ru_RU.aff` | Аффиксные правила hunspell ru_RU, полная копия с pinned commit (71 КБ) |
| `ru_RU.dic.sample.txt` | Пробник ru_RU.dic: первые 120 строк (полный файл 3,4 МБ — через fetch.mjs) |
| `probe-*.mjs` | Скрипты реальных HTTP-проверок (воспроизводимы: `node tools/dictionary/sources/<script>`) |
| `probe-report*.json` | Журналы HTTP-проверок: статусы, размеры, даты, SHA-256 скачанного |
| `probe-*.json` / `probe-*.html` / `probe-*.txt` | Сохранённые ответы-доказательства (листинги дампов, dumpstatus с официальными SHA-1, wikitext образцов, статистика) |

## Быстрый старт

```powershell
# лёгкая проверка доступности (HEAD + официальный dumpstatus), без скачивания:
node tools/dictionary/sources/fetch.mjs check

# малые файлы запасного источника (~3,5 МБ) с проверкой SHA-256:
node tools/dictionary/sources/fetch.mjs hunspell

# основной источник: дамп Викисловаря 20261201 (~340 МБ) с проверкой официального SHA-1:
node tools/dictionary/sources/fetch.mjs wiktionary

# проверить хэши уже скачанного:
node tools/dictionary/sources/fetch.mjs verify
```

## Важно

- Большие файлы (дамп 340 МБ, полный .dic 3,4 МБ, titles 9,3 МБ) **не коммитятся**;
  в репозитории только пробники, манифест и лицензия. Загрузка воспроизводима по манифесту.
- Пайплайн нормализации/упаковки — область агента 12 (`tools/dictionary/**` кроме `sources/**`);
  здесь только источники и их получение.
- Лицензионные обязательства (атрибуция, share-alike) — `docs/licenses.md` §2–4, §9 и
  `docs/dictionary-sources.md` §10.