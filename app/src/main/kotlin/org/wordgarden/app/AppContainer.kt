package org.wordgarden.app

import android.content.Context

/**
 * Неизменяемая информация о приложении. Чистый Kotlin — используется в smoke-тесте
 * [BootstrapTest] без Android-зависимостей.
 *
 * Значения синхронизированы с `defaultConfig` в `app/build.gradle.kts`
 * (applicationId/versionName, docs/architecture.md §4). При изменении версии
 * обновлять оба места (44-apk-build / 48-release-checklist).
 */
data class AppInfo(
    val name: String = APP_NAME,
    val versionName: String = APP_VERSION_NAME,
) {
    companion object {
        const val APP_NAME: String = "Word Garden"
        const val APP_VERSION_NAME: String = "0.1.0"
    }
}

/**
 * Composition root ручного DI (docs/architecture.md §2): ленивые синглтоны,
 * создаваемые один раз на процесс; UI получает зависимости через
 * `ViewModelProvider.Factory`, а не создаёт их сам.
 *
 * Каркас намеренно минимален и НЕ ссылается на порты `core.api`
 * (контракты 05 войдут в репозиторий отдельным коммитом). Контейнер будет расширен
 * на этапах интеграции, без смены слоёв:
 * - 09-persistence: Room `wordgarden.db` + репозитории игрового состояния;
 * - 10-settings: DataStore `settings.preferences_pb` (только настройки);
 * - 12–18: словарь (classpath-ресурс :core) и генератор уровней;
 * - 19/49: фабрика игровых сессий и фабрика ViewModel для экранов.
 *
 * @param appContext applicationContext — будет использован при создании Room/DataStore
 *   и загрузке словаря (задел для 09/10/12; сейчас намеренно не используется).
 */
@Suppress("unused") // appContext — задел для этапов 09/10/12, см. KDoc.
class AppContainer(private val appContext: Context) {

    /** Информация о приложении для служебных экранов и smoke-тестов. */
    val appInfo: AppInfo by lazy { AppInfo() }

    // Ленивые синглтоны следующих этапов (БД, DataStore, репозитории, генератор,
    // фабрика сессий) добавляются сюда по мере интеграции (49-integration).
}
