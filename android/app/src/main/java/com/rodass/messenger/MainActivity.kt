package com.rodass.messenger

import androidx.compose.foundation.ExperimentalFoundationApi
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val VeyBlue = Color(0xFF399BFA)
private val DarkBg = Color(0xFF101820)
private val DarkPanel = Color(0xFF192633)
private val LightBg = Color(0xFFF4F7FB)
private val LightPanel = Color.White
private val Muted = Color(0xFF91A4B8)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { VeygramApp() }
    }
}

data class Chat(
    val phone: String,
    val name: String,
    val last: String,
    val time: Long,
    val userId: String = ""
)

data class Message(
    val me: Boolean,
    val text: String,
    val gift: String,
    val time: Long,
    val id: String = "",
    val edited: Boolean = false
)

@Composable
fun VeygramApp() {
    val context = LocalContext.current
    val prefs = remember {
        context.getSharedPreferences("veygram_settings", 0)
    }

    var themeMode by remember {
        mutableStateOf(prefs.getString("theme", "dark") ?: "dark")
    }

    LaunchedEffect(themeMode) {
        prefs.edit().putString("theme", themeMode).apply()
    }

    val systemDark = androidx.compose.foundation.isSystemInDarkTheme()
    val isDark = when (themeMode) {
        "light" -> false
        "system" -> systemDark
        else -> true
    }

    val bg = if (isDark) DarkBg else LightBg
    val panel = if (isDark) DarkPanel else LightPanel
    val foreground = if (isDark) Color.White else Color(0xFF172331)
    val secondary = if (isDark) Muted else Color(0xFF748397)

    var token by remember { mutableStateOf(prefs.getString("token", "") ?: "") }

LaunchedEffect(token) {
    prefs.edit().putString("token", token).apply()
}
    var phone by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var chats by remember { mutableStateOf(listOf<Chat>()) }
    var contacts by remember { mutableStateOf(listOf<Chat>()) }
    var userResults by remember { mutableStateOf(listOf<Chat>()) }
    var profile by remember { mutableStateOf(JSONObject()) }
    var profileLoading by remember { mutableStateOf(false) }
    var activeChat by remember { mutableStateOf<Chat?>(null) }
    var messages by remember { mutableStateOf(listOf<Message>()) }
    var draft by remember { mutableStateOf("") }
    var status by remember {
        mutableStateOf("Введите номер, который выдали в Telegram-боте.")
    }
    var busy by remember { mutableStateOf(false) }
    var selectedTab by remember { mutableStateOf("Чаты") }
    var search by remember { mutableStateOf("") }

    val scope = rememberCoroutineScope()

    suspend fun api(
        path: String,
        body: JSONObject? = null,
        auth: String = token
    ): JSONObject = withContext(Dispatchers.IO) {
        val base = BuildConfig.API_BASE_URL.trimEnd('/')
        require(!base.contains("YOUR-SERVER")) {
            "Сначала укажите адрес сервера в app/build.gradle.kts"
        }

        val conn = (URL(base + path).openConnection() as HttpURLConnection).apply {
            requestMethod = if (body == null) "GET" else "POST"
            connectTimeout = 15000
            readTimeout = 15000
            setRequestProperty("Accept", "application/json")

            if (auth.isNotBlank()) {
                setRequestProperty("Authorization", "Bearer $auth")
            }

            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                outputStream.use {
                    it.write(body.toString().toByteArray())
                }
            }
        }

        try {
            val stream = if (conn.responseCode in 200..299) {
                conn.inputStream
            } else {
                conn.errorStream
            }

            val response = stream?.bufferedReader()?.use { it.readText() } ?: "{}"
            val parsed = JSONTokener(response.ifBlank { "{}" }).nextValue()

            val result = when (parsed) {
                is JSONObject -> parsed
                is JSONArray -> JSONObject().put("_array", parsed)
                else -> JSONObject()
            }

            if (result.optString("error").isNotBlank()) {
                error(result.getString("error"))
            }

            result
        } finally {
            conn.disconnect()
        }
    }

    suspend fun loadChats() {
        val result = api("/api/chats")
        val arr = result.optJSONArray("_array")
            ?: result.optJSONArray("chats")
            ?: result.optJSONArray("data")
            ?: JSONArray()

        chats = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Chat(
                o.optString("phone"),
                o.optString("name", "Пользователь"),
                o.optString("last"),
                o.optLong("t"),
                o.optString("id")
            )
        }
    }

    suspend fun loadContacts() {
        val result = api("/api/contacts")
        val arr = result.optJSONArray("_array") ?: JSONArray()
        contacts = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Chat(
                o.optString("phone"),
                o.optString("name", "Пользователь"),
                o.optString("last"),
                o.optLong("t"),
                o.optString("id")
            )
        }
    }

    suspend fun searchUsers(query: String) {
        if (query.trim().length < 2) {
            userResults = emptyList()
            return
        }
        val result = api("/api/users?q=${java.net.URLEncoder.encode(query.trim(), "UTF-8")}")
        val arr = result.optJSONArray("_array") ?: JSONArray()
        userResults = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Chat(o.optString("phone"), o.optString("name", "Пользователь"),
                if (o.optString("username").isNotBlank()) "@${o.optString("username")}" else "Пользователь Veygram", 0L,
                o.optString("id"))
        }
    }

    suspend fun loadProfile() {
        profileLoading = true
        try {
            profile = api("/api/me")
        } catch (e: Exception) {
            status = e.message ?: "Ошибка загрузки профиля"
        } finally {
            profileLoading = false
        }
    }
    suspend fun loadMessages(chat: Chat) {
        val result = api(if (chat.userId.isNotBlank()) "/api/msgs?withId=${chat.userId}" else "/api/msgs?with=${chat.phone}")
        val arr = result.optJSONArray("msgs") ?: JSONArray()

        messages = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Message(
                o.optBoolean("me"),
                o.optString("text"),
                o.optString("gift"),
                o.optLong("t"),
                o.optString("id"),
                o.optBoolean("edited")
            )
        }
    }

    LaunchedEffect(token) {
        if (token.isNotBlank()) {
            try {
                loadChats()
                loadContacts()
                loadProfile()
            } catch (e: Exception) {
                status = e.message ?: "Не удалось загрузить данные"
            }
        }
    }

    LaunchedEffect(token, activeChat?.phone) {
        if (token.isNotBlank()) {
            while (true) {
                try {
                    val opened = activeChat
                    if (opened == null) {
                        loadChats()
                    } else {
                        loadMessages(opened)
                    }
                } catch (_: Exception) {
                    // Temporary network failures are retried on the next poll.
                }
                delay(5000)
            }
        }
    }

    MaterialTheme(
        colorScheme = if (isDark) {
            darkColorScheme(
                primary = VeyBlue,
                background = bg,
                surface = panel,
                onBackground = foreground,
                onSurface = foreground
            )
        } else {
            lightColorScheme(
                primary = VeyBlue,
                background = bg,
                surface = panel,
                onBackground = foreground,
                onSurface = foreground
            )
        }
    ) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = bg
        ) {
            when {
                token.isBlank() -> LoginScreen(
                    phone = phone,
                    onPhone = { phone = it },
                    code = code,
                    onCode = { code = it },
                    status = status,
                    busy = busy,
                    isDark = isDark,
                    onRequestCode = {
                        scope.launch {
                            busy = true
                            status = try {
                                api(
                                    "/api/code",
                                    JSONObject().put("phone", phone),
                                    auth = ""
                                )
                                "Код отправлен. Проверьте чат с ботом."
                            } catch (e: Exception) {
                                e.message ?: "Ошибка запроса"
                            }
                            busy = false
                        }
                    },
                    onLogin = {
                        scope.launch {
                            busy = true
                            try {
                                val result = api(
                                    "/api/login",
                                    JSONObject()
                                        .put("phone", phone)
                                        .put("code", code),
                                    auth = ""
                                )
                                token = result.getString("token")
                                status = "Вход выполнен"
                                loadChats()
loadProfile()
                            } catch (e: Exception) {
                                status = e.message ?: "Не удалось войти"
                            }
                            busy = false
                        }
                    }
                )

                activeChat != null -> ChatScreen(
                    chat = activeChat!!,
                    messages = messages,
                    draft = draft,
                    isDark = isDark,
                    onDraft = { draft = it },
                    onBack = { activeChat = null },
                    onEditMessage = { id, newText ->
                        scope.launch {
                            try {
                                api("/api/msg/edit", JSONObject().put("id", id).put("text", newText))
                                loadMessages(activeChat ?: return@launch)
                            } catch (e: Exception) { status = e.message ?: "Не удалось изменить сообщение" }
                        }
                    },
                    onDeleteMessage = { id ->
                        scope.launch {
                            try {
                                api("/api/msg/delete", JSONObject().put("id", id))
                                loadMessages(activeChat ?: return@launch)
                            } catch (e: Exception) { status = e.message ?: "Не удалось удалить сообщение" }
                        }
                    },
                    onSend = {
                        val target = activeChat ?: return@ChatScreen
                        val text = draft.trim()

                        if (text.isNotEmpty()) {
                            scope.launch {
                                try {
                                    api(
                                        "/api/msg",
                                        JSONObject()
                                            .put("to", target.phone)
                                            .put("toId", target.userId)
                                            .put("text", text)
                                    )
                                    draft = ""
                                    loadMessages(target)
                                } catch (e: Exception) {
                                    status = e.message ?: "Ошибка отправки"
                                }
                            }
                        }
                    }
                )

                else -> MainHomeScreen(
                    chats = chats,
                    search = search,
                    onSearch = { search = it },
                    selectedTab = selectedTab,
                    onTab = { selectedTab = it },
                    status = status,
                    isDark = isDark,
                    themeMode = themeMode,
                    onTheme = { themeMode = it },
                    onRefresh = {
                        scope.launch {
                            try {
                                loadChats()
                            } catch (e: Exception) {
                                status = e.message ?: "Ошибка загрузки"
                            }
                        }
                    },
                    profile = profile,
                    profileLoading = profileLoading,
                    contacts = contacts,
                    onRefreshContacts = {
                        scope.launch {
                            try {
                                loadContacts()
                            } catch (e: Exception) {
                                status = e.message ?: "Ошибка загрузки контактов"
                            }
                        }
                    },
                    onAddContact = { contactPhone ->
                        scope.launch {
                            try {
                                api("/api/contacts", JSONObject().put("phone", contactPhone))
                                loadContacts()
                                status = "Контакт добавлен"
                            } catch (e: Exception) {
                                status = e.message ?: "Не удалось добавить контакт"
                            }
                        }
                    },
                    userResults = userResults,
                    onSearchUsers = { query ->
                        scope.launch {
                            try { searchUsers(query) }
                            catch (e: Exception) { status = e.message ?: "Ошибка поиска" }
                        }
                    },
                    onSaveProfile = { name, username, bio ->
                        scope.launch {
                            try {
                                profile = api("/api/profile", JSONObject().put("name", name).put("username", username).put("bio", bio))
                                status = "Профиль обновлён"
                            } catch (e: Exception) { status = e.message ?: "Не удалось сохранить профиль" }
                        }
                    },
                    onLogout = {
                        scope.launch {
                            try { api("/api/logout", JSONObject()) } catch (_: Exception) {}
                            token = ""; activeChat = null; messages = emptyList(); chats = emptyList(); contacts = emptyList()
                            status = "Вы вышли из аккаунта"
                        }
                    },
                    onOpen = { chat ->
                        scope.launch {
                            activeChat = chat
                            try {
                                loadMessages(chat)
                            } catch (e: Exception) {
                                status = e.message ?: "Ошибка загрузки"
                            }
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun BrandLogo(size: Int = 46) {
    Box(
        modifier = Modifier
            .size(size.dp)
            .background(
                VeyBlue,
                RoundedCornerShape((size / 3).dp)
            ),
        contentAlignment = Alignment.Center
    ) {
        Text(
            "V",
            color = Color.White,
            fontSize = (size * 0.62).sp,
            fontWeight = FontWeight.Black
        )
    }
}

@Composable
private fun LoginScreen(
    phone: String,
    onPhone: (String) -> Unit,
    code: String,
    onCode: (String) -> Unit,
    status: String,
    busy: Boolean,
    isDark: Boolean,
    onRequestCode: () -> Unit,
    onLogin: () -> Unit
) {
    val foreground = if (isDark) Color.White else Color(0xFF172331)
    val secondary = if (isDark) Muted else Color(0xFF748397)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(26.dp),
        verticalArrangement = Arrangement.Center
    ) {
        BrandLogo(64)
        Spacer(Modifier.height(18.dp))

        Text(
            "Veygram",
            color = foreground,
            fontSize = 34.sp,
            fontWeight = FontWeight.ExtraBold
        )
        Text(
            "Общение без границ",
            color = secondary,
            fontSize = 15.sp
        )

        Spacer(Modifier.height(36.dp))

        OutlinedTextField(
            value = phone,
            onValueChange = onPhone,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Номер телефона") },
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Phone
            ),
            singleLine = true
        )

        Spacer(Modifier.height(12.dp))

        OutlinedTextField(
            value = code,
            onValueChange = onCode,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Код подтверждения") },
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Number
            ),
            singleLine = true
        )

        Spacer(Modifier.height(18.dp))

        Button(
            onClick = onRequestCode,
            enabled = !busy && phone.isNotBlank(),
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Получить код")
        }

        OutlinedButton(
            onClick = onLogin,
            enabled = !busy && phone.isNotBlank() && code.isNotBlank(),
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Войти")
        }

        Spacer(Modifier.height(14.dp))
        Text(status, color = secondary, fontSize = 13.sp)
    }
}

@Composable
private fun MainHomeScreen(
    chats: List<Chat>,
    search: String,
    onSearch: (String) -> Unit,
    selectedTab: String,
    onTab: (String) -> Unit,
    status: String,
    isDark: Boolean,
    themeMode: String,
    onTheme: (String) -> Unit,
    onRefresh: () -> Unit,
    onOpen: (Chat) -> Unit,
    profile: JSONObject,
    profileLoading: Boolean,
    contacts: List<Chat>,
    onRefreshContacts: () -> Unit,
    onAddContact: (String) -> Unit,
    userResults: List<Chat>,
    onSearchUsers: (String) -> Unit,
    onSaveProfile: (String, String, String) -> Unit,
    onLogout: () -> Unit
) {
    val foreground = if (isDark) Color.White else Color(0xFF172331)
    val secondary = if (isDark) Muted else Color(0xFF748397)
    val panel = if (isDark) DarkPanel else LightPanel

    val filteredChats = chats.filter {
        it.name.contains(search, ignoreCase = true) ||
            it.last.contains(search, ignoreCase = true) ||
            it.phone.contains(search, ignoreCase = true)
    }

    Scaffold(
        containerColor = if (isDark) DarkBg else LightBg,
        bottomBar = {
            NavigationBar(
                containerColor = panel
            ) {
                val tabs = listOf(
                    Triple("Чаты", "▤", "Чаты"),
                    Triple("Контакты", "♙", "Контакты"),
                    Triple("Настройки", "⚙", "Настройки"),
                    Triple("Профиль", "♙", "Профиль")
                )

                tabs.forEach { tab ->
                    NavigationBarItem(
                        selected = selectedTab == tab.first,
                        onClick = { onTab(tab.first) },
                        icon = {
                            Text(
                                tab.second,
                                fontSize = 22.sp,
                                color = if (selectedTab == tab.first) {
                                    VeyBlue
                                } else secondary
                            )
                        },
                        label = {
                            Text(tab.third, fontSize = 10.sp)
                        },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = VeyBlue,
                            selectedTextColor = VeyBlue,
                            indicatorColor = VeyBlue.copy(alpha = 0.12f)
                        )
                    )
                }
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            when (selectedTab) {
                "Чаты" -> {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 18.dp, vertical = 16.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        BrandLogo(42)

                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .padding(start = 12.dp)
                        ) {
                            Text(
                                "Veygram",
                                color = foreground,
                                fontSize = 24.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                "Ваши сообщения",
                                color = secondary,
                                fontSize = 12.sp
                            )
                        }

                        Text(
                            "↻",
                            color = VeyBlue,
                            fontSize = 28.sp,
                            modifier = Modifier.clickable {
                                onRefresh()
                            }
                        )
                    }

                    SearchField(
                        value = search,
                        onValueChange = onSearch,
                        isDark = isDark
                    )

                    Spacer(Modifier.height(8.dp))

                    if (filteredChats.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(24.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Text("✉", fontSize = 54.sp)
                                Spacer(Modifier.height(12.dp))
                                Text(
                                    if (search.isBlank()) {
                                        "Пока нет переписок"
                                    } else {
                                        "Ничего не найдено"
                                    },
                                    color = foreground,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 18.sp
                                )
                                Text(
                                    if (search.isBlank()) {
                                        "Когда появятся сообщения, они будут здесь"
                                    } else {
                                        "Попробуйте изменить запрос"
                                    },
                                    color = secondary,
                                    fontSize = 13.sp,
                                    textAlign = TextAlign.Center
                                )
                                if (status.isNotBlank()) {
                                    Spacer(Modifier.height(12.dp))
                                    Text(
                                        status,
                                        color = secondary,
                                        fontSize = 11.sp,
                                        textAlign = TextAlign.Center
                                    )
                                }
                            }
                        }
                    } else {
                        LazyColumn(
                            modifier = Modifier.fillMaxSize()
                        ) {
                            items(filteredChats) { chat ->
                                ChatRow(
                                    chat = chat,
                                    isDark = isDark,
                                    onClick = { onOpen(chat) }
                                )
                            }
                        }
                    }
                }

                "Контакты" -> ContactsScreen(
                    contacts = contacts,
                    isDark = isDark,
                    status = status,
                    onRefresh = onRefreshContacts,
                    onAddContact = onAddContact,
                    userResults = userResults,
                    onSearchUsers = onSearchUsers,
                    onOpen = onOpen
                )

                "Настройки" -> SettingsScreen(
                    isDark = isDark,
                    themeMode = themeMode,
                    onTheme = onTheme,
                    foreground = foreground,
                    secondary = secondary,
                    panel = panel
                )
                "Профиль" -> ProfileScreen(
    profile = profile,
    loading = profileLoading,
    foreground = foreground,
    secondary = secondary,
    panel = panel,
    onSave = onSaveProfile,
    onLogout = onLogout
)

            }
        }
    }
}

@Composable
private fun ContactsScreen(
    contacts: List<Chat>,
    isDark: Boolean,
    status: String,
    onRefresh: () -> Unit,
    onAddContact: (String) -> Unit,
    userResults: List<Chat>,
    onSearchUsers: (String) -> Unit,
    onOpen: (Chat) -> Unit
) {
    var phone by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    val foreground = if (isDark) Color.White else Color(0xFF172331)
    val secondary = if (isDark) Muted else Color(0xFF748397)
    val filtered = contacts.filter {
        it.name.contains(query, ignoreCase = true) ||
            it.phone.contains(query, ignoreCase = true)
    }

    Column(Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                "Контакты",
                modifier = Modifier.weight(1f),
                color = foreground,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold
            )
            Text(
                "↻",
                color = VeyBlue,
                fontSize = 25.sp,
                modifier = Modifier.clickable { onRefresh() }.padding(8.dp)
            )
        }
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            singleLine = true,
            placeholder = { Text("Поиск контактов") }
        )
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.End) {
            TextButton(onClick = { onSearchUsers(query) }, enabled = query.trim().length >= 2) {
                Text("Найти пользователей")
            }
        }
        if (userResults.isNotEmpty()) {
            Text("ПОЛЬЗОВАТЕЛИ", modifier = Modifier.padding(start = 16.dp, top = 4.dp), color = secondary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            userResults.forEach { user -> ChatRow(user, isDark) { onOpen(user) } }
        }
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = phone,
                onValueChange = { phone = it },
                modifier = Modifier.weight(1f),
                singleLine = true,
                placeholder = { Text("Номер пользователя") }
            )
            TextButton(
                onClick = {
                    if (phone.isNotBlank()) {
                        onAddContact(phone.trim())
                        phone = ""
                    }
                },
                enabled = phone.isNotBlank()
            ) { Text("Добавить") }
        }
        if (status.isNotBlank()) {
            Text(
                status,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                color = secondary,
                fontSize = 12.sp
            )
        }
        if (filtered.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    if (contacts.isEmpty()) "Контактов пока нет" else "Ничего не найдено",
                    color = secondary
                )
            }
        } else {
            LazyColumn(Modifier.fillMaxSize()) {
                items(filtered) { contact ->
                    ChatRow(contact, isDark) { onOpen(contact) }
                }
            }
        }
    }
}

@Composable
private fun SearchField(
    value: String,
    onValueChange: (String) -> Unit,
    isDark: Boolean
) {
    val foreground = if (isDark) Color.White else Color(0xFF172331)
    val secondary = if (isDark) Muted else Color(0xFF748397)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .background(
                if (isDark) DarkPanel else Color(0xFFE8EEF5),
                RoundedCornerShape(15.dp)
            )
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text("⌕", color = secondary, fontSize = 23.sp)
        Spacer(Modifier.width(10.dp))

        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.weight(1f),
            singleLine = true,
            textStyle = LocalTextStyle.current.copy(
                color = foreground,
                fontSize = 15.sp
            ),
            decorationBox = { inner ->
                if (value.isEmpty()) {
                    Text("Поиск", color = secondary, fontSize = 15.sp)
                }
                inner()
            }
        )
    }
}

@Composable
private fun ChatRow(
    chat: Chat,
    isDark: Boolean,
    onClick: () -> Unit
) {
    val foreground = if (isDark) Color.White else Color(0xFF172331)
    val secondary = if (isDark) Muted else Color(0xFF748397)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
            .padding(horizontal = 16.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(54.dp)
                .background(
                    VeyBlue.copy(alpha = 0.18f),
                    CircleShape
                ),
            contentAlignment = Alignment.Center
        ) {
            Text(
                chat.name.take(1).uppercase(),
                color = VeyBlue,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold
            )
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .padding(start = 13.dp)
        ) {
            Text(
                chat.name,
                color = foreground,
                fontWeight = FontWeight.SemiBold,
                fontSize = 16.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(4.dp))
            Text(
                chat.last.ifBlank { "Нет сообщений" },
                color = secondary,
                fontSize = 13.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        Text(
            formatChatTime(chat.time),
            color = secondary,
            fontSize = 11.sp
        )
    }

    HorizontalDivider(
        modifier = Modifier.padding(start = 82.dp),
        color = if (isDark) DarkPanel else Color(0xFFE7ECF2),
        thickness = 0.6.dp
    )
}

private fun formatChatTime(time: Long): String {
    if (time <= 0L) return ""
    return try {
        val millis = if (time < 1000000000000L) time * 1000 else time
        SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(millis))
    } catch (_: Exception) {
        ""
    }
}

@Composable
fun ProfileScreen(
    profile: JSONObject,
    loading: Boolean,
    foreground: Color,
    secondary: Color,
    panel: Color,
    onSave: (String, String, String) -> Unit,
    onLogout: () -> Unit
) {
    var name by remember(profile.optString("name")) { mutableStateOf(profile.optString("name", "Пользователь")) }
    var username by remember(profile.optString("username")) { mutableStateOf(profile.optString("username")) }
    var bio by remember(profile.optString("bio")) { mutableStateOf(profile.optString("bio")) }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(panel)
            .padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Spacer(Modifier.height(30.dp))

        Box(
            modifier = Modifier
                .size(100.dp)
                .background(Color(0xFF7655D9), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Text("V", color = Color.White, fontSize = 46.sp, fontWeight = FontWeight.Bold)
        }

        Spacer(Modifier.height(16.dp))

        Text(
            profile.optString("name", "Пользователь"),
            color = foreground,
            fontSize = 25.sp,
            fontWeight = FontWeight.Bold
        )

        Text(profile.optString("phone", "Телефон не указан"), color = secondary)
        if (profile.optString("username").isNotBlank()) Text("@${profile.optString("username")}", color = VeyBlue)
        if (profile.optString("bio").isNotBlank()) Text(profile.optString("bio"), color = secondary, textAlign = TextAlign.Center)

        Spacer(Modifier.height(20.dp))
        OutlinedTextField(name, { name = it }, modifier = Modifier.fillMaxWidth(), label = { Text("Имя") }, singleLine = true)
        OutlinedTextField(username, { username = it }, modifier = Modifier.fillMaxWidth(), label = { Text("Имя пользователя") }, prefix = { Text("@") }, singleLine = true)
        OutlinedTextField(bio, { bio = it }, modifier = Modifier.fillMaxWidth(), label = { Text("О себе") }, maxLines = 3)
        Button(onClick = { onSave(name, username, bio) }, modifier = Modifier.fillMaxWidth()) { Text("Сохранить профиль") }
        TextButton(onClick = onLogout) { Text("Выйти из аккаунта", color = Color(0xFFE05A5A)) }

        Spacer(Modifier.height(12.dp))

        ProfileInfo("ID", profile.optString("id", "—"), foreground, secondary)
        ProfileInfo("Stars", profile.optString("stars", "0"), foreground, secondary)
        ProfileInfo("TON", profile.optString("ton", "0"), foreground, secondary)
        ProfileInfo(
            "Premium",
            if (profile.optLong("premium") > 0) "Активен" else "Не активен",
            foreground,
            secondary
        )

        if (loading) CircularProgressIndicator()
    }
}

@Composable
fun ProfileInfo(
    title: String,
    value: String,
    foreground: Color,
    secondary: Color
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(title, color = secondary, fontSize = 16.sp)
        Text(value, color = foreground, fontSize = 16.sp)
    }
}
@Composable
private fun SimpleSection(
    title: String,
    subtitle: String,
    symbol: String,
    foreground: Color,
    secondary: Color
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            title,
            color = foreground,
            fontSize = 26.sp,
            fontWeight = FontWeight.Bold
        )
        Spacer(Modifier.height(30.dp))
        Text(symbol, color = VeyBlue, fontSize = 58.sp)
        Spacer(Modifier.height(12.dp))
        Text(subtitle, color = secondary, fontSize = 14.sp)
    }
}

@Composable
private fun SettingsScreen(
    isDark: Boolean,
    themeMode: String,
    onTheme: (String) -> Unit,
    foreground: Color,
    secondary: Color,
    panel: Color
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(20.dp)
    ) {
        Text(
            "Настройки",
            color = foreground,
            fontSize = 27.sp,
            fontWeight = FontWeight.Bold
        )

        Spacer(Modifier.height(24.dp))

        Row(
            verticalAlignment = Alignment.CenterVertically
        ) {
            BrandLogo(48)
            Column(Modifier.padding(start = 14.dp)) {
                Text(
                    "Veygram",
                    color = foreground,
                    fontWeight = FontWeight.Bold,
                    fontSize = 18.sp
                )
                Text(
                    "Настройте приложение под себя",
                    color = secondary,
                    fontSize = 12.sp
                )
            }
        }

        Spacer(Modifier.height(30.dp))

        Text(
            "ВНЕШНИЙ ВИД",
            color = secondary,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold
        )

        Spacer(Modifier.height(12.dp))

        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = panel),
            shape = RoundedCornerShape(18.dp)
        ) {
            Column(Modifier.padding(16.dp)) {
                Text(
                    "Тема оформления",
                    color = foreground,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Spacer(Modifier.height(12.dp))

                ThemeChoice(
                    title = "Системная",
                    selected = themeMode == "system",
                    onClick = { onTheme("system") }
                )
                ThemeChoice(
                    title = "Светлая",
                    selected = themeMode == "light",
                    onClick = { onTheme("light") }
                )
                ThemeChoice(
                    title = "Тёмная",
                    selected = themeMode == "dark",
                    onClick = { onTheme("dark") }
                )
            }
        }

        Spacer(Modifier.height(20.dp))

        Text(
            "О ПРИЛОЖЕНИИ",
            color = secondary,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold
        )
        Spacer(Modifier.height(10.dp))

        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = panel),
            shape = RoundedCornerShape(18.dp)
        ) {
            Column(Modifier.padding(16.dp)) {
                Text(
                    "Veygram",
                    color = foreground,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    "Версия 0.2.0 • Обновление функций",
                    color = secondary,
                    fontSize = 12.sp
                )
            }
        }
    }
}

@Composable
private fun ThemeChoice(
    title: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
            .padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            title,
            modifier = Modifier.weight(1f),
            color = MaterialTheme.colorScheme.onSurface,
            fontSize = 14.sp
        )
        RadioButton(
            selected = selected,
            onClick = onClick,
            colors = RadioButtonDefaults.colors(
                selectedColor = VeyBlue
            )
        )
    }
}

@Composable
@OptIn(ExperimentalFoundationApi::class)
private fun ChatScreen(
    chat: Chat,
    messages: List<Message>,
    draft: String,
    isDark: Boolean,
    onDraft: (String) -> Unit,
    onBack: () -> Unit,
    onEditMessage: (String, String) -> Unit,
    onDeleteMessage: (String) -> Unit,
    onSend: () -> Unit
) {
    var selectedMessage by remember { mutableStateOf<Message?>(null) }
    var editText by remember { mutableStateOf("") }
    val foreground = if (isDark) Color.White else Color(0xFF172331)
    val secondary = if (isDark) Muted else Color(0xFF748397)
    val panel = if (isDark) DarkPanel else LightPanel

    Column(Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(panel)
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                "‹",
                color = VeyBlue,
                fontSize = 34.sp,
                modifier = Modifier
                    .clickable { onBack() }
                    .padding(horizontal = 10.dp)
            )

            Column {
                Text(
                    chat.name,
                    color = foreground,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    chat.phone,
                    color = secondary,
                    fontSize = 12.sp
                )
            }
        }

        LazyColumn(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(12.dp),
            reverseLayout = true
        ) {
            items(messages.reversed()) { msg ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = if (msg.me) {
                        Arrangement.End
                    } else {
                        Arrangement.Start
                    }
                ) {
                    Surface(
                        color = if (msg.me) {
                            Color(0xFF245B83)
                        } else {
                            panel
                        },
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier
                            .padding(vertical = 4.dp)
                            .widthIn(max = 300.dp)
                            .combinedClickable(
                                onClick = {},
                                onLongClick = { if (msg.me && msg.id.isNotBlank()) { selectedMessage = msg; editText = msg.text } }
                            )
                    ) {
                        Column {
                        Text(
                            if (msg.gift.isNotBlank()) {
                                "🎁 ${msg.gift}"
                            } else {
                                msg.text
                            },
                            modifier = Modifier.padding(
                                horizontal = 14.dp,
                                vertical = 10.dp
                            ),
                            color = foreground
                        )
                        if (msg.edited) Text("изменено", modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 6.dp), color = secondary, fontSize = 10.sp)
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(panel)
                .padding(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = draft,
                onValueChange = onDraft,
                modifier = Modifier.weight(1f),
                placeholder = { Text("Сообщение…") },
                maxLines = 4
            )

            Text(
                "➤",
                color = VeyBlue,
                fontSize = 25.sp,
                modifier = Modifier
                    .clickable { onSend() }
                    .padding(12.dp)
            )
        }
    }
    selectedMessage?.let { msg ->
        AlertDialog(
            onDismissRequest = { selectedMessage = null },
            title = { Text("Сообщение") },
            text = {
                Column {
                    OutlinedTextField(editText, { editText = it }, modifier = Modifier.fillMaxWidth(), label = { Text("Изменить текст") })
                    Spacer(Modifier.height(8.dp))
                    TextButton(onClick = { onDeleteMessage(msg.id); selectedMessage = null }) { Text("Удалить сообщение", color = Color(0xFFE05A5A)) }
                }
            },
            confirmButton = { TextButton(onClick = { onEditMessage(msg.id, editText); selectedMessage = null }) { Text("Сохранить") } },
            dismissButton = { TextButton(onClick = { selectedMessage = null }) { Text("Отмена") } }
        )
    }
}
