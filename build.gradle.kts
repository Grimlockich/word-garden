// Word Garden — корневой build-файл (владелец 07-android-bootstrap).
// Объявление kotlin.jvm / kotlin.plugin.compose 2.5.0 (apply false) выравнивает KGP
// до 2.5.0 для built-in Kotlin в :app/:data — официальный механизм AGP 9
// (docs/architecture.md §5.2; kotlin-android в Android-модулях НЕ применяется).
// Все версии — gradle/libs.versions.toml (источник: architecture.md §3, D17).

plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.kotlin.jvm) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.ksp) apply false
    alias(libs.plugins.room) apply false
}
