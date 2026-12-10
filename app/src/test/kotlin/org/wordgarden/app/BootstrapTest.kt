package org.wordgarden.app

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Smoke-тест каркаса (07-android-bootstrap): чистый JVM, без Android-зависимостей
 * и Robolectric. Даёт :app:testDebugUnitTest реальный исполняемый тест уже в
 * первом коммите. Значения сверяются с defaultConfig в app/build.gradle.kts
 * (docs/architecture.md §4).
 */
class BootstrapTest {

    @Test
    fun appNameIsWordGarden() {
        assertEquals("Word Garden", AppInfo.APP_NAME)
    }

    @Test
    fun versionNameMatchesDeclaredVersion() {
        assertEquals("0.1.0", AppInfo.APP_VERSION_NAME)
    }

    @Test
    fun appInfoDefaultsUseConstants() {
        val info = AppInfo()
        assertEquals(AppInfo.APP_NAME, info.name)
        assertEquals(AppInfo.APP_VERSION_NAME, info.versionName)
    }
}
