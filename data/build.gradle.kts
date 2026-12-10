// :data — Android-библиотека: Room (игровое состояние, атомарно) + DataStore (ТОЛЬКО настройки).
// docs/architecture.md §5–§6: built-in Kotlin AGP 9 (kotlin-android НЕ применять),
// Room только через KSP (kapt несовместим с built-in Kotlin).
// Владелец build-файла — 07-android-bootstrap; исходники — 09-persistence / 10-settings.

import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.ksp)
    alias(libs.plugins.room)
}

android {
    namespace = "org.wordgarden.data"
    compileSdk = 36

    defaultConfig {
        minSdk = 24
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests {
            // Robolectric-тесты persistence/settings (09/10/38): ресурсы/ассеты схем Room.
            isIncludeAndroidResources = true
        }
    }

    sourceSets {
        // Экспортированные схемы Room как test-ассеты для MigrationTestHelper (38, F-11).
        // Каталог data/schemas создаётся при первом экспорте (09); до этого srcDir пуст.
        getByName("test") {
            assets.srcDir("schemas")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

// Экспорт схем Room в data/schemas (каталог коммитится; миграции тестирует 38).
// Gradle-плагин Room задаёт per-variant каталоги внутри schemas; KSP-аргумент —
// базовое расположение по architecture.md §6.
room {
    schemaDirectory("$projectDir/schemas")
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    implementation(project(":core"))

    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)

    implementation(libs.androidx.datastore.preferences)
    implementation(libs.kotlinx.coroutines.android)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.kotlinx.coroutines.test)
    // MigrationTestHelper для миграционных тестов (38-persistence-tests, ревью F-11).
    testImplementation(libs.androidx.room.testing)
}
