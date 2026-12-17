package com.rodass.messenger

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Send
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.net.HttpURLConnection
import java.net.URL

private val Navy = Color(0xFF101B2A)
private val Panel = Color(0xFF182638)
private val Blue = Color(0xFF3298E8)
private val Muted = Color(0xFF91A4B8)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { MessengerApp() }
    }
}

data class Chat(val phone: String, val name: String, val last: String, val time: Long)
data class Message(val me: Boolean, val text: String, val gift: String, val time: Long)

@Composable
fun MessengerApp() {
    var token by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var chats by remember { mutableStateOf(listOf<Chat>()) }
    var activeChat by remember { mutableStateOf<Chat?>(null) }
    var messages by remember { mutableStateOf(listOf<Message>()) }
    var draft by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("Введите номер, который выдали в Telegram-боте.") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    suspend fun api(path: String, body: JSONObject? = null, auth: String = token): JSONObject =
        withContext(Dispatchers.IO) {
            val base = BuildConfig.API_BASE_URL.trimEnd('/')
            require(!base.contains("YOUR-SERVER")) { "Сначала укажите адрес сервера в app/build.gradle.kts" }
            val conn = (URL(base + path).openConnection() as HttpURLConnection).apply {
                requestMethod = if (body == null) "GET" else "POST"
                connectTimeout = 15000
                readTimeout = 15000
                setRequestProperty("Accept", "application/json")
                if (auth.isNotBlank()) setRequestProperty("Authorization", "Bearer $auth")
                if (body != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    outputStream.use { it.write(body.toString().toByteArray()) }
                }
            }
            val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
            val text = stream.bufferedReader().use { it.readText() }
            conn.disconnect()
            val parsed = JSONTokener(text.ifBlank { "{}" }).nextValue()
            val result = when (parsed) {
                is JSONObject -> parsed
                is JSONArray -> JSONObject().put("_array", parsed)
                else -> JSONObject()
            }
            if (result.optString("error").isNotBlank()) error(result.getString("error"))
            result
        }

    suspend fun loadChats() {
        val result = api("/api/chats")
        val arr = result.optJSONArray("_array")
            ?: result.optJSONArray("chats")
            ?: result.optJSONArray("data")
            ?: JSONArray()
        chats = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Chat(o.optString("phone"), o.optString("name", "Пользователь"),
                o.optString("last"), o.optLong("t"))
        }
    }

    suspend fun loadMessages(chat: Chat) {
        val result = api("/api/msgs?with=${chat.phone}")
        val arr = result.optJSONArray("msgs") ?: JSONArray()
        messages = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Message(o.optBoolean("me"), o.optString("text"), o.optString("gift"), o.optLong("t"))
        }
    }

    MaterialTheme(
        colorScheme = darkColorScheme(primary = Blue, background = Navy, surface = Panel)
    ) {
        Surface(Modifier.fillMaxSize(), color = Navy) {
            when {
                token.isBlank() -> LoginScreen(
                    phone, { phone = it }, code, { code = it }, status, busy,
                    onRequestCode = {
                        scope.launch {
                            busy = true
                            status = try {
                                api("/api/code", JSONObject().put("phone", phone), auth = "")
                                "Код отправлен в Telegram-бот. Проверьте чат с ботом."
                            } catch (e: Exception) { e.message ?: "Ошибка запроса" }
                            busy = false
                        }
                    },
                    onLogin = {
                        scope.launch {
                            busy = true
                            try {
                                val result = api("/api/login",
                                    JSONObject().put("phone", phone).put("code", code), auth = "")
                                token = result.getString("token")
                                status = "Вход выполнен"
                                loadChats()
                            } catch (e: Exception) { status = e.message ?: "Не удалось войти" }
                            busy = false
                        }
                    }
                )
                activeChat != null -> ChatScreen(
                    chat = activeChat!!, messages = messages, draft = draft,
                    onDraft = { draft = it },
                    onBack = { activeChat = null },
                    onSend = {
                        val target = activeChat ?: return@ChatScreen
                        val text = draft.trim()
                        if (text.isNotEmpty()) scope.launch {
                            try {
                                api("/api/msg", JSONObject().put("to", target.phone).put("text", text))
                                draft = ""
                                loadMessages(target)
                            } catch (e: Exception) { status = e.message ?: "Ошибка отправки" }
                        }
                    }
                )
                else -> ChatsScreen(
                    chats = chats,
                    status = status,
                    onRefresh = { scope.launch { try { loadChats() } catch (e: Exception) { status = e.message ?: "Ошибка" } } },
                    onOpen = { chat ->
                        scope.launch {
                            activeChat = chat
                            try { loadMessages(chat) } catch (e: Exception) { status = e.message ?: "Ошибка" }
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun LoginScreen(
    phone: String, onPhone: (String) -> Unit,
    code: String, onCode: (String) -> Unit,
    status: String, busy: Boolean,
    onRequestCode: () -> Unit, onLogin: () -> Unit
) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("M", color = Blue, fontSize = 48.sp, fontWeight = FontWeight.Black)
        Text("Messenger", color = Color.White, fontSize = 30.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text("Вход в ваш аккаунт", color = Muted)
        Spacer(Modifier.height(28.dp))
        OutlinedTextField(phone, onPhone, Modifier.fillMaxWidth(),
            label = { Text("Номер из Telegram-бота") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            singleLine = true)
        Spacer(Modifier.height(10.dp))
        OutlinedTextField(code, onCode, Modifier.fillMaxWidth(),
            label = { Text("Код подтверждения") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            singleLine = true)
        Spacer(Modifier.height(16.dp))
        Button(onClick = onRequestCode, enabled = !busy && phone.isNotBlank(),
            modifier = Modifier.fillMaxWidth()) { Text("Получить код") }
        OutlinedButton(onClick = onLogin, enabled = !busy && phone.isNotBlank() && code.isNotBlank(),
            modifier = Modifier.fillMaxWidth()) { Text("Войти") }
        Spacer(Modifier.height(12.dp))
        Text(status, color = Muted, fontSize = 13.sp)
    }
}

@Composable
private fun ChatsScreen(chats: List<Chat>, status: String, onRefresh: () -> Unit, onOpen: (Chat) -> Unit) {
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Сообщения", Modifier.weight(1f), color = Color.White, fontSize = 25.sp, fontWeight = FontWeight.Bold)
            Text("Обновить", color = Blue, modifier = Modifier.clickable { onRefresh() })
        }
        if (chats.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("✉", fontSize = 48.sp)
                    Text("Пока нет переписок", color = Color.White, fontWeight = FontWeight.SemiBold)
                    Text("Сообщения появятся здесь", color = Muted)
                    Text(status, color = Muted, fontSize = 11.sp)
                }
            }
        } else LazyColumn {
            items(chats) { chat ->
                Row(
                    Modifier.fillMaxWidth().clickable { onOpen(chat) }.padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(Modifier.size(50.dp).background(Blue, CircleShape), contentAlignment = Alignment.Center) {
                        Text(chat.name.take(1).uppercase(), color = Color.White, fontWeight = FontWeight.Bold)
                    }
                    Column(Modifier.weight(1f).padding(start = 12.dp)) {
                        Text(chat.name, color = Color.White, fontWeight = FontWeight.SemiBold)
                        Text(chat.last, color = Muted, fontSize = 13.sp, maxLines = 1)
                    }
                }
                HorizontalDivider(color = Panel)
            }
        }
    }
}

@Composable
private fun ChatScreen(
    chat: Chat, messages: List<Message>, draft: String,
    onDraft: (String) -> Unit, onBack: () -> Unit, onSend: () -> Unit
) {
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().background(Panel).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Default.ArrowBack, contentDescription = "Назад", tint = Color.White) }
            Column {
                Text(chat.name, color = Color.White, fontWeight = FontWeight.Bold)
                Text(chat.phone, color = Muted, fontSize = 12.sp)
            }
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(12.dp), reverseLayout = true) {
            items(messages.reversed()) { msg ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = if (msg.me) Arrangement.End else Arrangement.Start) {
                    Surface(color = if (msg.me) Color(0xFF245B83) else Panel,
                        shape = RoundedCornerShape(16.dp), modifier = Modifier.padding(vertical = 4.dp).widthIn(max = 300.dp)) {
                        Text(if (msg.gift.isNotBlank()) "🎁 ${msg.gift}" else msg.text,
                            Modifier.padding(horizontal = 14.dp, vertical = 10.dp), color = Color.White)
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().background(Panel).padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(draft, onDraft, Modifier.weight(1f), placeholder = { Text("Сообщение…") }, maxLines = 4)
            IconButton(onClick = onSend) { Icon(Icons.Default.Send, contentDescription = "Отправить", tint = Blue) }
        }
    }
}
