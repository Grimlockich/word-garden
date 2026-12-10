# Word Garden — контракты (черновик v0.1)

**Статус:** черновик на согласование координатору (`garden-lead`). Владелец: `garden-003-contracts` (назначен заданием).

**Решение интеграции:** проект принят координатором для первой версии после согласования пользователем TypeScript + Capacitor Android. D1–D10 и предложенные значения §4 приняты; фактические экспортируемые типы — `src/contracts.ts`, правила — `src/rules.ts`. Стек больше не блокер. Этот документ сохраняет исходные пометки [П] как историю решений.
**Область:** только типы и сигнатуры чистого ядра, генератора и сохранений. Без реализаций, без зависимостей, без DOM/фреймворков — стек ещё не согласован, контракты от него не зависят.
**Маркировка:** **[Ф]** — фиксировано AGENTS.md, не настраивается; **[П]** — предложение, утверждает координатор; **[Р]** — решение контракта (явно, может быть пересмотрено координатором до интеграции).

---

## 1. Версии

| Константа | Значение | Где хранится | Назначение |
| --- | --- | --- | --- |
| `LEVEL_FORMAT_VERSION` | `1` | `Level.formatVersion` | формат уровня |
| `GENERATOR_ALGORITHM_VERSION` | `1` | `GeneratorState.algorithmVersion`, `Level.provenance.generatorVersion` | версия алгоритма генерации |
| `SAVE_FORMAT_VERSION` | `1` | `SaveEnvelope.saveVersion` | формат сохранения |
| `RULES_VERSION` | `1` | `Rules.rulesVersion`, `SaveEnvelope.rulesVersion` | версия правил/баланса |
| `dictionaryVersion` | строка | `GeneratorState`, `Level.provenance` | версия словаря; присваивается при принятии словаря с лицензией |

Политика совместимости:
- Неизвестные `saveVersion` или `Level.formatVersion` → отказ загрузки (`unsupported-version`), новая игра + честное уведомление. Молчаливая переинтерпретация запрещена.
- Несовпадение `algorithmVersion` генератора → миграция **M1** (§8): текущий уровень и прогресс сохраняются.
- Изменение [П]-значений правил повышает `RULES_VERSION`; сохранённые балансы не пересчитываются задним числом. Несовпадение `rulesVersion` при загрузке — не причина отказа: применяются текущие `Rules`, балансы сохраняются.

## 2. Базовые типы

```ts
type LetterIndex = number;   // целое ≥ 0; устойчивый ID плитки в пределах уровня;
                             // ВСЕГДА равен позиции в Level.tiles и не меняется при shuffle
type Coord = { x: number; y: number }; // целые ≥ 0; x — столбец, y — строка
type CellKey = string;       // канонический ключ клетки `${x},${y}` (без пробелов)
type WordId = string;        // === нормализованный текст слова; уникален в уровне
type FoundBy = 'entered' | 'revealed'; // entered — введено игроком; revealed — открыто автоматически
type DecimalString = string; // строго /^(0|[1-9][0-9]*)$/ — десятичное целое ≥ 0 без ведущих нулей

declare function cellKey(c: Coord): CellKey;
```

Правила индексов **[Ф]**:
- Ответ — массив `LetterIndex`, а не позиций в круге букв. UI отображает позицию → индекс.
- Один индекс дважды в одном ответе запрещён; разные индексы с одинаковой буквой допустимы.
- Shuffle меняет только `trayOrder`; состав букв и сами индексы неизменны.

## 3. Level

```ts
interface LetterTile { index: LetterIndex; letter: string } // letter — 1 нормализованная буква (§5)

interface GridSize { width: number; height: number }

type Direction = 'across' | 'down';

interface TargetWord {
  wordId: WordId;      // === text
  text: string;        // нормализованное слово
  direction: Direction;
  cells: Coord[];      // клетки в порядке букв; cells.length === text.length
}

interface LevelProvenance {
  source: 'starter' | 'generated' | 'fallback';
  generatorVersion: number;
  dictionaryVersion: string;
  seed: string;
}

interface Level {
  formatVersion: 1;    // LEVEL_FORMAT_VERSION
  levelId: string;     // устойчивый ID, схема в §8
  grid: GridSize;
  tiles: LetterTile[];
  words: TargetWord[];
  provenance: LevelProvenance;
}
```

Отдельная persisted-сетка не хранится: буква клетки выводится из `words` (единственный источник правды, без рассинхронизации сетки и слов).

Инварианты уровня (проверяет `validateLevel`, §8):
- **L1** `tiles[i].index === i`; длина 1..`tilesMax`; буквы нормализованы.
- **L2** `words` не пусты, ≤ `wordsMax`; `wordId` уникальны; `text.length >= wordMinLen`.
- **L3** Все клетки в границах `grid`; размеры 1..`gridMax`.
- **L4** `cells` непрерывны с шагом 1 вдоль `direction` (`across`: растёт x; `down`: растёт y).
- **L5** Пересечения согласованы: любая клетка, покрытая несколькими словами, имеет одну и ту же букву; буква клетки совпадает с соответствующей буквой каждого покрывающего слова.
- **L6** Каждое слово составимо из плиток: мультимножество букв слова ⊆ мультимножеству `tiles` (лишние буквы-«обманки» допустимы).
- **L7** `provenance` заполнен; `formatVersion` поддержан.

## 4. Rules — единственный источник чисел

```ts
interface Rules {
  rulesVersion: 1;                          // RULES_VERSION
  fixedGrants: { coins: 50n; hints: 1n };   // [Ф] точные независимые начисления, не настраиваются
  rewards: { perWord: bigint; completion: bigint };        // [П]
  initialResources: { coins: bigint; hints: bigint };      // [П]
  limits: {                                                // [П]
    gridMax: number; tilesMax: number; wordMinLen: number; wordsMax: number;
    starterLevels: number; generatorMaxAttempts: number; historyLimit: number;
  };
  normalization: 'nfc-lower-yo-to-e';       // [П] §5
}

declare const DEFAULT_RULES_PROPOSAL: Rules; // значения — таблица ниже
```

Предлагаемые значения **[П]** (утверждает координатор; в UI не дублируются):

| Поле | Предложение |
| --- | --- |
| `rewards.perWord` | `5n` — только за введённое игроком слово (§7, D1) |
| `rewards.completion` | `25n` — ровно один раз за завершение уровня |
| `initialResources` | `coins: 0n`, `hints: 3n` |
| `limits` | `gridMax: 16`, `tilesMax: 10`, `wordMinLen: 2`, `wordsMax: 16`, `starterLevels: 3`, `generatorMaxAttempts: 200`, `historyLimit: 64` |

UI берёт суммы, лимиты и подписи из `Rules`; хардкод чисел в компонентах запрещён. Кнопки «+50 монет» и «+1 подсказка» — две независимые операции **[Ф]**: без сети, подтверждений, таймеров и дневных лимитов; каждая меняет только свой ресурс.

## 5. Нормализация русского и политика ё — предложение [П]

```ts
declare function normalizeWord(raw: string, minLen: number): string | null;
// minLen = rules.limits.wordMinLen; null — недопустимое слово
```

Предлагаемый алгоритм (единственная функция на всех границах: ввод, словарь, генератор):
1. Unicode NFC → нижний регистр.
2. `ё` → `е` (политика «ё = е» **[П]**; отображение тоже нормализованное, т.е. `е`).
3. Допустимый алфавит после свёртки: `а б в г д е ж з и й к л м н о п р с т у ф х ц ч ш щ ъ ы ь э ю я` (32 буквы). Пробелы, дефисы, латиница и прочие символы → `null`.
4. Длина ≥ `wordMinLen`, иначе `null`.

Словарь принимается только нормализованным этой же функцией. Альтернатива «сохранять ё» отклонена по умолчанию; смена политики — решение координатора с повышением `RULES_VERSION` и пере-normalization словаря.

## 6. GameState

```ts
interface Resources { coins: bigint; hints: bigint } // оба ≥ 0n, без верхнего предела

interface GameState {
  levelNumber: bigint;        // ≥ 1n; фиксированного последнего уровня нет
  status: 'playing' | 'completed';
  level: Level;               // текущий уровень сохраняется ПОЛНОСТЬЮ
  trayOrder: LetterIndex[];   // текущий порядок круга букв (перестановка индексов)
  foundWords: Record<WordId, FoundBy>; // только найденные слова — реестр наград
  revealedCells: CellKey[];   // отсортирован, уникален
  resources: Resources;
  generator: GeneratorState;  // §8, сохраняется полностью
}
```

Инварианты состояния:
- **I1** `trayOrder` — перестановка индексов `level.tiles` (тот же набор, другой порядок).
- **I2** `revealedCells` — клетки, покрытые хотя бы одним словом уровня, отсортированы, без дублей.
- **I3** Ключи `foundWords` = ровно слова, все клетки которых открыты. `'entered'` — только для слова, введённого игроком; `'revealed'` — автооткрытие (подсказка или побочный эффект пересечений, §7 D1).
- **I4** `status === 'completed'` ⇔ найдены все слова уровня.
- **I5** `resources.coins >= 0n`, `resources.hints >= 0n`.
- **I6** `levelNumber >= 1n`; `level` валиден по L1–L7.
- **I7** `generator.history.length <= historyLimit`.
- **I8** Награды выплачиваются ровно один раз атомарно в переходе (§7). Отдельных булевых флагов наград нет: реестр — `foundWords` + `status`; повторная обработка завершения не имеет отдельного действия и не может выплатить бонус повторно.

Временное состояние ввода (жест, выделение, отмена, потеря фокуса) — локальное для UI, в `GameState` не входит и не сохраняется. Ядро видит только завершённый `submitAnswer`.

## 7. Действия, чистые переходы, результаты

```ts
type Action =
  | { type: 'grantCoins' }                    // [Ф] ровно +50n монет
  | { type: 'grantHint' }                     // [Ф] ровно +1n подсказок
  | { type: 'submitAnswer'; indices: LetterIndex[] }
  | { type: 'useHint' }
  | { type: 'shuffleTray'; order: LetterIndex[] }
  | { type: 'advanceLevel' };

type ActionResult =
  | { kind: 'coinsGranted'; amount: 50n; coins: bigint; hints: bigint }
  | { kind: 'hintGranted'; amount: 1n; coins: bigint; hints: bigint }
  | { kind: 'answerAccepted'; wordId: WordId; revealed: CellKey[];
      alsoOpenedWords: WordId[];              // автооткрытые пересечениями слова (без награды)
      wordReward: bigint; completedNow: boolean; completionBonus: bigint; coins: bigint }
  | { kind: 'answerAlreadyFound'; wordId: WordId }
  | { kind: 'answerNotTarget'; text: string }
  | { kind: 'answerInvalid'; reason: 'empty' | 'duplicate-index' | 'index-out-of-range' }
  | { kind: 'hintApplied'; cell: CellKey; hintsLeft: bigint; openedWords: WordId[];
      completedNow: boolean; completionBonus: bigint; coins: bigint }
  | { kind: 'hintNoStock' }                   // запас 0 — списания нет
  | { kind: 'hintNoTarget' }                  // скрытых клеток нет — списания нет
  | { kind: 'trayShuffled'; order: LetterIndex[] }
  | { kind: 'shuffleInvalid' }
  | { kind: 'advanced'; levelNumber: bigint; levelId: string; source: LevelProvenance['source'] }
  | { kind: 'advanceNotCompleted' }
  | { kind: 'unknownAction' };

declare function reduce(
  state: GameState, action: Action, rules: Rules,
  dict: Dictionary, starters: readonly Level[], fallbacks: readonly Level[],
): { state: GameState; result: ActionResult };

declare function createNewGame(
  rules: Rules, seed: string, starters: readonly Level[],
): GameState; // levelNumber=1n, starters[0], trayOrder=тождественный, ресурсы=initialResources
```

Контракт переходов:
- `reduce` чистый и тотальный: без `Math.random`, `Date.now`, storage и исключений на валидном состоянии; неизвестное/невалидное действие → результат-отказ, состояние не меняется (та же ссылка).
- Успех начисления ⇒ баланс реально изменён ровно на заявленную величину; результат содержит оба баланса, чтобы независимость +50/+1 проверялась напрямую. BigInt не переполняется; геймплейных потолков нет.
- В `answerAccepted`/`hintApplied`: `completionBonus > 0n` ⇔ `completedNow === true` (иначе `0n`); `wordReward > 0n` только в `answerAccepted` и равен `rules.rewards.perWord`.
- `ActionResult` — доменные события для UI и тестов; содержат `bigint` и не персистятся как есть (при логировании — через `DecimalString`).

Семантика действий:

| Действие | Поведение |
| --- | --- |
| `grantCoins` | `coins += 50n`; `hints` не меняется; всегда успешно, многократно, без ограничений **[Ф]**. |
| `grantHint` | `hints += 1n`; `coins` не меняется; всегда успешно **[Ф]**. Начисление подсказок ≠ применение. |
| `submitAnswer` | Проверки по порядку: пустой → дубль индекса → индекс вне диапазона → слово из плиток по индексам → не целевое (`answerNotTarget`) → уже найдено (`answerAlreadyFound`, ноль изменений). Принятие: открыть все клетки слова, `foundWords[wordId]='entered'`, `coins += perWord`; автооткрытие слов, ставших полностью открытыми через пересечения → `'revealed'`, без `perWord` (список в `alsoOpenedWords`); если найдены все слова — `status='completed'` и `coins += completion` ровно один раз в этом же переходе. |
| `useHint` | `hints === 0n` → `hintNoStock`, списания нет. Скрытых клеток нет (в т.ч. завершённый уровень) → `hintNoTarget`, списания нет. Иначе атомарно одним переходом: открыть ровно одну клетку (детерминированный выбор, D4), `hints -= 1n`, автооткрытые слова → `'revealed'` (без монет), при завершении всех слов — `status='completed'` + бонус один раз. Частичных состояний (списано, но не открыто) не существует. |
| `shuffleTray` | `order` обязан быть перестановкой индексов плиток (тот же набор). Меняется только `trayOrder`; состав букв, индексы, сетка, прогресс — нет. Иначе `shuffleInvalid`, ноль изменений. |
| `advanceLevel` | Только при `status='completed'`, иначе `advanceNotCompleted`. `levelNumber += 1n`; следующий уровень: `n <= starterLevels` → `starters[n-1]`, иначе `generateNext` (§8). Сброс `foundWords`, `revealedCells`, `status`, `trayOrder` (тождественный); ресурсы переносятся; генератор обновляется. Каждый вызов — ровно один переход вперёд; это не наградная операция, двойное нажатие = два уровня (UI сериализует dispatch). |

**D1 [Р] — подсказка/пересечение завершают слово или уровень (явное решение):**
- Слово, все клетки которого открыты (подсказкой или побочно ответом за другое слово), автоматически считается найденным со значением `'revealed'` и участвует в завершении уровня.
- `perWord` выплачивается **только** за слово, введённое игроком (`'entered'`), ровно один раз. За `'revealed'` монеты не начисляются: иначе бесплатная кнопка «+1 подсказка» превращается в обходной источник монет, а реестр наград усложняется.
- Если подсказка открывает последнюю скрытую клетку последнего слова: уровень немедленно становится `'completed'`, бонус завершения выплачивается в том же атомарном переходе ровно один раз. Последующие `submitAnswer`/`useHint`/повторная обработка завершения наград не дают (`answerAlreadyFound` / `hintNoTarget`).
- Ответ за слово, уже открытое подсказкой (`'revealed'`), → `answerAlreadyFound`, награды нет.

**D4 [Р] — выбор цели подсказки:** детерминированно: первое ненайденное слово в порядке `level.words`, первая скрытая клетка в порядке его `cells`. Без RNG — воспроизводимо в тестах и повторах. Пересечения учитываются автоматически: одна открытая клетка засчитывается всем покрывающим словам.

Идемпотентность наград **[Ф]**: реестр `foundWords` + `status` (I8); повтор слова, повторное завершение и повторные переходы не дублируют выплаты.

## 8. Генератор

```ts
interface GeneratorState {
  algorithmVersion: number;  // = GENERATOR_ALGORITHM_VERSION для нового состояния;
                             // несовпадение при загрузке → миграция M1, не отказ
  seed: string;              // десятичное uint64 (DecimalString, ≤ 2^64−1); задаётся при новой игре
  rngCursor: bigint;         // монотонный счётчик PRNG; сохраняется (DecimalString)
  dictionaryVersion: string;
  history: string[];         // contentHash последних уровней, новые в конце, ≤ historyLimit
}

interface Dictionary {       // только runtime-актив, НЕ персистится
  version: string; source: string; license: string; // происхождение и лицензия обязательны
  words: ReadonlySet<string>; // нормализованные слова (§5)
}

declare function generateNext(
  gen: GeneratorState, levelNumber: bigint, dict: Dictionary, rules: Rules,
  fallbacks: readonly Level[],
): { level: Level; generator: GeneratorState };

declare function validateLevel(level: Level, rules: Rules): LevelIssue[]; // [] = валиден

type LevelIssue =
  | 'format' | 'bounds' | 'contiguity' | 'direction' | 'intersection-conflict'
  | 'letter-mismatch' | 'tiles-insufficient' | 'duplicate-word' | 'word-length'
  | 'limits' | 'provenance';
```

- **Детеризм:** чистый PRNG от `(seed, rngCursor)`; никаких `Math.random`/времени. Одинаковые входы ⇒ одинаковый уровень и новое состояние генератора.
- **Бюджет:** ≤ `generatorMaxAttempts` кандидатов; каждый проходит `validateLevel` и фильтр повторов по `history`. Бесконечного поиска нет.
- **Fallback:** при исчерпании бюджета — проверенный авторский уровень из `fallbacks: readonly Level[]` (валиден по L1–L7), выбор детерминирован по `levelNumber`/`seed`; `provenance.source='fallback'`. Fallback может обойти фильтр `history` (валидный повтор лучше зависания). `generateNext` тотальна: всегда возвращает валидный уровень.
- **Ленивость и память:** один уровень за `advanceLevel`; `history` ограничена `historyLimit` (кольцо), все пройденные сетки не накапливаются ни в памяти, ни в storage.
- **Владение `history`:** `generateNext` только читает `history` (фильтр повторов) и продвигает `rngCursor`; добавление `contentHash` нового уровня и обрезку до `historyLimit` выполняет слой переходов: `advanceLevel` — для любого источника (starter/generated/fallback), `createNewGame` — для первого стартового уровня. Двойного добавления нет.
- **Устойчивость к словарю:** текущий уровень хранится в сохранении полностью; обновление словаря не ломает продолжение.
- **Схема ID [П]:** `contentHash` = FNV-1a 32 бит (hex, 8 символов) от `canonicalJson({grid, tiles, words})`, где `canonicalJson` — JSON без пробелов с рекурсивно сортированными ключами. `levelId = "lv" + levelNumber + "-" + contentHash`. `history` хранит `contentHash` (ловит повторы между разными номерами уровней).
- **Стартовые уровни:** `starters` — авторские валидированные уровни (`source:'starter'`); `createNewGame` кладёт `contentHash` первого уровня в `history`.

**M1 [П] — миграция версии генератора:** применяется слоем персистентности после успешного `parseSave` (сам `parseSave` версию генератора не отклоняет). Если `algorithmVersion` в сохранении ≠ текущей: уровень, ресурсы, прогресс и `levelNumber` сохраняются; генератор переинициализируется текущей версией с тем же `seed`, `rngCursor=0n`, `history=[]`, актуальным `dictionaryVersion`. Сохранение не отклоняется.

## 9. Сохранения, валидация, ошибки storage

BigInt в JSON не существует — все bigint-поля персистятся как `DecimalString` (десятичная строка). Парсинг: сначала regex `/^(0|[1-9][0-9]*)$/`, затем `BigInt(s)`; `Number()` к персистентным числам не применяется. Запрещены `+`, ведущие нули, пробелы, экспонента, `-0`, `NaN`, `Infinity`. Инвариант кругового прохода: `parse(serialize(x)) === x`.

```ts
interface PersistedResources { coins: DecimalString; hints: DecimalString }

interface PersistedGeneratorState {
  algorithmVersion: number; seed: string; rngCursor: DecimalString;
  dictionaryVersion: string; history: string[];
}

interface PersistedState {
  levelNumber: DecimalString;
  status: 'playing' | 'completed';
  level: Level;                       // полный текущий уровень (JSON-safe)
  trayOrder: LetterIndex[];
  foundWords: Record<WordId, FoundBy>;
  revealedCells: CellKey[];
  resources: PersistedResources;
  generator: PersistedGeneratorState; // полное состояние генератора
}

interface SaveEnvelope {
  saveVersion: 1;                     // SAVE_FORMAT_VERSION
  rulesVersion: number;
  savedAt: string;                    // ISO 8601, информационно; на логику не влияет
  state: PersistedState;
}

declare function serializeSave(state: GameState, rules: Rules, savedAt: string): string;

type SaveLoadResult =
  | { ok: true; state: GameState }
  | { ok: false; reason: 'invalid-json' | 'unsupported-version' | 'schema' | 'invariants';
      detail: string };

declare function parseSave(raw: string): SaveLoadResult; // тотальна, не бросает исключений

interface StorageAdapter {            // реализуется после согласования стека (localStorage и т.п.)
  read(): StorageReadResult;
  write(raw: string): StorageWriteResult;
}
type StorageReadResult =
  | { kind: 'ok'; raw: string } | { kind: 'empty' } | { kind: 'error'; error: StorageError };
type StorageWriteResult = { kind: 'ok' } | { kind: 'error'; error: StorageError };
type StorageError = { code: 'unavailable' | 'quota' | 'io'; message: string };

type PersistenceNotice =              // события для честных уведомлений UI
  | { kind: 'save-failed'; error: StorageError }
  | { kind: 'load-recreated'; reason: string };
```

Правила персистентности:
- **Сериализационные ловушки исключены:** в персистимых типах нет `bigint` (только `DecimalString`), `Map`/`Set` (`Dictionary.words` — runtime-only), `undefined`, `Date`, функций, `NaN`/`Infinity`; только строки, числа-целые, boolean, массивы и словари. Координаты/индексы — малые целые `number`, проверяются `Number.isInteger` и границами.
- **Запись:** один ключ, один JSON-документ, после успешного перехода (частоту/debounce задаёт слой персистентности, не ядро). Успех заявляется только после `write → ok`; при ошибке — `save-failed`, игра продолжается в памяти, игрок честно предупреждён. Частичных записей нет.
- **Загрузка:** `read` → `empty` ⇒ новая игра; `error` ⇒ новая игра + уведомление (недоступный storage не ломает запуск); `parseSave` → отказ ⇒ новая игра + `load-recreated` с причиной; `ok` ⇒ применить M1 при несовпадении версии генератора (§8) ⇒ игра. Ни одна ветка не приводит к белому экрану и не бросает исключение наружу.
- **Runtime-валидация при загрузке:** структура envelope → версии → схема `PersistedState` (типы, regex десятичных строк, целочисленность координат/индексов) → `validateLevel(level)` → инварианты I1–I7 (включая соответствие `foundWords`/`revealedCells`/`status`, перестановку `trayOrder`, лимит `history`). Любое нарушение → `invariants`, новая игра + уведомление. Восстановление «частично валидных» данных не делается.
- Восстановленные балансы не «чинятся» молча: либо сохранение валидно целиком, либо создаётся новая игра с уведомлением.

## 10. Сводка решений и предложений

| № | Пункт | Статус |
| --- | --- | --- |
| D1 | Подсказка/пересечение автооткрывают слова (`'revealed'`, без `perWord`); бонус завершения — один раз, атомарно, независимо от способа открытия | [Р] решение контракта |
| D2 | Ответ за уже открытое слово → `answerAlreadyFound`, награды нет | [Р] |
| D3 | Отдельного действия «забрать бонус завершения» нет; флаги наград не вводятся (реестр = `foundWords` + `status`) | [Р] |
| D4 | Цель подсказки — детерминированная (первое ненайденное слово, первая скрытая клетка) | [Р] |
| D5 | Shuffle = перестановка в действии, валидируется как перестановка индексов; состав неизменен | [Р] |
| D6 | BigInt для ресурсов и счётчика уровней; десятичная сериализация со строгим regex | [Р] (требование AGENTS) |
| D7 | Нормализация NFC + lowercase + ё→е, единая функция на всех границах | [П] |
| D8 | Числа наград/лимитов/стартовых ресурсов (§4) | [П] |
| D9 | Схема `levelId`/`contentHash` (FNV-1a + canonicalJson), `historyLimit=64` | [П] |
| D10 | Миграция генератора M1 (сохранить прогресс, переинициализировать генератор) | [П] |
| D11 | Временное состояние ввода — UI-local; ядро видит только завершённые действия | [Р] |

## 11. Привязка к обязательной приёмке AGENTS.md

| Приёмка | Обеспечивается |
| --- | --- |
| 1–2. Точные независимые +50/+1 | §4 `fixedGrants`, §7 `grantCoins`/`grantHint` (результат содержит оба баланса) |
| 3. Перезагрузка сохраняет всё | §6, §9 `PersistedState` (полный уровень + генератор) |
| 4. Офлайн в загруженном приложении | чистое ядро без сети; storage-адаптер локальный (§9) |
| 5. Списание подсказки только при успехе | §7 `useHint`: `hintNoStock`/`hintNoTarget` без списания; атомарность |
| 6. Идемпотентность наград/завершения | §6 I8, §7 D1–D3 |
| 7. Повторные буквы, отмена, фокус, клавиатура | §2 (индексы), §6 (UI-local ввод), §7 `answerInvalid` |
| 8. Повреждённое сохранение / недоступный storage | §9 тотальные `parseSave`/adapter, уведомления, новая игра |
| 9. Генератор: seed, бюджет, fallback, продолжение | §8 |
| 10. Нет последнего уровня, переполнения; память истории | §6 `levelNumber: bigint`, §8 `historyLimit` |
| 11–12. Узкий экран, клавиатура, аудит сети | зона UI/QA-ролей; контрактов не касается, чисел в UI нет (§4) |

## 12. Вопросы координатору (до интеграции потребителей)

1. Утвердить [П]: числа §4, политику ё (D7), схему ID (D9), миграцию M1 (D10), стартовые/ fallback-уровни и словарь с лицензией (отдельные задачи).
2. Подтвердить D1 (отсутствие `perWord` за автооткрытые слова) — ключевое экономическое решение.
3. Согласовать минимальный стек; до этого контракты остаются framework-agnostic, `StorageAdapter` не реализуется.
4. Назначить владельцев файлов реализации по этим контрактам; изменения контрактов после согласования — только через владельца контрактов и до интеграции потребителей.
