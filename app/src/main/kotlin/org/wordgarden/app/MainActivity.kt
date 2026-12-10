package org.wordgarden.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Единственная activity каркаса (07-android-bootstrap). Показывает минимальный
 * экран-заглушку в собственной «садовой» палитре; игровую навигацию и экраны
 * добавят 25-navigation и владельцы фич (этап 6). Зависимостей на core.api нет —
 * каркас самодостаточен до первого интеграционного коммита.
 */
class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // Демонстрация пути ручного DI: Application -> AppContainer -> экран.
        val appInfo = (application as WordGardenApp).container.appInfo
        setContent {
            BootstrapScreen(appName = appInfo.name, versionName = appInfo.versionName)
        }
    }
}

// Собственная палитра каркаса: тёмная зелень сада, лист и тёплый кремовый.
// Финальную тему создаст 26-visual-design (ui/theme).
private val GardenGreen = Color(0xFF1E3D2F)
private val LeafGreen = Color(0xFF9CC5A1)
private val Cream = Color(0xFFF4EBD0)

@Composable
internal fun BootstrapScreen(
    appName: String = AppInfo.APP_NAME,
    versionName: String = AppInfo.APP_VERSION_NAME,
    modifier: Modifier = Modifier,
) {
    Surface(modifier = modifier.fillMaxSize(), color = GardenGreen) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                text = appName,
                color = Cream,
                fontSize = 36.sp,
                fontWeight = FontWeight.Bold,
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "Сад слов · v$versionName",
                color = LeafGreen,
                fontSize = 16.sp,
            )
            Spacer(modifier = Modifier.height(24.dp))
            Text(
                text = "Каркас приложения готов.\nЗдесь скоро вырастет сад кроссвордов.",
                color = Cream.copy(alpha = 0.85f),
                fontSize = 14.sp,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun BootstrapScreenPreview() {
    BootstrapScreen()
}
