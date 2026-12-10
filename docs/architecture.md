# Word Garden — архитектура нативной версии (Kotlin / Jetpack Compose)

Владелец файла: 04-android-architect. Дата: 2026-12-10.
Входы: `.opencode/WORD_GARDEN_BRIEF.md`, `docs/plan.md`, `docs/decisions.md` (D1–D11).
Статус: предложение архитектуры и версий для согласования координатором; далее передаётся
05-domain-contracts и 07-android-bootstrap. Все версии ниже проверены по официальным
источникам 2026-12-10 (журнал проверок — §12); непроверенные позиции явно помечены.

## 1. Контекст и ограничения

- Прежняя версия (TypeScript + Capacitor, `org.wordgarden.game`) удалена с диска и сохранена
  в git-истории (тег `v0.1.0`). Существующего Kotlin-проекта нет — проектируем заново,
  без избыточной модульности: ровно три Gradle-модуля.
- Локально нет JDK (только JRE 1.8) и Android SDK; установка запрещена пользователем (D2).
  **Все компиляции, тесты и сборка APK — только в GitHub Actions (ubuntu-latest).**
  Локально допустимы статические проверки и Node-инструменты. Единственная реально
  выполненная локальная проверка в рамках этой задачи — сверка SHA-256 gradle-wrapper.jar
  (§7, результат: совпадает).
- Цикл верификации: push → CI → `gh run view` → правки. Каждый этап завершается зелёным CI.
- Публикация — только после разрешения пользователя (D10). Ничего не публикуется.

## 2. Модули, слои и направление зависимостей

```
┌────────────────────────────────────────────────────────────┐
│ :app  (com.android.application)                            │
│ Compose UI · ViewModel · Coroutines/Flow · навигация · DI  │
│ org.wordgarden.app.{ui,navigation,lifecycle,feedback}      │
└──────────────┬──────────────────────────┬──────────────────┘
               │ implementation           │ implementation
               ▼                          │
┌────────────────────────────────────┐    │
│ :data  (com.android.library)       │    │
│ Room (игровое состояние, атомарно) │    │
│ DataStore (ТОЛЬКО настройки)       │    │
│ org.wordgarden.data.{persistence,  │    │
│                      settings}     │    │
└──────────────┬─────────────────────┘    │
               │ implementation           │
               ▼                          ▼
┌────────────────────────────────────────────────────────────┐
│ :core  (org.jetbrains.kotlin.jvm — чистый Kotlin/JVM)      │
│ модели · генератор уровней · правила сессии · экономика    │
│ org.wordgarden.core.{api,model,generator,session,economy}  │
│ Зависимости: kotlin-stdlib, kotlinx-coroutines-core.       │
│ НИКАКИХ зависимостей на Android, UI, Room, DataStore.      │
└────────────────────────────────────────────────────────────┘
```

Правила зависимостей (жёсткие):

1. `:core` не зависит ни от кого. Запрещены импорты `android.*`, `androidx.*`, Compose, Room.
   Контроль: ревью + при необходимости lint-правило/тест на импорты (36/42).
2. `:data` зависит только от `:core` (реализует интерфейсы из `core.api`). Не зависит от `:app`.
3. `:app` зависит от `:core` и `:data`. Единственное место сборки графа объектов (composition root).
4. Интерфейсы-порты (генератор, хранилище, кошелёк, настройки) объявляются в `core.api`
   (владелец 05), реализации — в `:data`/`:core`. UI не знает о Room/DataStore напрямую.

### Владельцы состояния

| Состояние | Владелец | Живёт в | Примечание |
| --- | --- | --- | --- |
| Правила, модели, генерация | `:core` | чистые функции/объекты | детерминированы seed'ом; состояния не хранят |
| Игровая сессия (текущий уровень, прогресс) | `:core.session` | память, создаётся из сохранения | владелец «живого» состояния — ViewModel в `:app` |
| Персистентное игровое состояние (уровень, кошелёк, награды, мета) | `:data.persistence` | Room `wordgarden.db` | единственный источник правды для экономики и прогресса |
| Настройки (звук, вибрация, UI) | `:data.settings` | DataStore `settings.preferences_pb` | отдельный файл, НЕ участвует в транзакциях экономики |
| UI-состояние экранов | `:app` ViewModel | `StateFlow` | строится из core-сессии и Flow хранилища |
|Transient-состояние ввода (жест круга) | composables | память экрана | допустимо терять при смерти процесса; критичный прогресс — в Room |

### DI: ручной, без Hilt (решение)

Выбор: **ручной DI** — `AppContainer` (ленивые синглтоны) в `Application`-классе +
`ViewModelProvider.Factory` (или `viewModelFactory { initializer { … } }` из lifecycle).

Обоснование:
- Граф мал (~8 объектов: БД, DataStore, 2–3 репозитория, генератор, словарь, фабрика сессий).
  Hilt добавил бы ещё один annotation-processor и плагин, т.е. лишнюю ось совместимости
  (Hilt ↔ AGP 9.5 built-in Kotlin ↔ KSP 2.3.15) и лишние точки отказа в CI, где мы не можем
  отлаживаться локально. Совместимость Hilt с AGP 9.5 нами не проверена — не рискуем.
- Конструкторная инъекция даёт полную тестируемость: в unit-тестах подменяем реализации
  интерфейсов `core.api` без фреймворка.
- Room уже требует KSP — это единственный необходимый процессор. Hilt удвоил бы его нагрузку.
- Переход на Hilt позже возможен через координатора без смены слоев (граф изолирован в `:app`).

Точка интеграции: `WordGardenApp : Application` создаёт `AppContainer`; `MainActivity`
получает фабрику ViewModel из контейнера. **Внимание координатору:** в таблице владения
plan.md у 07 указан только `MainActivity.kt`; файлы `WordGardenApp.kt` и `AppContainer.kt`
(корень пакета `org.wordgarden.app`) предлагаем закрепить за 07 как часть каркаса.

### Потоки

- Генерация уровня и загрузка словаря — **всегда вне главного потока**:
  `withContext(Dispatchers.Default)` во ViewModel/репозитории. Генератор имеет ограниченный
  бюджет попыток и fallback (D8), поэтому не блокирует UI даже при неудачных seed.
- Room: suspend-DAO, собственный executor Room; DataStore: IO. UI собирает `StateFlow`
  через `collectAsStateWithLifecycle()` (lifecycle-runtime-compose).
- Словарь грузится один раз при старте контейнера (classpath-ресурс `core/src/main/resources/dictionary/`,
  владелец 12), кэшируется в памяти; повторная загрузка при повороте не нужна.

## 3. Версии инструментов (проверено 2026-12-10)

| Компонент | Версия | Статус | Источник (URL) |
| --- | --- | --- | --- |
| JDK (CI и toolchain) | Temurin **21** (LTS) | проверено по матрицам | Gradle: Java 21 поддерживается с 8.5 (https://docs.gradle.org/current/userguide/compatibility.html); AGP 9.5: минимум JDK 17 (https://developer.android.com/build/releases/gradle-plugin) |
| Gradle | **9.9.4** | проверено | https://services.gradle.org/versions/current (current=true, final=true; checksum и wrapperChecksum получены, см. §7) |
| AGP | **9.5.3** | проверено | https://dl.google.com/android/maven2/com/android/tools/build/gradle/maven-metadata.xml (последний стабильный; 9.6.0-alpha08 — prerelease, не берём); таблица совместимости: https://developer.android.com/build/releases/gradle-plugin (Gradle ≥ 9.6.0, JDK ≥ 17, Build Tools 36.0.0, max API 37) |
| Kotlin / KGP | **2.5.0** | проверено (с оговоркой) | https://repo1.maven.org/maven2/org/jetbrains/kotlin/kotlin-gradle-plugin/maven-metadata.xml (latest=2.5.0). Оговорка: Gradle 9.9.4 официально тестировался с Kotlin до 2.5.0-Beta1 (матрица Gradle); таблица https://developer.android.com/build/kotlin-support пока перечисляет версии до 2.4. Резерв: **2.4.21** (есть в обоих metadata; встроен в Gradle 9.9.x) |
| Compose compiler plugin | **2.5.0** (`org.jetbrains.kotlin.plugin.compose`) | проверено | https://repo1.maven.org/maven2/org/jetbrains/kotlin/plugin/compose/org.jetbrains.kotlin.plugin.compose.gradle.plugin/maven-metadata.xml (версия = версии Kotlin, поставляется с Kotlin 2.x) |
| KSP | **2.3.15** | проверено | https://repo1.maven.org/maven2/com/google/devtools/ksp/symbol-processing-gradle-plugin/maven-metadata.xml; https://github.com/google/ksp/releases/tag/2.3.15 (минимум Gradle 8.13+, KGP 2.2.10+; с 2.3.0 версии KSP НЕ привязаны к версии Kotlin — подтверждено https://developer.android.com/build/migrate-to-built-in-kotlin) |
| Compose BOM | **2026.12.00** | проверено | https://dl.google.com/android/maven2/androidx/compose/compose-bom/maven-metadata.xml; https://developer.android.com/develop/ui/compose/bom/bom-mapping (ui/foundation/animation/material 1.13.1, material3 1.5.0) |
| Room (runtime, compiler, gradle-plugin) | **2.8.5** | проверено | https://dl.google.com/android/maven2/androidx/room/room-runtime/maven-metadata.xml ; …/room-compiler/maven-metadata.xml ; …/room-gradle-plugin/maven-metadata.xml |
| DataStore preferences | **1.3.0** | проверено | https://dl.google.com/android/maven2/androidx/datastore/datastore-preferences/maven-metadata.xml |
| Lifecycle (viewmodel-compose, runtime-compose, viewmodel-ktx) | **2.11.1** | проверено | https://dl.google.com/android/maven2/androidx/lifecycle/lifecycle-viewmodel-compose/maven-metadata.xml ; …/lifecycle-runtime-compose/maven-metadata.xml (2.12.0-alpha07 — prerelease) |
| Activity Compose | **1.13.0** | проверено | https://dl.google.com/android/maven2/androidx/activity/activity-compose/maven-metadata.xml (1.14.0-alpha03 — prerelease) |
| Navigation Compose | **2.10.2** | проверено | https://dl.google.com/android/maven2/androidx/navigation/navigation-compose/maven-metadata.xml |
| kotlinx-coroutines (core, android, test) | **1.11.0** | проверено (core, test) | https://repo1.maven.org/maven2/org/jetbrains/kotlinx/kotlinx-coroutines-core/maven-metadata.xml ; …/kotlinx-coroutines-test/maven-metadata.xml (артефакты публикуются синхронно; -android той же версии — стандартная практика, отдельный metadata не открывали) |
| JUnit | **4.13.2** | проверено | https://repo1.maven.org/maven2/junit/junit/maven-metadata.xml |
| Robolectric | **4.18.1** | проверено | https://repo1.maven.org/maven2/org/robolectric/robolectric/maven-metadata.xml; https://github.com/robolectric/robolectric/releases/tag/robolectric-4.18 (минимальный поддерживаемый SDK — 24; native resources на SDK 36+; 4.19-beta-1 — prerelease, не берём) |
| androidx.test:core | **1.7.0** | проверено | https://dl.google.com/android/maven2/androidx/test/core/maven-metadata.xml |
| Espresso / ext:junit (опциональные инструментальные) | **3.7.0 / 1.3.0** | проверено (наличие) | https://dl.google.com/android/maven2/androidx/test/espresso/espresso-core/maven-metadata.xml ; https://dl.google.com/android/maven2/androidx/test/ext/junit/maven-metadata.xml (androidx.test:runner не проверяли — проверить при включении эмулятор-job) |

Сводка совместимости (сверено по таблицам):
- AGP 9.5.3 ↔ Gradle: минимум 9.6.0 → 9.9.4 ✓ (Gradle 9.9.4 тестировался с AGP 9.0–9.5.0-alpha10;
  9.5.3 — патч той же линейки, риск минимален, финальное подтверждение — первый прогон CI).
- AGP 9.5.3 ↔ JDK: минимум 17 → 21 ✓. Gradle 9.9.4 ↔ Java 21 ✓ (диапазон 17–27).
- AGP 9.0–9.5 ↔ KGP: runtime-зависимость на KGP 2.2.10 (минимум и default). Объявление
  `org.jetbrains.kotlin.plugin.compose` / `org.jetbrains.kotlin.jvm` версии 2.5.0 в корневом
  `plugins {}` автоматически выравнивает KGP до 2.5.0 (официально описано в
  https://developer.android.com/build/migrate-to-built-in-kotlin, раздел «Choose a KGP version»).
- KSP 2.3.15 ↔ KGP ≥ 2.2.10 ✓, ↔ Gradle ≥ 8.13 ✓, ↔ AGP ≥ 8.12 ✓ (release notes 2.3.12/2.3.15).
- Kotlin 2.5.0 ↔ AGP: таблица kotlin-support требует для Kotlin 2.4 AGP ≥ 8.5.2; 9.5.3 заведомо
  выше. Строка для 2.5 в таблице ещё не опубликована — помечено как оговорка выше.
- Compose BOM 2026.12.00 ↔ Kotlin 2.5.0: компилятор Compose поставляется с Kotlin; runtime 1.13.1
  совместим с более новым компилятором. Явной таблицы «BOM ↔ минимальный Kotlin» в источниках нет —
  подтвердится первым прогоном CI (резерв: Kotlin 2.4.21).
- Robolectric 4.18.1 ↔ SDK 36 ✓, ↔ minSdk 24 ✓ (4.18 удалил поддержку SDK 23, минимум — 24),
  ↔ JDK 21 ✓ (native runtime, Linux x86_64/arm64).

**Правило для всех агентов:** версии берутся только из этого списка (или обновляются через
координатора с новой проверкой источника). Выдуманные версии/контрольные суммы запрещены.

## 4. SDK, applicationId, идентификаторы

| Параметр | Значение | Обоснование |
| --- | --- | --- |
| compileSdk | **36** | AGP 9.5 поддерживает до API 37, но стабильный Robolectric 4.18.1 уверенно покрывает SDK 36 (поддержка 37 — только в 4.19-beta-1). 36 — консервативный проверенный выбор; обновление до 37 — после выхода стабильного Robolectric с его поддержкой |
| targetSdk | **36** | Android 16; распространение через GitHub Releases, требования Play не применяются. Явно задаём (в AGP 9 default targetSdk = compileSdk). UI: edge-to-edge обязателен с API 35+ — учесть в 26/32 (инсеты) |
| minSdk | **24** | паритет со старой версией; покрывает подавляющее большинство устройств; нативный multidex (≥21); ровно минимум Robolectric 4.18 и текущих AndroidX. Compose/DataStore/Room работают на 24 |
| applicationId | **`org.wordgarden.app`** | ОТЛИЧАЕТСЯ от старого `org.wordgarden.game` → новый APK устанавливается рядом со старым без конфликта (решение 04, зафиксировать в decisions.md через координатора) |
| namespace :app | `org.wordgarden.app` | совпадает с applicationId |
| namespace :data | `org.wordgarden.data` | AGP 9 по умолчанию требует уникальные пакеты библиотек (`android.uniquePackageNames=true`) |
| namespace :core | `org.wordgarden.core` | чистый JVM-модуль, пакет = корень домена |
| Build Tools | 36.0.0 | default AGP 9.5, явно не задаём |
| versionCode / versionName | 1 / «0.1.0» | старт новой нативной линейки; дальше — 44/48 |

Замечание по java.time: на minSdk 24 `java.time` доступен только с API 26. В `:core` время —
через инъекцию `Clock`/`kotlin.time`; в UI не использовать `java.time` без core library
desugaring. Desugaring пока не включаем (лишняя зависимость; при необходимости — через
координатора с проверкой версии desugar_jdk_libs).

## 5. Специфика AGP 9 для каркаса (обязательно для 07)

Проверено по https://developer.android.com/build/releases/past-releases/agp-9-0-0-release-notes.md.txt
и https://developer.android.com/build/migrate-to-built-in-kotlin:

1. **Built-in Kotlin включён по умолчанию.** В `:app` и `:data` НЕ применять
   `org.jetbrains.kotlin.android` — он несовместим с новым DSL AGP 9. Kotlin компилируется
   самим AGP. Плагин `org.jetbrains.kotlin.jvm` применяется только в `:core`.
2. **Версия KGP:** объявить в корневом `plugins {}` (apply false)
   `org.jetbrains.kotlin.plugin.compose` 2.5.0 и `org.jetbrains.kotlin.jvm` 2.5.0 —
   Gradle выровняет KGP до 2.5.0 для built-in Kotlin (официальный механизм). Отдельный
   `buildscript.classpath` не нужен.
3. **Compose:** в `:app` применить `org.jetbrains.kotlin.plugin.compose`,
   `android.buildFeatures.compose = true`, зависимости через BOM 2026.12.00 (без версий у артефактов).
4. **kapt несовместим с built-in Kotlin.** Room — только через KSP 2.3.15 (`com.google.devtools.ksp`).
5. **kotlinOptions → `kotlin { compilerOptions { … } }`.** jvmTarget для Android-модулей по
   умолчанию равен `android.compileOptions.targetCompatibility` — задаём Java 17 source/target
   и Kotlin jvmTarget 17 единообразно во всех модулях (Gradle работает на JDK 21).
6. Новые default'ы AGP 9, которые принимаем: `android.newDsl=true`, `android.useAndroidx=true`,
   `android.uniquePackageNames=true`, unit-тесты только для debug (`testDebugUnitTest` — ровно
   задачи из плана). Legacy variant API (`applicationVariants` и т.п.) не использовать.
7. `gradle.properties` (рекомендация): `org.gradle.jvmargs=-Xmx4g -Dfile.encoding=UTF-8`,
   `org.gradle.parallel=true`, `org.gradle.caching=true`,
   `org.gradle.configuration-cache=true` (AGP 9.5 и KSP 2.3.15 поддерживают; если какой-то
   плагин сломает configuration cache — 07 фиксирует проблему и временно отключает через координатора),
   `android.useAndroidx=true`, `kotlin.code.style=official`.
8. Версии и плагины — в `gradle/libs.versions.toml` (version catalog, владелец 07), значения из §3.

## 6. Границы данных: Room, DataStore, версии

### Room (`data.persistence`, владелец 09)

- Одна БД `wordgarden.db`, версия схемы = `@Database(version = N)`, старт N=1.
  Экспорт схем: `androidx.room` gradle-plugin 2.8.5 + KSP-аргумент `room.schemaLocation`
  → каталог `data/schemas/` (коммитится; миграции тестируются 38).
- Сущности (имена/поля уточняет 05 в контрактах, состав фиксирован брифом D9):
  - `LevelInstance` — instanceId (PK), levelNumber, seed, generatorVersion, dictionaryVersion,
    сетка (снапшот), прогресс открытых букв, статус. **Сетка хранится снапшотом в экземпляре**,
    поэтому обновление словаря не ломает уже начатый уровень.
  - `Wallet` — единственная строка: coins, hints (CHECK ≥ 0).
  - `RewardRecord` — instanceId (PK/unique), факт выдачи награды (идемпотентность).
  - `SaveMeta` — версия схемы сохранения, текущий instanceId, версии словаря/генератора.
- **Транзакционные границы (все — `@Transaction` в DAO, один вызов = одна транзакция):**
  1. `completeLevelAndAdvance(...)`: завершение уровня + запись RewardRecord (если ещё не выдана)
     + начисление награды в Wallet + создание следующего LevelInstance + обновление SaveMeta.
     Атомарно; повторный вызов для того же instanceId не выдаёт награду повторно (unique PK).
  2. `applyWordProgress(...)`: открытие букв/прогресс слова текущего экземпляра.
  3. `grantFreeCoins(+50)` / `grantFreeHint(+1)`: мгновенное начисление по кнопкам (D6),
     независимо от наград за прохождение; одна транзакция на операцию.
  4. `spendHint(...)`: списание подсказки + открытие одной буквы, только если есть закрытая
     буква; иначе — никакого списания (D7). Проверка и списание — внутри одной транзакции.
  5. `loadCurrentGame()`: согласованное чтение SaveMeta + LevelInstance + Wallet при старте.
- Инвариант: балансы ≥ 0 обеспечивается и SQL-ограничением, и правилами `core.economy`
  (двойная защита; тесты 22/36/38).
- Экономика НИКОГДА не хранится в DataStore и не зависит от настроек.

### DataStore (`data.settings`, владелец 10)

- Только настройки: звук, вибрация, параметры UI. Файл `settings.preferences_pb`,
  единственный экземпляр DataStore на процесс (синглтон в контейнере).
- Настройки не участвуют в транзакциях Room; кросс-хранилищных транзакций нет и не требуется.
- Чтение — `Flow<Settings>`; запись — suspend `edit`. Потеря настроек не влияет на прогресс.

### Версионирование в сохранении (D9)

Сохранение содержит: версию схемы (Room version + SaveMeta), seed, instanceId уровня,
generatorVersion, dictionaryVersion, сетку/прогресс, балансы, флаг выдачи награды.
Генератор принимает (seed, levelNumber, dictionaryVersion) и воспроизводим (D8);
версии генератора/словаря — константы в `:core`, словарь несёт собственную версию/хэш (12).

## 7. Gradle Wrapper без локального Gradle (процедура для 07)

Локально нет Gradle/JDK, поэтому wrapper берётся из официального репозитория gradle/gradle
по тегу версии и сверяется с контрольной суммой, опубликованной services.gradle.org.
**Процедура проверена 04 локально 2026-12-10: jar скачан, SHA-256 совпал.**

1. Скачать (сеть доступна, JDK не нужен):
   - `https://raw.githubusercontent.com/gradle/gradle/v9.9.4/gradle/wrapper/gradle-wrapper.jar`
     → `gradle/wrapper/gradle-wrapper.jar`
   - `https://raw.githubusercontent.com/gradle/gradle/v9.9.4/gradlew` → `gradlew`
   - `https://raw.githubusercontent.com/gradle/gradle/v9.9.4/gradlew.bat` → `gradlew.bat`
   (все три URL проверены: HTTP 200; jar скачан и хэширован).
2. Сверить SHA-256 jar с официальным `wrapperChecksum`:
   - эталон: `621008afc4f5d59357fcf06ffa644dd5aade5e091bdc363742710445f73cdaf8`
   - источники эталона: https://services.gradle.org/versions/current (поле wrapperChecksum)
     и https://services.gradle.org/distributions/gradle-9.9.4-wrapper.jar.sha256 (оба получены,
     значения идентичны).
   - локальная проверка 04: `Get-FileHash gradle-wrapper.jar -Algorithm SHA256` →
     `621008afc4f5d59357fcf06ffa644dd5aade5e091bdc363742710445f73cdaf8` — **совпадает**.
   - При несовпадении — STOP, не коммитить, сообщить координатору.
3. Создать `gradle/wrapper/gradle-wrapper.properties`:
   ```properties
   distributionBase=GRADLE_USER_HOME
   distributionPath=wrapper/dists
   distributionUrl=https\://services.gradle.org/distributions/gradle-9.9.4-bin.zip
   distributionSha256Sum=b2e9488498a2495d12f499d55c9a16fc48b1961ef051d384e13276e333de9f9b
   networkTimeout=10000
   validateDistributionUrl=true
   zipStoreBase=GRADLE_USER_HOME
   zipStorePath=wrapper/dists
   ```
   Эталон checksum дистрибутива: https://services.gradle.org/distributions/gradle-9.9.4-bin.zip.sha256
   (получен 2026-12-10, совпадает с полем checksum в versions/current).
   `distributionSha256Sum` заставляет wrapper проверить дистрибутив при первой загрузке в CI.
4. Исполняемый бит: `git update-index --chmod=+x gradlew` (Windows-машина не выставляет бит).
5. Первый прогон CI скачает дистрибутив Gradle 9.9.4 и проверит его checksum; локальный
   запуск `gradlew` на машине пользователя невозможен (JRE 1.8) и не требуется.

## 8. Карта каталогов (согласована с таблицей владения plan.md)

```
word-garden/
├── settings.gradle.kts                  07  (include :core :data :app; repos google/mavenCentral/gradlePluginPortal)
├── build.gradle.kts                     07  (plugins apply false: AGP 9.5.3, kotlin.jvm 2.5.0, compose 2.5.0, KSP 2.3.15, room 2.8.5)
├── gradle.properties                    07  (§5.7)
├── gradle/libs.versions.toml            07  (все версии из §3)
├── gradle/wrapper/gradle-wrapper.jar    07  (§7, checksum сверен)
├── gradle/wrapper/gradle-wrapper.properties  07
├── gradlew, gradlew.bat                 07
├── .gitignore                           07
├── .github/workflows/ci.yml             07 черновик → 43 финал (§10)
├── core/                                чистый Kotlin/JVM
│   ├── build.gradle.kts                 07  (kotlin.jvm; coroutines-core; junit)
│   └── src/
│       ├── main/kotlin/org/wordgarden/core/
│       │   ├── api/                     05  (интерфейсы: генератор, сессия, кошелёк, хранилище, настройки)
│       │   ├── model/                   08
│       │   ├── generator/               13 index/ · 14 pools/ · 15 layout/ · 16 validation/ · 17 progression/ · 18 difficulty/
│       │   ├── session/                 19 · 20 words/
│       │   └── economy/                 21 rewards/ · 22 wallet/ · 23 hints/ · 24 buttons/ (+ единый конфиг экономики, D5)
│       ├── main/resources/dictionary/   12  (упакованный словарь + версия/хэш + атрибуция)
│       └── test/kotlin/org/wordgarden/core/…  владельцы + 36/37
├── data/                                Android-библиотека
│   ├── build.gradle.kts                 07  (com.android.library + built-in Kotlin; KSP; Room; DataStore)
│   ├── schemas/                         09  (экспорт схем Room)
│   └── src/
│       ├── main/kotlin/org/wordgarden/data/
│       │   ├── persistence/             09  (Room: entities, DAO @Transaction, репозитории core.api)
│       │   └── settings/                10  (DataStore: только настройки)
│       └── test/kotlin/org/wordgarden/data/…  09/10/38 (Robolectric)
├── app/                                 Compose-приложение
│   ├── build.gradle.kts                 07  (com.android.application + built-in Kotlin + compose plugin; BOM)
│   └── src/
│       ├── main/AndroidManifest.xml     07  (Application: WordGardenApp; MainActivity; без лишних разрешений)
│       ├── main/kotlin/org/wordgarden/app/
│       │   ├── MainActivity.kt          07
│       │   ├── WordGardenApp.kt, AppContainer.kt  07 (предложение, закрепить за 07 — §2)
│       │   ├── ui/                      26 theme/ · 27 crossword/ · 28 wheel/ · 29 hud/ · 30 complete/ · 31 onboarding/ · 24 resources/
│       │   ├── navigation/              25
│       │   ├── lifecycle/               35
│       │   └── feedback/                34
│       ├── main/res/values/, values-ru/ 33  (строки)
│       ├── main/res/raw/                34  (собственные/CC0 звуки)
│       └── test/kotlin/org/wordgarden/app/…  39 и владельцы (Robolectric + Compose test)
├── tools/dictionary/                    11 sources/ · 12 пайплайн (Node 24, запускается локально)
└── docs/                                architecture.md (04), contracts.md (05), отчёты docs/reports/<agent>.md
```

ViewModel экранов живут рядом с фичами в `app/…/ui/<feature>/` (владельцы фич), получают
зависимости через фабрику из `AppContainer`. Навигация: один `NavHost`
(game ↔ settings ↔ служебные экраны), состояние игры переживает навигацию благодаря Room.

## 9. Восстановление процесса и тестируемость

### Восстановление (35-lifecycle, опирается на этот контракт)

- Источники правды: Room (прогресс/экономика) и DataStore (настройки). ViewModel — производное.
- Холодный старт / смерть процесса: `loadCurrentGame()` (одна транзакция чтения) →
  core-сессия восстанавливается из снапшота сетки и прогресса → UI продолжает с того же места.
  Незавершённый жест круга не сохраняется (допустимо, прогресс слова фиксируется по завершении ввода).
- Поворот: ViewModel переживает конфигурационные изменения; генерация не перезапускается
  (результат кэшируется в сессии/ViewModel; детерминизм seed позволяет повторно получить тот же уровень).
- Фон/возврат: повторная синхронизация не нужна — запись в Room выполняется по каждому
  значимому событию (прогресс слова, награда, кнопки ресурсов, подсказка).
- Обновление словаря: начатый уровень продолжает работать со снапшотом; новые уровни
  генерируются с новой dictionaryVersion (D9).

### Тестируемость по слоям

| Слой | Инструменты | Что проверяем |
| --- | --- | --- |
| `:core` | JUnit 4.13.2, kotlinx-coroutines-test 1.11.0, чистый JVM (без Robolectric) | детерминизм генератора (seed), бюджет попыток/fallback, связность/решаемость, 500+ уровней без зависаний (37), идемпотентность наград, балансы ≥ 0, подсказка без списания «в пустоту» |
| `:data` | Robolectric 4.18.1 (`@Config(sdk = [36])`, гранично `[24]`), androidx.test:core 1.7.0, Room in-memory | атомарность `completeLevelAndAdvance`, миграции схем (38), однократность награды после «смерти процесса», раздельность настроек и экономики |
| `:app` | Robolectric + Compose ui-test-junit4 (из BOM), `testOptions.unitTests.isIncludeAndroidResources = true`, coroutines-test (Dispatchers.setMain) | сценарии UI (39): обучение, ввод слова жестом/альтернативно, кнопки ресурсов, подсказка, завершение уровня, навигация, восстановление (35) |

- Все интерфейсы `core.api` позволяют подменять хранилище/генератор фейками в unit-тестах
  без Android; ручной DI (§2) делает это тривиальным.
- Инструментальные тесты на эмуляторе — опционально (§10), не блокируют основной цикл.

## 10. Стратегия CI (без локального SDK)

Основной job — `ubuntu-latest` (образ GitHub runners содержит предустановленный Android SDK;
недостающие platform/build-tools AGP доустанавливает автоматически при принятых лицензиях —
на образе runners лицензии приняты; если автоустановка не сработает, 43 добавляет явный
шаг установки SDK — это точка проверки первого прогона).

Эскиз workflow (черновик 07, финал 43; все actions — pinned SHA, получены 04 через
`git ls-remote` официальных репозиториев 2026-12-10; для аннотированных тегов указан
разыменованный коммит `^{}`):

```yaml
name: CI
on:
  push: { branches: [main] }
  pull_request:
permissions: { contents: read }
concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }
jobs:
  build-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803        # v6.1.0
      - uses: actions/setup-java@b6effb05e454b25005698d916606bdc6ffcbf961     # v5.7.0
        with: { distribution: temurin, java-version: '21' }
      - uses: gradle/actions/setup-gradle@0723195856401067f7a2779048b490ace7a47d7c  # v5.0.2
        # кэширует дистрибутив wrapper, зависимости и build cache Gradle
      - run: ./gradlew :core:test :data:testDebugUnitTest :app:testDebugUnitTest :app:assembleDebug --stacktrace
      - uses: actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f # v6.0.0
        with: { name: word-garden-debug-apk, path: app/build/outputs/apk/debug/app-debug.apk }
```

Замечания:
- `gradle/actions/setup-gradle` v5 сам настраивает кэширование Gradle (дистрибутивы,
  зависимости, build cache) — отдельный actions/cache не нужен.
- Задачи ровно по плану: `:core:test`, `:data:testDebugUnitTest`, `:app:testDebugUnitTest`,
  `assembleDebug`. AGP 9 по умолчанию создаёт unit-тесты только для debug — имена совпадают.
- Robolectric скачивает android-all jar при первом прогоне; кэш Gradle это покрывает.
- Секреты в workflow не используются; release-подпись — отдельный этап 45 (GitHub Secrets).
- Опциональный эмулятор-job (`reactivecircus/android-emulator-runner@e93c997dcab69054e999e3924af3d21c4a736e13`,
  v2.9.0, SHA разыменован): **рекомендуем отложить до этапов 7–8** и включать по
  `workflow_dispatch`/расписанию, не в PR-гейт. Причины: время прогона (эмулятор + холодный
  старт), флейки, отсутствие локальной отладки; основной объём проверок закрывают
  JVM/Robolectric-тесты. Реальные устройства — чек-лист пользователя (plan.md).
  При включении: KVM на ubuntu-latest доступен, api-level 36, x86_64; версии
  espresso/ext:junit уже проверены (§3), runner — проверить дополнительно.

## 11. Точки интеграции и передача

- **Координатору:** утвердить applicationId `org.wordgarden.app` (§4), закрепить за 07
  `WordGardenApp.kt`/`AppContainer.kt` (§2), зафиксировать выбранные версии в decisions.md.
  Открытые риски (§12) принять как «подтверждается первым зелёным CI».
- **05-domain-contracts:** интерфейсы в `core.api` проектировать под слои §2 и транзакционные
  границы §6 (метод `completeLevelAndAdvance` — один атомарный вызов; настройки — отдельный
  порт `Flow`/suspend, без общих транзакций с экономикой). В контракты включить поля
  версионирования (seed, instanceId, generatorVersion, dictionaryVersion, schemaVersion).
  Генератор — suspend или blocking-функция, вызываемая вне main (решение 05, ограничение §2).
- **07-android-bootstrap:** каркас по §5–§8 и §10; wrapper-процедура §7 уже проверена —
  контрольные суммы брать из этого документа, не выдумывать. Первый зелёный прогон CI —
  критерий готовности каркаса. Version catalog — из §3.
- **09/10:** границы Room/DataStore (§6) обязательны; миграции и атомарность — тесты 38.
- **12–18:** словарь — classpath-ресурс `:core`; генератор детерминирован, бюджет попыток и
  fallback обязательны; вызов только вне главного потока.
- **36–39:** тестовый стек §9; версии Robolectric/JUnit/coroutines-test зафиксированы.
- **43-github-ci:** эскиз §10 за основу; pinned SHA обновлять только с перепроверкой через
  `git ls-remote` официальных репозиториев.

## 12. Журнал проверок и ограничения

Реально выполнено 2026-12-10 (все URL открывались через webfetch, кроме отмеченных):

1. `services.gradle.org/versions/current` — Gradle 9.9.4, final/current, checksum и
   wrapperChecksum получены; оба `.sha256`-URL дополнительно скачаны и совпали с JSON.
2. `developer.android.com/build/releases/gradle-plugin` — AGP 9.5: Gradle ≥ 9.6.0, JDK ≥ 17,
   Build Tools 36.0.0, max API 37.
3. `dl.google.com/.../com/android/tools/build/gradle/maven-metadata.xml` — стабильный AGP 9.5.3.
4. `repo1.maven.org/.../kotlin-gradle-plugin/maven-metadata.xml` — Kotlin 2.5.0;
   compose-plugin-marker — 2.5.0.
5. `developer.android.com/develop/ui/compose/bom/bom-mapping` + compose-bom metadata —
   BOM 2026.12.00 → compose 1.13.1 / material3 1.5.0.
6. `docs.gradle.org/current/userguide/compatibility.html` (версия 9.9.4) — Java 17–27,
   Kotlin тестирован до 2.5.0-Beta1, AGP тестирован 9.0–9.5.0-alpha10.
7. Metadata Google Maven: room-runtime/room-compiler/room-gradle-plugin 2.8.5;
   datastore-preferences 1.3.0; lifecycle-viewmodel-compose/runtime-compose 2.11.1;
   activity-compose 1.13.0; navigation-compose 2.10.2; androidx.test:core 1.7.0;
   espresso-core 3.7.0; androidx.test.ext:junit 1.3.0.
8. Metadata Maven Central: kotlinx-coroutines-core/test 1.11.0; junit 4.13.2;
   robolectric 4.18.1 (стабильный); KSP 2.3.15.
9. GitHub releases (api.github.com): KSP 2.3.15 (минимум Gradle 8.13+/KGP 2.2.10+),
   Robolectric 4.18/4.18.1 (min SDK 24, SDK 36+ native resources).
10. `developer.android.com/build/releases/past-releases/agp-9-0-0-release-notes.md.txt` и
    `developer.android.com/build/migrate-to-built-in-kotlin` — built-in Kotlin, KGP alignment,
    kapt несовместим, новые default'ы AGP 9.
11. `developer.android.com/build/kotlin-support` — минимумы AGP/R8 для Kotlin (таблица до 2.4).
12. **Локально (shell):** скачан gradle-wrapper.jar из gradle/gradle tag v9.9.4, SHA-256
    совпал с официальным wrapperChecksum; HEAD-проверка gradlew/gradlew.bat/wrapper.properties
    в том же теге — 200. `git ls-remote` официальных репозиториев actions — получены SHA
    тегов (с разыменованием аннотированных).

Не проверено / ограничения (честно):

- Локальная компиляция/тесты не выполнялись (запрет toolchain, D2). Финальное подтверждение
  совместимости всего набора — первый зелёный прогон CI каркаса (07).
- Gradle 9.9.4 официально тестировался с Kotlin до 2.5.0-Beta1 и AGP до 9.5.0-alpha10;
  Kotlin 2.5.0 final и AGP 9.5.3 — в тех же линейках, риск низкий. Резервный план:
  Kotlin 2.4.21 (проверен в metadata) без смены остальных версий.
- Таблица kotlin-support не содержит строки Kotlin 2.5; явной таблицы «Compose BOM ↔
  минимальный Kotlin» нет. Совместимость BOM 2026.12.00 ↔ Kotlin 2.5.0 выведена из модели
  поставки compose-компилятора и подтвердится CI.
- Поддержка SDK 37 в стабильном Robolectric не подтверждена (только 4.19-beta-1) — поэтому
  compileSdk/targetSdk 36.
- androidx.test:runner и полная связка эмулятор-job не проверялись (job опциональный, отложен).
- kotlinx-coroutines-android отдельно не открывали (публикуется синхронно с core/test 1.11.0).
- Наличие Android SDK на актуальном образе ubuntu-latest и автоустановка компонентов AGP —
  проверяется первым прогоном CI; при сбое 43 добавляет явный шаг установки SDK.
