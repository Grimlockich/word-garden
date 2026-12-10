// :core — чистый Kotlin/JVM: модели, генератор уровней, правила сессии, экономика.
// docs/architecture.md §2: НИКАКИХ зависимостей на Android, UI, Compose, Room, DataStore.
// Владелец build-файла — 07-android-bootstrap; исходники — 05/08/13–24.

import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.kotlin.jvm)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(libs.kotlin.stdlib)
    implementation(libs.kotlinx.coroutines.core)

    testImplementation(libs.junit)
    // Тестовый стек :core (§9): coroutines-test для suspend-генератора и сессий (36/37).
    testImplementation(libs.kotlinx.coroutines.test)
}
