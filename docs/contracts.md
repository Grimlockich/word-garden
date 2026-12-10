# Word Garden — доменные контракты (единственный источник истины)

- Владелец файла: агент `05-domain-contracts`. Дата: 2026-12-10.
- Основания: `.opencode/WORD_GARDEN_BRIEF.md`, `docs/decisions.md` (D5, D6, D7, D8, D9, D13, D14, D15, D17),
  `docs/spec.md` (R-01…R-17, INV-1…INV-9, US/AC), `docs/game-design.md` (§1–§11, I1…I15),
  `docs/architecture.md` (§2 слои/DI, §6 транзакционные границы, §8 каталоги, §9 тестируемость).
- Статус: контракты согласованы с архитектурой (D17) и утверждённой экономикой (D15). Финальные
  сигнатуры портов — за 05 (D13). Изменения общих контрактов — только через координатора.
- Верификация: локального JDK/Android SDK нет (D2); компиляция и тесты — только в GitHub CI.
  Локально выполнено: статическая проверка синтаксиса api-файлов (баланс скобок, package, отсутствие
  запрещённых импортов) — все 10 файлов OK. Фактическая компиляция — в CI после создания моделей (08).

## 0. Область и правило единственности интерфейсов

- `core/src/main/kotlin/org/wordgarden/core/api/**` — порты, события, результаты, эффекты, конфиг,
  версии, контракт редьюсера. Владелец 05. Файлы созданы (см. §4–§7).
- `core/src/main/kotlin/org/wordgarden/core/model/**` — immutable модели уровня/кошелька/прогресса/
  сохранения/сессии. Владелец 08, реализует **ДОСЛОВНО** по сигнатурам §3.
- **Запрещены параллельные версии интерфейсов в разных слоях.** `:data` реализует порты `core.api`
  (09/10); `:core.session`/`:core.economy` реализуют редьюсер/экономику (19–24); `:app` только
  потребляет порты через ручной DI (AppContainer). UI не знает о Room/DataStore напрямую.
- `:core` — чистый Kotlin/JVM: запрещены импорты `android.*`, `androidx.*`, Compose, Room, `java.time`.
  Допустимы `kotlin-stdlib`, `kotlinx-coroutines-core` (Flow/suspend).

---

## 1. Идентификаторы, единицы, нормализация, сериализация

### 1.1. Идентификаторы и версии

| Величина | Тип | Правило |
| --- | --- | --- |
| `LevelId` (= `instanceId`) | `String` | Уникальный идентификатор **экземпляра** уровня. Детерминированно выводится из входов генерации (формула ниже). Награды привязаны к экземпляру, не к номеру. |
| `LevelNumber` | `Int` | Номер уровня, ≥ 1. Последнего уровня нет. Переход увеличивает ровно на 1. |
| `LevelSeed` | `Long` | Seed уровня (допускается отрицательный). Часть входа генератора и сохранения. |
| `wordId` | `String` | Идентификатор целевого слова = **нормализованное слово**. Уникален в пределах уровня (генератор не размещает одно слово дважды). Ключ награды за слово — `(instanceId, wordId)`. |
| `generatorVersion` | `Int` | `CoreVersions.GENERATOR_VERSION = 1`. Константа :core; часть входа генератора и instanceId. |
| `rulesVersion` | `Int` | `CoreVersions.RULES_VERSION = 1` (= `GameRulesConfig.Default.rulesVersion`). Часть входа генератора и сохранения. |
| `schemaVersion` | `Int` | `CoreVersions.SCHEMA_VERSION = 1`. Версия схемы Room (`@Database(version = 1)`). |
| `dictionaryVersion` | `String` | **Не константа :core.** Приходит из метаданных упакованного ресурса словаря (агент 12); читается через `Dictionary.version`. |
| `dictionaryContentHash` | `String` | SHA-256 (hex, нижний регистр) содержимого словаря; `Dictionary.contentHash`. Контроль целостности/версии. |
| `contentHash` (уровня) | `String` | SHA-256 (hex, нижний регистр) канонического содержимого сетки/слов/плиток (рецепт §1.5). Ключ подавления повторов. |

**Формула instanceId** (детерминированная, реализует 08 как `instanceIdOf`):

```
instanceId = "L" + levelNumber + "-S" + seed + "-G" + generatorVersion + "-D" + dictionaryVersion + "-R" + rulesVersion
```

- `seed` — десятичная строка `Long.toString()` (знак сохраняется).
- `dictionaryVersion` — безопасный токен без разделителя `-` (формирует 12, напр. `20261201-abc123`);
  подставляется дословно.
- Одинаковые входы → одинаковый instanceId; разные `levelNumber` → разные instanceId (AC-06).
- Награда за завершение keyed по instanceId; повторная генерация того же входа даёт тот же экземпляр
  и ту же already-paid запись (идемпотентность).

### 1.2. Единицы координат

- Координаты клетки — **целочисленные индексы ячеек** `(x, y)`, не пиксели/DP.
- `x` — столбец, слева направо, `0..width-1`. `y` — строка, сверху вниз, `0..height-1`.
- Начало отсчёта `(0,0)` — верхний левый угол ограничивающего прямоугольника сетки.
- **Порядок чтения** (GD §1): строки сверху вниз (`y` по возрастанию), в строке слева направо
  (`x` по возрастанию). Используется для выбора клетки подсказки (D13) и канонической сортировки.
- Сетка нормализована: `min x = 0`, `min y = 0`; `width = maxX + 1`, `height = maxY + 1`.
- Индекс плитки круга — `Int` `0..N-1`, **стабилен в пределах экземпляра**, никогда не меняется.
  Перемешивание меняет только порядок отображения (перестановка индексов), не сами индексы/буквы.

### 1.3. Нормализация букв (D15)

Единая функция для ввода игрока, словаря и генератора; применяется **один раз на входе**:

1. Unicode **NFC**.
2. **Нижний регистр**.
3. **ё → е** (утверждено D15).
4. После нормализации допустимы только буквы `а-я` без `ё` — `NormalizationConfig.allowedLetters`
   (32 буквы: `абвгдежзийклмнопрстуфхцчшщъыьэюя`). Пробелы, дефисы, латиница, цифры, апострофы —
   `AnswerInvalid.InvalidChars`, состояние не меняется.
5. Длина нормализованного слова < `LimitsConfig.wordMinLen` (=2) — `AnswerInvalid.TooShort`.

Словарь упаковывается уже нормализованным (12); сетка и круг показывают «е». Все сравнения
(целевые/бонусные/повторы) — по нормализованной форме. «Ёлка», «ёлка», «елка» — одно слово (I10).
Минимальная длина **целевого** слова — `LimitsConfig.minWordLen` (=3); короткие валидные слова
(длина 2) могут быть бонусными.

### 1.4. Правила сериализации (Room маппит, 09)

- Все модели — **immutable `data class`** с сериализуемыми примитивами: `Int`, `Long`, `String`,
  `Char`, `Boolean`, enum, а также `List`/`Set`/`Map` из них и value-data-классов (`CellCoord` и т.п.).
- `Char` сериализуется как односимвольная строка; enum — как имя (`name`).
- Коллекции хранятся с **каноническим порядком** (для детерминированного хэша и equality):
  - `Grid.cells` и `openedCells` — порядок чтения (`y` asc, `x` asc);
  - `targetWords` — по `wordId` (лексикографически);
  - `tiles` — по `index`;
  - `foundWords` — записи по `wordId`;
  - `bonusWords` — лексикографически.
- Room-сущности (09) зеркалят модели; коллекции — JSON-текст или дочерние таблицы с теми же
  ключами/порядком. Уникальные ключи идемпотентности: `RewardRecord.instanceId` (PK/unique),
  `LevelInstance.instanceId` (PK), найденное слово `(instanceId, wordId)`, бонус `(instanceId, word)`.
- Временные метки / `java.time` в моделях **не используются** (minSdk 24, architecture §4).
- `schemaVersion = 1`; миграции — через Room (экспорт схем `data/schemas/`, тесты 38).

### 1.5. Канонический contentHash уровня

```
canonical =
  "G|" + cells(порядок чтения).map { "${x},${y},${letter}" }.join(";") +
  "|W|" + targetWords(по wordId).map { "${wordId},${direction.name},${startX},${startY}" }.join(";") +
  "|T|" + tiles(по index).map { "${index},${letter}" }.join(";")

contentHash = SHA-256( UTF-8(canonical) ) → hex, нижний регистр
```

Используется генератором для подавления недавних повторов (`recentContentHashes`, best-effort,
`historyLimit = 64`) и тестами воспроизводимости (37). Не включает прогресс/кошелёк.

---

## 2. Состав сохранения (D9, R-11)

Сохранение содержит полный набор:
`schemaVersion`, `seed`, `instanceId`, `generatorVersion`, `dictionaryVersion`, `rulesVersion`,
сетку (снапшот), прогресс (открытые клетки, `foundWords` с источником, бонусный реестр,
`completionPaid`), балансы (`coins`, `hints`), признак выдачи награды (`RewardRecord`),
`currentInstanceId`, `pendingNextInstanceId`.

- Сетка хранится **снапшотом** в экземпляре → обновление словаря не ломает начатый уровень (AC-09).
- Начатый уровень закреплён за своими версиями словаря/генератора/правил (INV-7).
- Завершение + награда + балансы + снапшот следующего уровня — **одна атомарная транзакция** (D13).
- «Дальше» — идемпотентная активация сохранённого следующего уровня отдельной транзакцией (D13).

---

## 3. Модели (`org.wordgarden.core.model`) — ДОСЛОВНО для агента 08

Все классы ниже — immutable `data class`/`enum`/`typealias`. 08 создаёт их точно по этим сигнатурам
(пакет `org.wordgarden.core.model`, файлы разбивки на усмотрение 08, имена типов обязательны).
Структурные инварианты, помеченные `init`, проверяются в конструкторе; остальные — генератором/
редьюсером/тестами (см. §11).

### 3.1. Идентификаторы (`Ids.kt`)

```kotlin
package org.wordgarden.core.model

/** Идентификатор экземпляра уровня (instanceId). Формула — contracts.md §1.1. */
typealias LevelId = String

/** Seed уровня. */
typealias LevelSeed = Long

/** Номер уровня (≥ 1). */
typealias LevelNumber = Int
```

08 также предоставляет детерминированный хелпер (формула §1.1):

```kotlin
fun instanceIdOf(
    levelNumber: LevelNumber,
    seed: LevelSeed,
    generatorVersion: Int,
    dictionaryVersion: String,
    rulesVersion: Int,
): LevelId
```

### 3.2. Сетка и размещения (`Grid.kt`)

```kotlin
package org.wordgarden.core.model

/** Координата клетки: x — столбец (слева направо), y — строка (сверху вниз), 0-based. */
data class CellCoord(val x: Int, val y: Int)

/** Клетка сетки с буквой (нормализованная а-я). */
data class GridCell(val x: Int, val y: Int, val letter: Char)

/**
 * Снапшот сетки. cells — в порядке чтения, координаты уникальны.
 * width = maxX + 1, height = maxY + 1 (нормализованный bounding box от (0,0)).
 */
data class Grid(val width: Int, val height: Int, val cells: List<GridCell>)

/** Направление целевого слова. */
enum class WordDirection { ACROSS, DOWN }

/**
 * Размещение целевого слова. wordId = нормализованное word (уникален в уровне).
 * cells — в порядке букв слова; длина = word.length; буквы совпадают с Grid.
 */
data class WordPlacement(
    val wordId: String,
    val word: String,
    val direction: WordDirection,
    val startX: Int,
    val startY: Int,
    val cells: List<CellCoord>,
)

/** Плитка круга: стабильный индекс 0..N-1 и одна нормализованная буква. */
data class WheelTile(val index: Int, val letter: Char)
```

### 3.3. Уровень и прогресс (`Level.kt`)

```kotlin
package org.wordgarden.core.model

/**
 * Неизменяемый снапшот сгенерированного уровня (контент). Версии фиксируют экземпляр.
 * contentHash — канонический хэш контента (§1.5). usedFallback — выдан резервный уровень.
 */
data class LevelSpec(
    val instanceId: LevelId,
    val levelNumber: LevelNumber,
    val seed: LevelSeed,
    val generatorVersion: Int,
    val dictionaryVersion: String,
    val rulesVersion: Int,
    val grid: Grid,
    val targetWords: List<WordPlacement>,
    val tiles: List<WheelTile>,
    val contentHash: String,
    val usedFallback: Boolean,
)

/** Источник обнаружения слова: введено игроком или открыто автоматически. */
enum class WordSource { ENTERED, REVEALED }

/** Состояние экземпляра уровня. */
enum class LevelStatus { PLAYING, COMPLETED }

/**
 * Прогресс экземпляра (сохраняется).
 * openedCells ⊆ клеток сетки; foundWords: wordId → источник (ключи ⊆ targetWords);
 * bonusWords — нормализованные бонусные слова; completionPaid — флаг выдачи бонуса завершения.
 */
data class LevelProgress(
    val openedCells: Set<CellCoord>,
    val foundWords: Map<String, WordSource>,
    val bonusWords: Set<String>,
    val completionPaid: Boolean,
)

/** Экземпляр уровня = контент + прогресс + статус. */
data class LevelInstance(
    val spec: LevelSpec,
    val progress: LevelProgress,
    val status: LevelStatus,
)

/** Размер награды (монеты/подсказки). Для RewardRecord и бонуса завершения. */
data class RewardAmount(val coins: Long, val hints: Long)
```

### 3.4. Кошелёк (`Wallet.kt`)

```kotlin
package org.wordgarden.core.model

/**
 * Балансы монет и подсказок. Целые неотрицательные Long (INV-1/I9).
 * Защита от переполнения — checked-арифметика во всех операциях экономики (22):
 * Math.addExact / Math.subtractExact (или эквивалент); переполнение → отказ целиком
 * (GrantResult.Overflow / BuyResult.Overflow), без wrap и без ухода в минус.
 */
data class Wallet(val coins: Long, val hints: Long) {
    init {
        require(coins >= 0L) { "coins must be >= 0" }
        require(hints >= 0L) { "hints must be >= 0" }
    }
}
```

### 3.5. Мета сохранения (`Save.kt`)

```kotlin
package org.wordgarden.core.model

/**
 * Метаданные сохранения (D9). schemaVersion = CoreVersions.SCHEMA_VERSION.
 * currentInstanceId — активный экземпляр; pendingNextInstanceId — снапшот следующего,
 * сохранённый транзакцией завершения и активируемый «Дальше» (D13); null — нет ожидающего.
 */
data class SaveMeta(
    val schemaVersion: Int,
    val currentInstanceId: LevelId,
    val pendingNextInstanceId: LevelId?,
    val generatorVersion: Int,
    val dictionaryVersion: String,
    val rulesVersion: Int,
)
```

### 3.6. Состояние сессии (`GameState.kt`)

```kotlin
package org.wordgarden.core.model

/**
 * Полное состояние игровой сессии для редьюсера.
 * level — текущий экземпляр (прогресс/статус); wallet — балансы;
 * tileOrder — порядок ОТОБРАЖЕНИЯ плиток (перестановка индексов 0..N-1), косметический:
 * не персистится (нет эффекта), при загрузке сбрасывается в identity. На логику/экономику не влияет.
 */
data class GameState(
    val level: LevelInstance,
    val wallet: Wallet,
    val tileOrder: List<Int>,
)
```

### 3.7. Инварианты моделей (кто проверяет)

| Инвариант | Проверка |
| --- | --- |
| `Wallet.coins/hints ≥ 0` | `init` (08) + SQL CHECK (09) + правила экономики (22) — двойная защита |
| `Grid`: уникальные координаты, порядок чтения, ограничивающий прямоугольник от (0,0), буквы а-я | генератор/валидатор (15/16) + тесты 37; 08 может проверить дешёвые структурные условия в `init` |
| `WordPlacement`: cells непрерывны в направлении, длина = word.length, буквы = Grid, wordId = word | генератор (15) + тесты 37 |
| `LevelSpec`: индексы плиток 0..N-1 уникальны; мультимножество каждого целевого слова ⊆ плиток; все целевые в словаре; связность; wordId уникальны | генератор/валидатор (16) + тесты 37 (I13) |
| `LevelProgress`: openedCells ⊆ Grid; foundWords ключи ⊆ targetWords; completionPaid ⇒ все слова найдены | редьюсер (19) + тесты 36 |
| `LevelInstance.status == COMPLETED` ⇔ все целевые слова найдены | редьюсер (19) + тесты 36 |
| `SaveMeta.schemaVersion == 1`, версии согласованы с экземпляром | 09 + тесты 38 |

---

## 4. Единый конфиг `GameRulesConfig` (api, D5/D14/D15)

Файл: `core/api/Config.kt` (создан). Единственный источник всех продуктовых чисел (INV-8/I15).
Значения по умолчанию — утверждённый пакет D15. Дефолтный объект — `GameRulesConfig.Default`.

```kotlin
data class GameRulesConfig(
    val rulesVersion: Int,
    val economy: EconomyConfig,
    val difficulty: DifficultyConfig,
    val limits: LimitsConfig,
    val normalization: NormalizationConfig,
) { companion object { val Default: GameRulesConfig } }

data class EconomyConfig(
    val startCoins: Long = 0L,          // D15
    val startHints: Long = 3L,          // D15
    val perWordCoins: Long = 5L,        // D15, только entered, (instanceId, wordId)
    val perBonusWordCoins: Long = 2L,   // D15, (instanceId, нормализованное слово)
    val completionCoins: Long = 25L,    // D15, однократно на экземпляр
    val completionHints: Long = 1L,     // D15, однократно на экземпляр
    val hintCostCoins: Long = 30L,      // D15, 30 → 1, единственный сток монет
    val fixedGrants: FixedGrants = FixedGrants(),
)

data class FixedGrants(
    val freeCoins: Long = 50L,          // [БРИФ/D6] ЗАФИКСИРОВАНО, менять только через пользователя
    val freeHints: Long = 1L,           // [БРИФ/D6] ЗАФИКСИРОВАНО
)

data class DifficultyConfig(
    val starterLevels: Int = 3,         // D15
    val jitterSteps: Int = 1,           // GD §6.2
    val anchors: List<DifficultyAnchor> = DefaultAnchors,
)

data class DifficultyAnchor(
    val levelNumber: Int,
    val wordCountMin: Int, val wordCountMax: Int,
    val maxWordLen: Int,
    val tileCountMin: Int, val tileCountMax: Int,
    val gridMaxSide: Int,
    val cellCountMax: Int,
    val intersectionCountMin: Int,
    val letterRankMax: Int,             // Int.MAX_VALUE = все буквы
)

data class LimitsConfig(
    val wordMinLen: Int = 2,            // D15, минимальная длина ВВОДА
    val minWordLen: Int = 3,            // D15, минимальная длина ЦЕЛЕВОГО слова
    val generatorMaxAttempts: Int = 200,// D15
    val historyLimit: Int = 64,         // D15
    val gridMaxSideHardCap: Int = 8,    // GD §6.2
    val cellCountHardCap: Int = 40,     // GD §6.2
    val tileCountHardCap: Int = 8,      // GD §6.2
)

data class NormalizationConfig(
    val nfc: Boolean = true,
    val lowercase: Boolean = true,
    val yoToE: Boolean = true,          // D15
    val allowedLetters: String = "абвгдежзийклмнопрстуфхцчшщъыьэюя",
)
```

Якоря `DefaultAnchors` — таблица GD §6.2 (n=1–3, 10, 30, 60, 100); кусочно-линейная интерполяция,
ожидаемая сложность монотонно не убывает, джиттер ±1 ступень, потолок ~100, дальше вариативность.
Точные значения — в `Config.kt`. `fixedGrants` помечены как зафиксированные брифом (D6).

---

## 5. События и результаты (api)

Файлы: `core/api/Events.kt`, `core/api/Results.kt` (созданы). Состояние сессии — `LevelStatus`
(`PLAYING`/`COMPLETED`). Таксономия по GD §4/§5.

### 5.1. События `GameEvent`

```kotlin
sealed interface GameEvent {
    data class SubmitWord(val tileIndices: List<Int>) : GameEvent
    data object UseHint : GameEvent
    data object GrantFreeCoins : GameEvent
    data object GrantFreeHint : GameEvent
    data object BuyHint : GameEvent
    data class Shuffle(val permutation: List<Int>) : GameEvent
    data object Advance : GameEvent
}
```

### 5.2. Результаты

```kotlin
sealed interface AnswerResult
sealed interface AnswerAccepted : AnswerResult {
    val coinsAwarded: Long
    data class Target(wordId, word, openedCells: List<CellCoord>, revealedWordIds: List<String>,
                      override val coinsAwarded: Long, completed: Boolean) : AnswerAccepted
    data class Bonus(word, override val coinsAwarded: Long) : AnswerAccepted
}
sealed interface AnswerRepeat : AnswerResult {
    data class Target(wordId, word) : AnswerRepeat
    data class Bonus(word) : AnswerRepeat
}
data object AnswerNotAWord : AnswerResult
sealed interface AnswerInvalid : AnswerResult {
    data object Empty; data object IndexOutOfRange; data object DuplicateIndex;
    data object TooShort; data object InvalidChars; data object LevelCompleted
}
sealed interface HintResult {
    data class Opened(cell: CellCoord, letter: Char, revealedWordIds: List<String>, completed: Boolean)
    data object NoStock; data object NoTarget
}
sealed interface GrantResult { data class Ok(wallet: Wallet); data object Overflow }
sealed interface BuyResult { data class Ok(wallet: Wallet); data object InsufficientCoins; data object Overflow }
sealed interface AdvanceResult { data class Ok(state: GameState); data object NotCompleted }
sealed interface ShuffleResult { data object Ok; data object InvalidPermutation }
sealed interface AdvanceDecision { data class Allowed(fromInstanceId: LevelId); data object NotCompleted }
sealed interface EventResult { Answer / Hint / Grant / Buy / Shuffle / Advance(AdvanceDecision) }
```

(Полные сигнатуры — в `Results.kt`.)

### 5.3. Классификация ввода (строгий порядок GD §4)

Первая сработавшая проверка определяет результат; состояние меняется только при принятии (4/5):

1. Выбор пуст / индекс вне диапазона / дублирующийся индекс → `AnswerInvalid` (Empty / IndexOutOfRange / DuplicateIndex).
2. Нормализация: длина < `wordMinLen` или не только а-я → `AnswerInvalid` (TooShort / InvalidChars).
3. Слово среди целевых И уже найдено (entered/revealed) → `AnswerRepeat.Target`.
4. Слово среди целевых И не найдено → **`AnswerAccepted.Target`** (+`perWordCoins`, открыть клетки, автооткрытие, при завершении — бонус в том же переходе).
5. Слова нет в сетке, но есть в словаре И не засчитано как бонус → **`AnswerAccepted.Bonus`** (+`perBonusWordCoins`, клетки не открываются).
6. Слово в словаре, но уже засчитано как бонус → `AnswerRepeat.Bonus`.
7. Слова нет ни в сетке, ни в словаре → `AnswerNotAWord`.

Дополнительно: отправка слова в `COMPLETED` → `AnswerInvalid.LevelCompleted` (GD §5).
Целевое всегда приоритетнее бонусного. Повтор слова, открытого подсказкой/пересечением, — тоже повтор.

### 5.4. Поведение в состояниях (GD §5)

| Событие | `PLAYING` | `COMPLETED` |
| --- | --- | --- |
| SubmitWord | разрешено немедленно (анимации не блокируют) | `AnswerInvalid.LevelCompleted` |
| UseHint | разрешено | `HintResult.NoTarget` (без списания) |
| Shuffle | разрешено | разрешено (без влияния на игру) |
| GrantFreeCoins/Hint | разрешено, мгновенно | разрешено, мгновенно |
| BuyHint | разрешено | разрешено |
| Advance | `AdvanceDecision.NotCompleted` | `Allowed` → активация сохранённого уровня |

Анимации — только представление; логика и сохранение от них не зависят. Защита от двойных
начислений — идемпотентность (§9), не таймеры UI.

---

## 6. Порты (api)

### 6.1. `LevelGenerator` (`Generator.kt`)

```kotlin
data class GenerationRequest(
    val seed: Long,
    val levelNumber: Int,
    val dictionaryVersion: String,
    val generatorVersion: Int = CoreVersions.GENERATOR_VERSION,
    val recentContentHashes: List<String> = emptyList(),
)
data class GeneratedLevel(val spec: LevelSpec, val attemptsUsed: Int, val usedFallback: Boolean)
interface LevelGenerator {
    suspend fun generate(request: GenerationRequest, config: GameRulesConfig): GeneratedLevel
}
```

**Решение 05: `suspend`.** Обоснование: кооперативная отмена (`withTimeout` в тестах/lifecycle),
структурированная конкурентность, вызовы уже из корутин ViewModel/движка; CPU-bound работа с
ограниченным бюджетом — на `Dispatchers.Default` (architecture §2). Вызов **только вне main**.

Контракт (D8, INV-6/I13): чистый Kotlin; детерминизм по `(request, config)`; бюджет попыток
≤ `generatorMaxAttempts`; проверка решаемости и связности; при исчерпании — проверенный fallback
(всегда валиден, тоже детерминирован); время ограничено; подавление недавних повторов
(`recentContentHashes`, обрезка до `historyLimit`, best-effort). Первые `starterLevels` уровней —
детерминированные стартовые. Отдельного исхода «отказ» нет: либо валидный уровень, либо
`CancellationException` (отмена) / `IllegalStateException` (повреждённый словарь — нештатно).

### 6.2. `Dictionary` (`Dictionary.kt`)

```kotlin
interface Dictionary {
    val version: String
    val contentHash: String
    val size: Int
    fun contains(normalizedWord: String): Boolean
    fun wordsWithin(letters: Map<Char, Int>): List<String>   // лексикографический порядок
    fun frequencyRank(letter: Char): Int?                    // 1 — самая частая; null — нет
}
```

Реализует 13 поверх ресурса 12. Загрузка один раз при старте контейнера, вне main; immutable,
потокобезопасна для конкурентного чтения. Версия/хэш — из метаданных ресурса (не константы :core).

### 6.3. `GameStore` (`GameStore.kt`) — персистентное состояние (09, Room)

Единственный источник правды для экономики/прогресса. Каждый метод — одна атомарная транзакция
(`@Transaction`). Экономика не хранится в DataStore. Все методы `suspend`, вне main.

```kotlin
interface GameStore {
    suspend fun loadCurrentGame(): LoadResult
    suspend fun createNewGame(request: NewGameRequest): NewGameResult
    suspend fun applyWordProgress(request: WordProgressRequest): WordProgressResult
    suspend fun completeLevelAndAdvance(request: CompleteLevelRequest): CompletionResult
    suspend fun grantFreeCoins(amount: Long): GrantResult
    suspend fun grantFreeHint(amount: Long): GrantResult
    suspend fun spendHint(request: SpendHintRequest): HintResult
    suspend fun buyHint(costCoins: Long): BuyResult
    suspend fun advance(expectedInstanceId: LevelId): AdvanceResult
}
```

DTO (полные сигнатуры — в `GameStore.kt`):

```kotlin
data class WordProgressRequest(instanceId, targetWordId: String?, bonusWord: String?,
    openedCells: Set<CellCoord>, foundWords: Map<String, WordSource>, coinsDelta: Long)
sealed interface WordProgressResult { Ok(wallet, progress); AlreadyApplied(wallet, progress); StaleInstance }

data class CompleteLevelRequest(instanceId, finalProgress: LevelProgress, coinsDelta: Long,
    hintsDelta: Long, completionReward: RewardAmount, nextLevel: LevelInstance)
sealed interface CompletionResult { Ok(wallet, rewardPaid: Boolean, nextInstanceId); AlreadyCompleted(wallet); StaleInstance }

data class SpendHintRequest(instanceId, cell: CellCoord, revealedWords: Map<String, WordSource>)
data class NewGameRequest(initialLevel: LevelInstance, wallet: Wallet, meta: SaveMeta)
sealed interface NewGameResult { Ok(state); AlreadyExists(state) }
sealed interface LoadResult { Ok(state, meta); Empty; Corrupted(reason: String) }
```

Транзакционные границы и идемпотентность — §9. `createNewGame` — дополнение 05 к списку
architecture §6 (необходимо для первого запуска/безопасного старта P-07); атомарно, идемпотентно.

### 6.4. `SettingsRepository` (`Settings.kt`) — только настройки (10, DataStore)

```kotlin
data class Settings(
    val soundEnabled: Boolean = true,
    val vibrationEnabled: Boolean = true,
    val onboardingCompleted: Boolean = false,   // UI-флаг обучения (P-06), не экономика
)
interface SettingsRepository {
    val settings: Flow<Settings>
    suspend fun update(transform: suspend (Settings) -> Settings)
}
```

Только звук/вибро/UI. Никакой экономики; не участвует в транзакциях Room; потеря настроек не
влияет на прогресс. `onboardingCompleted` переживает перезапуск/смерть процесса (DataStore).

---

## 7. Контракт редьюсера сессии (api, 19/20)

Файлы: `core/api/Session.kt`, `core/api/Effects.kt` (созданы).

```kotlin
data class Transition(val state: GameState, val result: EventResult, val effects: List<PersistEffect>)
interface SessionReducer {
    fun reduce(state: GameState, event: GameEvent, config: GameRulesConfig, dictionary: Dictionary): Transition
}
```

`reduce` — **чистая функция**: без побочных эффектов/I/O, детерминирована входом; `dictionary`
только для чтения. Все числа — из `config` (INV-8/I15). Классификация — §5.3; нормализация — §1.3.

### 7.1. Эффекты `PersistEffect` (ровно один на принятый переход; отказ — пустой список)

```kotlin
sealed interface PersistEffect {
    data class WordAccepted(val request: WordProgressRequest)          // → applyWordProgress
    data class HintUsed(val request: SpendHintRequest)                 // → spendHint
    data class LevelCompleted(instanceId, finalProgress, coinsDelta, hintsDelta, completionReward)
                                                                       // → completeLevelAndAdvance
    data class CoinsGranted(val amount: Long)                          // → grantFreeCoins
    data class HintGranted(val amount: Long)                           // → grantFreeHint
    data class HintBought(val costCoins: Long)                         // → buyHint
    data class Advance(val fromInstanceId: LevelId)                    // → advance
}
```

### 7.2. Обязанности движка сессии

1. **Сериализовать** обработку событий (один поток/мьютекс на сессию). Конкурентные события не
   пересекаются; повторная доставка защищена идемпотентностью хранилища (§9), не таймерами UI.
2. Исполнить эффект соответствующим методом `GameStore` (одна транзакция):
   - `LevelCompleted`: **сначала** сгенерировать следующий уровень (`LevelGenerator`, вне main,
     бюджет+fallback), **затем** `completeLevelAndAdvance(nextLevel)`. Снапшот следующего входит
     в ту же транзакцию (D13). Редьюсер чист и следующий уровень не генерирует.
   - `Advance`: `GameStore.advance(fromInstanceId)`; финальный `AdvanceResult` сообщить UI
     (редьюсер возвращает промежуточный `AdvanceDecision`).
3. После персистентности **принять возвращённые хранилищем балансы/прогресс/состояние как источник
   правды** (Room — истина, ViewModel — производное). Не допускать расхождения «анимация vs логика»
   в данных. При `AlreadyApplied`/`AlreadyCompleted`/повторном `Advance.Ok` — без двойного учёта.

### 7.3. Завершающий переход

Любой переход, впервые делающий все целевые слова найденными (последний ввод, автооткрытие
пересечением или подсказка), порождает **один** `PersistEffect.LevelCompleted`:
- `finalProgress` уже включает прогресс породившего события (клетки/слова/бонусы);
- `coinsDelta`/`hintsDelta` суммируют все изменения балансов перехода
  (напр. `+perWordCoins +completionCoins` и `+completionHints`; либо `−1 +completionHints` для подсказки);
- `completionReward` = `(completionCoins, completionHints)` — для `RewardRecord`;
- сессия переходит в `COMPLETED` в том же переходе; бонус завершения — однократно (I5).

---

## 8. Версионирование

- `CoreVersions.GENERATOR_VERSION = 1`, `RULES_VERSION = 1`, `SCHEMA_VERSION = 1` (`Versions.kt`).
- `dictionaryVersion`/`contentHash` — из ресурса словаря (12), через `Dictionary`.
- Версии сохраняются в `LevelSpec` и `SaveMeta` (§2). Генератор принимает версии как часть входа;
  идентичный вход → идентичный уровень (INV-6).
- Повышение версии генератора/правил меняет instanceId новых уровней; начатый уровень продолжает
  работать со своим снапшотом и своими версиями (AC-09). Миграции схемы Room — 09, тесты 38.
- Изменение конфига не переписывает выплаченные награды (реестры идемпотентны) и не ломает начатый
  уровень (снапшот) (I15).

---

## 9. Атомарность, идемпотентность, повторная доставка (D13, INV-2/5/9, I12)

### 9.1. Транзакционные границы (architecture §6 + D13)

| Операция | Одна транзакция сохраняет | Ключ идемпотентности / повтор |
| --- | --- | --- |
| `completeLevelAndAdvance` | финальный прогресс (completionPaid=true) + `RewardRecord` (если не выдана) + дельты Wallet + снапшот следующего `LevelInstance` + `SaveMeta.pendingNextInstanceId` | `RewardRecord.instanceId` (unique) + completionPaid. Повтор → `AlreadyCompleted`/`Ok(rewardPaid=false)`, без дубликата следующего (instanceId детерминирован, INSERT OR IGNORE) |
| `applyWordProgress` | открытие клеток + добавления foundWords + бонусный реестр + coinsDelta | `(instanceId, wordId)` / `(instanceId, bonusWord)`. Повтор → `AlreadyApplied`, без начисления |
| `grantFreeCoins` / `grantFreeHint` | +amount в Wallet (checked) | **Не идемпотентны по ключу**: каждое нажатие — новое начисление (D6, без лимитов). Повторная доставка одного логического нажатия движком не допускается (сериализация) |
| `spendHint` | проверка (клетка закрыта, hints ≥ 1) → открыть клетку + revealedWords + hints − 1 | клетка уже открыта → `NoTarget`, без списания; hints 0 → `NoStock`, без списания |
| `buyHint` | проверка coins ≥ cost → coins − cost, hints + 1 (обе части или отказ) | **Не идемпотентна по ключу**: каждая покупка — новая операция при наличии средств |
| `advance` | `SaveMeta.currentInstanceId := pendingNext`, `pendingNext := null` | expected ≠ current (уже активирован) → `Ok(current)`, без перескакивания; current playing → `NotCompleted` |
| `loadCurrentGame` | согласованное чтение SaveMeta + LevelInstance + Wallet | чтение, без изменений |
| `createNewGame` | SaveMeta + LevelInstance + Wallet | игра уже есть → `AlreadyExists`, без перезаписи |

### 9.2. Порядок генерации и крах между шагами

1. Движок генерирует следующий уровень **вне main, до транзакции** (бюджет+fallback).
2. `completeLevelAndAdvance` — одна атомарная транзакция (завершение+награда+балансы+снапшот+meta).
3. «Дальше» (`advance`) — отдельная атомарная транзакция активации.

Точки краха:
- **До транзакции завершения** (в т.ч. во время генерации следующего): ничего не сохранено;
  породившее событие не персистено. После перезапуска игрок повторяет последнее действие;
  идемпотентность исключает двойную награду.
- **Внутри транзакции**: Room — всё или ничего; промежуточные состояния не наблюдаемы (INV-5).
- **Между завершением и активацией**: уровень завершён, награда выплачена, снапшот следующего
  сохранён. Перезапуск показывает экран завершения; «Дальше» активирует ожидающий уровень;
  награда не дублируется, дубликат уровня не создаётся (AC-02/AC-06, I12).

### 9.3. Повторная доставка и конкурентность

- Повторные события (двойной тап, восстановление после краха, повторная доставка) не приводят к
  повторной выплате: реестры `foundWords`/`bonusWords`/`completionPaid`/`RewardRecord`/`pendingNext` —
  часть сохраняемого состояния и ключи идемпотентности (GD §4.3).
- Конкурентные вызовы сериализуются движком (один поток на сессию) и транзакциями БД; балансы ≥ 0 —
  двойная защита (SQL CHECK + core.economy), checked-арифметика (переполнение → отказ целиком).
- Награда не выдаётся за: повтор, автооткрытое (revealed) слово, перемешивание, сам переход.
  Кнопки ресурсов — отдельный механизм (фиксированные суммы), не «награда за прохождение».

---

## 10. Примеры вызовов (нормальный / повторный / ошибочный)

Иллюстративные фрагменты (не компилируются как есть); `cfg = GameRulesConfig.Default`.

### 10.1. SubmitWord — целевое слово

```kotlin
// Нормальный: слово "сад" из плиток, ещё не найдено
val t = reducer.reduce(state, GameEvent.SubmitWord(listOf(2, 0, 1)), cfg, dict)
// t.result = EventResult.Answer(AnswerAccepted.Target(wordId="сад", coinsAwarded=5, completed=false))
// t.effects = [PersistEffect.WordAccepted(WordProgressRequest(instanceId, targetWordId="сад",
//              bonusWord=null, openedCells=..., foundWords={"сад":ENTERED}, coinsDelta=5))]
store.applyWordProgress(request) // → WordProgressResult.Ok(wallet.coins+5, progress)

// Повторный: то же слово уже найдено (entered или revealed)
// t.result = Answer(AnswerRepeat.Target("сад","сад")); effects = []; начислений нет
store.applyWordProgress(sameRequest) // → WordProgressResult.AlreadyApplied (без +5)

// Ошибочный: дублирующийся индекс / короткое / не слово / ввод в completed
GameEvent.SubmitWord(listOf(1, 1))      // → AnswerInvalid.DuplicateIndex
GameEvent.SubmitWord(listOf(0))         // → AnswerInvalid.TooShort (длина 1 < 2)
GameEvent.SubmitWord(indicesOf("xyz"))  // → AnswerInvalid.InvalidChars
// в COMPLETED: любое SubmitWord → AnswerInvalid.LevelCompleted
```

### 10.2. SubmitWord — бонусное слово

```kotlin
// Нормальный: валидное слово словаря вне сетки, ещё не засчитано
// → AnswerAccepted.Bonus(word, coinsAwarded=2); effects=[WordAccepted(bonusWord=word, coinsDelta=2)]
// Повторный: уже в bonusWords → AnswerRepeat.Bonus(word); effects=[]; без +2
// Ошибочный: слова нет в словаре → AnswerNotAWord; клетки не открываются, на завершение не влияет
```

### 10.3. UseHint

```kotlin
// Нормальный: hints=3, есть скрытая клетка → открыть первую скрытую в порядке чтения (D13)
// → HintResult.Opened(cell, letter, revealedWordIds, completed=false); hints −= 1
// effects=[HintUsed(SpendHintRequest(instanceId, cell, revealedWords))] → store.spendHint
// Повторная доставка (клетка уже открыта) → HintResult.NoTarget, списания нет
// Ошибочный: hints=0 → HintResult.NoStock (баланс не −1); все клетки открыты/completed → NoTarget
// Если открытие завершает уровень → один PersistEffect.LevelCompleted (hintsDelta = −1 + 1 = 0,
//   coinsDelta = +25), store.completeLevelAndAdvance; бонус завершения однократно
```

### 10.4. Завершение уровня

```kotlin
// Нормальный: последнее слово найдено → COMPLETED в том же переходе
// effects=[LevelCompleted(instanceId, finalProgress, coinsDelta=5+25, hintsDelta=1,
//          completionReward=RewardAmount(25,1))]
// движок: next = generator.generate(nextRequest, cfg)  // вне main, бюджет+fallback
store.completeLevelAndAdvance(CompleteLevelRequest(instanceId, finalProgress, 30, 1,
    RewardAmount(25,1), nextLevel=LevelInstance(next.spec, emptyProgress, PLAYING)))
// → CompletionResult.Ok(wallet, rewardPaid=true, nextInstanceId)

// Повторный (двойное событие победы / восстановление после краха):
store.completeLevelAndAdvance(sameRequest) // → AlreadyCompleted(wallet) или Ok(rewardPaid=false)
// награда НЕ дублируется, дубликат следующего уровня НЕ создаётся

// Ошибочный: запрос для устаревшего экземпляра → CompletionResult.StaleInstance (без изменений)
```

### 10.5. Advance («Дальше»)

```kotlin
// Нормальный: current COMPLETED, pendingNext сохранён
// reducer → AdvanceDecision.Allowed(currentInstanceId); effects=[Advance(currentInstanceId)]
store.advance(expectedInstanceId = currentInstanceId)
// → AdvanceResult.Ok(newState): уровень N+1 активирован, прогресс сброшен, балансы перенесены

// Повторный: переход уже состоялся (current = N+1 ≠ expected N)
store.advance(expectedInstanceId = oldInstanceId) // → Ok(currentState), без перескакивания на N+2

// Ошибочный: current PLAYING → AdvanceResult.NotCompleted; награда за переход не платится
```

### 10.6. Кнопки ресурсов (D6)

```kotlin
// Нормальный: store.grantFreeCoins(cfg.economy.fixedGrants.freeCoins) // +50, мгновенно
// → GrantResult.Ok(wallet.coins+50); hints не меняется. Аналогично grantFreeHint(+1).
// Повторное нажатие: КАЖДОЕ нажатие начисляет снова (без лимитов/таймеров) — это не идемпотентная
//   награда, а отдельное безусловное начисление. Независимо от наград за прохождение (AC-07).
// Ошибочный: переполнение Long → GrantResult.Overflow (отказ целиком, балансы не меняются)
```

### 10.7. BuyHint

```kotlin
// Нормальный: coins ≥ 30 → store.buyHint(cfg.economy.hintCostCoins)
// → BuyResult.Ok(wallet: coins−30, hints+1) — атомарно обе части
// Ошибочный: coins < 30 → BuyResult.InsufficientCoins, балансы не изменились (без частичного списания)
// Переполнение hints → BuyResult.Overflow. Каждая покупка — новая операция (не идемпотентна по ключу).
```

### 10.8. Загрузка / создание / повреждение

```kotlin
// Первый запуск: store.loadCurrentGame() → LoadResult.Empty
//   движок: spec = generator.generate(levelNumber=1, ...); wallet = Wallet(cfg.startCoins, cfg.startHints)
//   store.createNewGame(NewGameRequest(initialLevel, wallet, meta)) → NewGameResult.Ok(state)
// Перезапуск: loadCurrentGame() → LoadResult.Ok(state, meta) — тот же instanceId/прогресс/балансы
// Повторное создание: createNewGame(...) → NewGameResult.AlreadyExists(state) (без перезаписи)
// Повреждение: loadCurrentGame() → LoadResult.Corrupted(reason) → предупреждение + безопасный старт (P-07)
```

---

## 11. Инварианты → обязательные тесты (36/37/38)

36 — unit-тесты правил/экономики (`:core`, JUnit4 + coroutines-test, чистый JVM).
37 — генератор (property-based, длительные прогоны). 38 — persistence (Room/Robolectric, транзакции/миграции).
Все числа в тестах — из `GameRulesConfig` (INV-8/I15), не хардкод.

### 11.1. INV-1…INV-9 (spec §11)

| INV | Формулировка | Тест-кейсы | Владелец |
| --- | --- | --- | --- |
| INV-1 | балансы ≥ 0 всегда; списание только при достаточном балансе и успехе | property-based случайные последовательности операций (кнопки/награды/подсказки/покупки/повторы/конкурентные) → coins,hints ≥ 0 в каждый момент (AC-08); hint при 0 → NoStock без изменений; buy при недостатке → отказ без изменений; SQL CHECK ≥ 0 | 36 + 38 |
| INV-2 | награда за прохождение ровно 1 раз на instanceId; флаг атомарен с завершением/переходом | повторное событие победы (AC-02) → без начисления; конкурентные завершения → одна выплата; RewardRecord unique; крах между шагами → всё или ничего | 36 + 38 |
| INV-3 | кнопки +50/+1 мгновенны, безусловны, без лимитов; не влияют на награды и наоборот | каждое нажатие ровно +50/+1; последовательности/перестановки кнопок и наград коммутативны (AC-07); нет таймеров/условий | 36 |
| INV-4 | подсказка списывает 1 только при успешном открытии 1 клетки | hint успех → −1 и 1 клетка; hints 0 → NoStock без списания; скрытых нет → NoTarget без списания (AC-03/04) | 36 |
| INV-5 | завершение+награда+переход атомарны; промежуточные состояния не наблюдаемы | транзакция завершения включает снапшот следующего (D13); крах внутри → откат; нет «награда есть, снапшота нет»; advance идемпотентен | 38 |
| INV-6 | генератор детерминирован; бюджет ограничен; fallback валиден | идентичный вход → идентичный уровень; attemptsUsed ≤ 200; fallback решаем/связен; 500+ уровней без зависаний (AC-10) | 37 |
| INV-7 | сохранение содержит полный набор R-11; начатый уровень закреплён за версиями | состав сохранения (§2); обновление словаря V1→V2 не ломает начатый уровень (AC-09); миграции схемы | 38 |
| INV-8 | все числа из единого конфига; нет хардкода | смена EconomyConfig/Limits меняет поведение; тесты берут значения из cfg; ревью отсутствия зашитых чисел | 36 |
| INV-9 | покупка подсказки атомарна: обе части или отказ | buy успех → coins−30/hints+1 одной операцией; недостаток → InsufficientCoins без частичных списаний (AC-03) | 36 + 38 |

### 11.2. I1…I15 (game-design §11)

| I | Формулировка | Тест-кейсы | Владелец |
| --- | --- | --- | --- |
| I1 | дублирующийся индекс отклоняется; одинаковые буквы на разных плитках допустимы | SubmitWord с дублем → DuplicateIndex; слово из двух «о» через два индекса → принято | 36 |
| I2 | shuffle — перестановка; буквы/мультимножество/сетка/балансы не меняются; не-перестановка отклоняется | валидная перестановка → Ok, tileOrder изменён, остальное нет; дубликаты/выход/неполный набор → InvalidPermutation | 36 |
| I3 | награда за целевое слово 1 раз на (instanceId, wordId), только entered | первый ввод +5; повтор → AnswerRepeat.Target без +5; revealed-слово не даёт +5 | 36 |
| I4 | revealed не даёт награды за слово; повтор найденного (любой источник) — отказ | автооткрытие пересечением → revealed без награды; ввод revealed-слова → Repeat | 36 |
| I5 | бонус завершения 1 раз на экземпляр при любом способе, в том же переходе | завершение вводом/пересечением/подсказкой → +25/+1 однократно; повтор → без начисления (AC-01/02/04) | 36 |
| I6 | бонус 1 раз на (instanceId, слово); повтор отказ; клетки не открываются; на завершение не влияет | бонус +2; повтор → Repeat.Bonus; openedCells не меняются; completion не наступает от бонусов | 36 |
| I7 | подсказка: −1 только при успехе; 0 → отказ; скрытых нет → отказ | ветки NoStock/NoTarget/Opened; списание ровно 1 | 36 |
| I8 | кнопки ровно +50/+1, мгновенно, без лимитов; не влияют на флаги/размеры наград | многократные нажатия; флаги наград не меняются от кнопок | 36 |
| I9 | балансы ≥ 0; недостаток → полный отказ; атомарность | property-based (AC-08); конкурентные вызовы; checked-арифметика/Overflow | 36 + 38 |
| I10 | нормализация NFC+lower+ё→е единообразна; «Ёлка/ёлка/елка» — одно слово | нормализация ввода и словаря; варианты дают одно слово; invalidChars для не-а-я | 36 |
| I11 | переход только из completed, +1 уровень, ресурсы переносятся, прогресс сбрасывается, награда за переход не платится | advance из playing → NotCompleted; из completed → N+1, балансы перенесены, прогресс пуст, без награды | 36 + 38 |
| I12 | завершение+награда атомарны; крах между завершением и переходом не теряет/не дублирует награду | крах-модель между транзакциями; перезапуск → completed+paid, advance активирует pending | 38 |
| I13 | генератор: детерминизм, решаемость, связность, бюджет, fallback, 500+ без зависаний | property-based геометрии; длительный прогон с ограничением времени (AC-10) | 37 |
| I14 | в completed ввод/подсказка отклоняются; кнопки/shuffle работают; в playing ввод не блокируется анимациями | таблица §5.4; события во время «анимаций» обрабатываются немедленно | 36 |
| I15 | все числа из конфига; смена конфига не переписывает выплаченные награды и не ломает начатый уровень | смена cfg после выплаты → реестры не меняются; начатый уровень со снапшотом продолжает работать | 36 + 38 |

### 11.3. Сквозные обязательные проверки

- **Property-based неотрицательность** (AC-08, INV-1/I9): случайные последовательности и перестановки
  операций, конкурентные вызовы → балансы ≥ 0, атомарность, checked-арифметика (36/37).
- **Идемпотентность при повторных и конкурентных событиях** (AC-02, INV-2/I5/I12): двойная доставка
  завершения/слова/подсказки/advance → без двойных выплат/дубликатов (36/38).
- **Крах между транзакциями** (AC-02/AC-05, INV-5/I12): моделирование отказа записи/смерти процесса
  в каждой точке → всё или ничего, восстановление согласовано (38).
- **500+ уровней с бюджетом времени** (AC-10, INV-6/I13): длительный прогон, разные seed/номера,
  заведомо неудачные входы → fallback, без зависаний, детерминизм, подавление повторов с historyLimit (37).
- **Восстановление/миграции/повреждение** (AC-05/AC-09, P-07): полный набор полей, тот же instanceId,
  обновление словаря не ломает начатый уровень, повреждённое сохранение → безопасный старт (38).

---

## 12. Трассировка портов → US/AC (покрытие)

| Порт / метод | US / AC / R |
| --- | --- |
| `LevelGenerator.generate` | US-07, US-12, AC-06, AC-10, R-04, R-12 |
| `Dictionary` | US-05, AC-09, R-12, A-02 |
| `GameStore.loadCurrentGame` / `createNewGame` | US-01, US-11, AC-05, P-07 |
| `GameStore.applyWordProgress` | US-03/04/05, AC-01, R-02/03 |
| `GameStore.completeLevelAndAdvance` | US-06, AC-01/02/04, R-05/11 |
| `GameStore.advance` | US-07, AC-06, R-04/11 |
| `GameStore.grantFreeCoins` / `grantFreeHint` | US-08/09, AC-07, R-06/07 |
| `GameStore.spendHint` | US-10, AC-03/04, R-08 |
| `GameStore.buyHint` | AC-03, D15 (P-04 заменён) |
| `SettingsRepository` | US-02 (флаг обучения), US-11 |
| `SessionReducer.reduce` | US-03/04/05/06/10, AC-01…AC-08 |

Противоречий с утверждённой экономикой (D15) нет: старт 0/3; слово +5 (entered); бонус +2;
завершение +25/+1; покупка 30→1; кнопки +50/+1 (бриф); wordMinLen=2, minWordLen=3, starterLevels=3,
generatorMaxAttempts=200, historyLimit=64; нормализация NFC+lower+ё→е.

---

## 13. Передача и решения 05 (на ревью координатору)

Создано:
- `docs/contracts.md` (этот файл).
- `core/src/main/kotlin/org/wordgarden/core/api/`: `Versions.kt`, `Config.kt`, `Events.kt`,
  `Results.kt`, `Effects.kt`, `Generator.kt`, `Dictionary.kt`, `GameStore.kt`, `Settings.kt`, `Session.kt`.

Решения 05 (в рамках мандата D13 «финальные сигнатуры — у 05»), отметить при ревью:
1. `LevelGenerator.generate` — **suspend** (обоснование §6.1), вызов вне main.
2. `GameStore.createNewGame` — дополнение к списку architecture §6 (первый запуск/безопасный старт P-07), атомарно/идемпотентно.
3. `onboardingCompleted` — в `Settings` (DataStore, UI-флаг), не в экономике.
4. `wordId` = нормализованное слово (уникально в уровне) — упрощает ключ награды; генератор не размещает слово дважды.
5. `instanceId` — детерминированная формула (§1.1); `contentHash` — канонический рецепт (§1.5).
6. `AdvanceDecision` — промежуточный результат чистого редьюсера; финальный `AdvanceResult` — от движка/хранилища.
7. `GrantResult.Overflow` / `BuyResult.Overflow` — исходы checked-арифметики (защита от переполнения).
8. `AnswerInvalid.LevelCompleted` — отказ ввода в completed (GD §5).
9. `tileOrder` — косметический порядок отображения в `GameState`, не персистится.

Кому передать:
- **Координатору**: ревью решений выше; коммит api вместе с моделями (08) в CI.
- **08-domain-models**: реализовать §3 ДОСЛОВНО (пакет `org.wordgarden.core.model`), включая `instanceIdOf`.
- **09-persistence**: реализовать `GameStore` (§6.3/§9) на Room, транзакции/миграции/идемпотентность.
- **10-settings**: реализовать `SettingsRepository` (§6.4) на DataStore.
- **13–18**: `Dictionary`/`LevelGenerator` (§6.1–6.2), бюджет/fallback/повторы/сложность.
- **19–25**: `SessionReducer`/`PersistEffect` (§7), экономика/награды/подсказки/кнопки/переход.
- **36–38**: тест-план по §11 (INV/I → кейсы), property-based/крах/500+ уровней.

Ограничения: локальная компиляция не выполнялась (D2, нет JDK); синтаксис api проверен статически
(баланс/пакеты/импорты). Фактическая сборка и тесты — в CI после создания моделей 08 и каркаса 07.
