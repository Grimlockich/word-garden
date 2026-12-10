package org.wordgarden.app

import android.app.Application

/**
 * Application-класс Word Garden: создаёт [AppContainer] — единственную точку сборки
 * графа объектов (ручной DI, docs/architecture.md §2). Контейнер живёт ровно один
 * экземпляр на процесс; ViewModel экранов получают зависимости из него.
 */
class WordGardenApp : Application() {

    /** Контейнер зависимостей; инициализируется до создания первой activity. */
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(applicationContext)
    }
}
