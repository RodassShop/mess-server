// Сервер входа через Telegram-бота. Node 18+, без зависимостей.
const http = require('http'), crypto = require('crypto'), fs = require('fs');
const { Pool } = require('pg');
const shop = require('./shop');

const { BOT_TOKEN, TG_API = 'https://api.telegram.org', PORT = 8080,
  DATA_FILE = './data.json', WEBHOOK_SECRET = crypto.randomBytes(12).toString('hex') } = process.env;
const PUBLIC_URL = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000
});
pool.on('error', e => console.error('PostgreSQL pool error:', e.message));

// Separate product bots: customer-facing Veygram Bot and owner-only Veygram Admin.
const { createBotHandlers } = require('./bot-system');
const VEYGRAM_BOT_TOKEN = process.env.VEYGRAM_BOT_TOKEN;
const VEYGRAM_BOT_WEBHOOK_SECRET = process.env.VEYGRAM_BOT_WEBHOOK_SECRET || crypto.randomBytes(24).toString('hex');
const veygramBots = createBotHandlers(pool, {
  customerToken: VEYGRAM_BOT_TOKEN,
  adminToken: process.env.ADMIN_BOT_TOKEN,
  adminId: process.env.ADMIN_ID,
  adminPhone: String(process.env.ADMIN_PHONE || '').replace(/\D/g, ''),
  tgApi: TG_API,
  seller: process.env.VEYGRAM_SELLER_USERNAME || 'rodass9',
  onStarsCredit: (userId, amount) => {
    const user = db.users[String(userId)];
    if (user) user.stars = (Number(user.stars) || 0) + Number(amount);
  }
});


let db = { users: {}, phones: {}, sessions: {} };
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch {}

const normalizeDb = () => {
  db = db && typeof db === 'object' ? db : {};
  db.users = db.users || {};
  db.phones = db.phones || {};
  db.sessions = db.sessions || {};
  db.msgs = Array.isArray(db.msgs) ? db.msgs : [];
  db.left = db.left || {};
  db.processedUpdates = db.processedUpdates || {};
  db.msgs.forEach(m => { if (!m.id) m.id = crypto.randomUUID(); });
};
normalizeDb();

let saveQueue = Promise.resolve();
let dbReady = false;
const processingUpdates = new Map();

const save = () => {
  const task = saveQueue.then(async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('veygram_state_sync'))"
      );
      const snapshot = JSON.stringify(db);
      await client.query(
        `INSERT INTO veygram_state (id, data, updated_at)
         VALUES (1, $1::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE
         SET data = EXCLUDED.data, updated_at = NOW()`,
        [snapshot]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  saveQueue = task;
  task.catch(e => {
    console.error('FATAL: PostgreSQL save failed:', e.message);
    process.exit(1);
  });
  return task;
};

async function processTelegramUpdate(source, up, handler) {
  const id = Number(up && up.update_id);
  if (!Number.isSafeInteger(id)) return handler(up);

  const key = source + ':' + id;

  if (db.processedUpdates[key]) return false;

  if (processingUpdates.has(key)) {
    await processingUpdates.get(key);
    return false;
  }

  const task = (async () => {
    db.processedUpdates[key] = Date.now();

    const entries = Object.entries(db.processedUpdates);
    if (entries.length > 5000) {
      entries.sort((a, b) => a[1] - b[1]);
      for (const [oldKey] of entries.slice(0, entries.length - 4000)) {
        delete db.processedUpdates[oldKey];
      }
    }

    await save();
    await handler(up);
    await save();
  })();

  processingUpdates.set(key, task);
  try {
    await task;
    return true;
  } finally {
    processingUpdates.delete(key);
  }
}


async function importLegacyUsers() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    let userCount = 0;
    let phoneCount = 0;

    for (const u of Object.values(db.users || {})) {
      if (!u || u.id == null) continue;

      const premiumUntil = Number(u.premiumUntil || 0);

      const result = await client.query(
        `INSERT INTO users
          (id, name, username, phone, stars, ton, premium_until, data)
         VALUES ($1, $2, $3, $4, $5, $6,
                 $7,
                 $8::jsonb)
         ON CONFLICT DO NOTHING`,
        [
          String(u.id),
          u.name || 'Пользователь',
          u.username || null,
          u.phone || null,
          Number(u.stars || 0),
          Number(u.ton || 0),
          premiumUntil,
          JSON.stringify(u)
        ]
      );

      userCount += result.rowCount;
    }

    const phones = new Map();

    for (const [phone, userId] of Object.entries(db.phones || {})) {
      if (phone && userId != null && db.users[String(userId)]) {
        phones.set(String(phone), String(userId));
      }
    }

    for (const u of Object.values(db.users || {})) {
      if (!u || u.id == null || !u.phone) continue;

      const phone = String(u.phone);
      if (!phones.has(phone)) {
        phones.set(phone, String(u.id));
      }
    }

    for (const [phone, userId] of phones) {
      const existing = await client.query(
        'SELECT user_id FROM user_phones WHERE phone = $1',
        [phone]
      );

      if (existing.rowCount &&
          String(existing.rows[0].user_id) !== userId) {
        throw new Error('Phone ownership conflict: ' + phone);
      }

      const result = await client.query(
        `INSERT INTO user_phones
          (phone, user_id, is_primary)
         VALUES ($1, $2, $3)
         ON CONFLICT (phone) DO NOTHING`,
        [
          phone,
          userId,
          String(db.users[userId].phone || '') === phone
        ]
      );

      phoneCount += result.rowCount;
    }

    await client.query('COMMIT');

    console.log('Legacy users imported:', userCount);
    console.log('Legacy phones imported:', phoneCount);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}


async function importLegacyUsernames() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    let imported = 0;
    let conflicts = 0;

    for (const u of Object.values(db.users || {})) {
      if (!u || u.id == null || !u.username) continue;

      const username = String(u.username).trim().replace(/^@/, '');
      const normalized = username.toLowerCase();

      if (!/^[a-z0-9_]{5,32}$/.test(normalized)) continue;

      const result = await client.query(
        `INSERT INTO usernames
          (username, normalized_username, user_id, language, source, status)
         VALUES ($1, $2, $3, 'latin', 'free', 'owned')
         ON CONFLICT (normalized_username) DO NOTHING`,
        [username, normalized, String(u.id)]
      );

      if (result.rowCount) imported++;
      else {
        const owner = await client.query(
          'SELECT user_id FROM usernames WHERE normalized_username = $1',
          [normalized]
        );

        if (owner.rowCount &&
            String(owner.rows[0].user_id) !== String(u.id)) {
          conflicts++;
          // Не роняем сервер: владельцем остаётся тот, кто записан в таблице.
          console.error('Username ownership conflict: ' + normalized);
        }
      }
    }

    await client.query('COMMIT');
    console.log('Legacy usernames imported:', imported);
    console.log('Username conflicts:', conflicts);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function initDb() {
  if (!process.env.DATABASE_URL)
    throw new Error('DATABASE_URL is not configured');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS veygram_state (
      id SMALLINT PRIMARY KEY CHECK (id = 1),
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS veygram_schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const migrationDir = __dirname + '/migrations';
  const migrationFiles = fs.readdirSync(migrationDir)
    .filter(name => /^\d+_.*\.sql$/.test(name))
    .sort();

  for (const name of migrationFiles) {
    const existing = await pool.query(
      'SELECT 1 FROM veygram_schema_migrations WHERE name = $1',
      [name]
    );

    if (existing.rowCount) {
      console.log('Migration already applied:', name);
      continue;
    }

    const migrationSql = fs.readFileSync(
      migrationDir + '/' + name,
      'utf8'
    );

    await pool.query(migrationSql);

    await pool.query(
      'INSERT INTO veygram_schema_migrations (name) VALUES ($1)',
      [name]
    );

    console.log('Migration applied:', name);
  }

  const result = await pool.query(
    'SELECT data FROM veygram_state WHERE id = 1'
  );

  if (result.rowCount) {
    db = result.rows[0].data;
    normalizeDb();
    console.log('Neon PostgreSQL: existing state loaded');
  } else {
    await pool.query(
      'INSERT INTO veygram_state (id, data) VALUES (1, $1::jsonb)',
      [JSON.stringify(db)]
    );
    console.log('Neon PostgreSQL: initial state imported');
  }

  await importLegacyUsers();
  await importLegacyUsernames();
  dbReady = true;
  console.log('Database initialization complete');
}

const codes = new Map(), hits = new Map(), codeRequests = new Map();
// Каталог: id|эмодзи|название|цена в звёздах|тираж (пусто = без лимита). Цены можно менять здесь.
const GIFTS = `heart|💝|Сердце|10|
bear|🧸|Мишка|20|
gift|🎁|Подарок|30|
rose|🌹|Роза|30|
cake|🎂|Торт|60|
bq|💐|Букет|60|
rocket|🚀|Ракета|70|
cup|🏆|Кубок|120|
ring|💍|Кольцо|130|
gem|💎|Алмаз|140|
champ|🍾|Шампанское|70|
torch|🔥|Факел|220|15000
ice|🍦|Мороженое|220|20000
dogg|🐕|Пёс в кепке|260|8000
noodle|🍜|Лапша|220|15000
liberty|🗽|Статуя|240|10000
mask|🎭|Маска|300|6000
lolly|🍭|Леденец|220|25000
pop|🍡|Эскимо|220|25000
flam|🦩|Фламинго|220|20000
stock|🧦|Рождественский носок|220|15000
lamp|🏮|Фонарь|240|12000
bag|🎒|Рюкзак|220|15000
cane|🍬|Карамельная трость|220|20000
snow|⛄|Снеговик 2025|220|10000
poo|💩|Какашка|220|20000
cc|🧁|Капкейк|220|20000
clov|🍀|Клевер|220|20000
snake|🐍|Змея|220|15000
spark|🎇|Бенгальский огонь|220|15000
jest|🃏|Колпак шута|220|15000
moon|🌙|Полумесяц|300|8000
gbh|🍪|Пряничное сердце|220|15000
saber|⚔️|Световой меч|330|6000
egg|🐰|Пасхальная корзина|300|8000
medal|🏅|Медаль|220|20000
slice|🍰|Торт-кусочек|220|20000`.split('\n').map(l => { const [id, emoji, name, price, total] = l.split('|'); return { id, emoji, name, price: +price, total: +total || 0 }; });
const GIFT = Object.fromEntries(GIFTS.map(g => [g.id, g]));
GIFTS.forEach(g => { if (g.total && db.left[g.id] === undefined) db.left[g.id] = g.total; });
const BONUS = 2000, BONUS_TON = 15, PREMIUM_DAYS = 365; // при первом входе (виртуальные, только внутри приложения)
const addMsg = (from, to, text, gift) => { db.msgs.push({ id: crypto.randomUUID(), from, to, text: text || '', gift: gift || '', t: Date.now(), edited: false }); };
const pub = u => ({ phone: u.phone, name: u.name, username: u.username || '', bio: u.bio || '', stars: u.stars || 0, ton: u.ton || 0, premium: (u.premiumUntil || 0) > Date.now() ? u.premiumUntil : 0, gifts: u.gifts || [], id: u.id });
const digits = s => String(s || '').replace(/\D/g, '');
const fmt = p => p.length === 11 ? `+${p[0]} ${p.slice(1, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : '+' + p;
// Админ: в настройках Render задайте ADMIN_ID (ваш числовой Telegram-id) и ADMIN_PHONE (короткий номер цифрами, 3-6 цифр)
const ADMIN_ID = process.env.ADMIN_ID, ADMIN_PHONE = digits(process.env.ADMIN_PHONE || '');


const ADMIN_BOT_TOKEN = process.env.ADMIN_BOT_TOKEN;
const ADMIN_WEBHOOK_SECRET = process.env.ADMIN_WEBHOOK_SECRET || crypto.randomBytes(24).toString('hex');
const adminTg = (method, body) => fetch(TG_API + '/bot' + ADMIN_BOT_TOKEN + '/' + method, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
}).then(r => r.json());


const adminStates = new Map();

async function onAdminUpdate(up) {
  const cq = up.callback_query;
  const m = up.message || cq?.message;
  const from = up.message?.from || cq?.from;
  if (!m || !from) return;

  const chat = m.chat.id;
  const send = (text, keyboard) => adminTg('sendMessage', {
    chat_id: chat,
    text,
    ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {})
  });
  const edit = (text, keyboard) => adminTg('editMessageText', {
    chat_id: chat,
    message_id: m.message_id,
    text,
    reply_markup: { inline_keyboard: keyboard }
  });

  if (!ADMIN_ID || String(from.id) !== String(ADMIN_ID))
    return send('⛔ Доступ запрещён.');

  const mainKeyboard = [
    [{ text: '📊 Статистика', callback_data: 'menu:stats' }],
    [{ text: '👥 Пользователи', callback_data: 'menu:users' },
     { text: '🔎 Поиск', callback_data: 'menu:search' }],
    [{ text: '🎁 Подарки', callback_data: 'menu:gifts' }],
    [{ text: '⭐ Premium', callback_data: 'menu:premium' },
     { text: '📱 Номера', callback_data: 'menu:numbers' }],
    [{ text: '🛍 Магазин', callback_data: 'menu:shop' },
     { text: '💳 Платежи', callback_data: 'menu:payments' }],
    [{ text: '⚙️ Настройки', callback_data: 'menu:settings' },
     { text: '🛡 Администраторы', callback_data: 'menu:admins' }]
  ];

  const back = [[{ text: '⬅️ Главное меню', callback_data: 'menu:home' }]];

  const statsText = () => {
    const users = Object.values(db.users);
    return '📊 СТАТИСТИКА VEYGRAM\n\n' +
      '👥 Пользователи: ' + users.length +
      '\n⭐ Premium: ' + users.filter(x => Number(x.premiumUntil) > Date.now()).length +
      '\n🌟 Stars: ' + users.reduce((n,x) => n + (Number(x.stars)||0), 0) +
      '\n💎 TON: ' + users.reduce((n,x) => n + (Number(x.ton)||0), 0) +
      '\n🎁 Подарков в каталоге: ' + Object.keys(GIFT).length +
      '\n💬 Сообщений: ' + db.msgs.length;
  };

  const userKeyboard = list => {
    const rows = list.map(u => [{
      text: (u.name || 'Пользователь').slice(0, 30) + ' · ' + u.id,
      callback_data: 'user:' + u.id
    }]);
    rows.push([{ text: '🔎 Найти пользователя', callback_data: 'menu:search' }]);
    rows.push(...back);
    return rows;
  };

  const userList = term => {
    term = String(term || '').replace(/^@/, '').toLowerCase();
    return Object.values(db.users).filter(u =>
      !term ||
      String(u.id).includes(term) ||
      String(u.name || '').toLowerCase().includes(term) ||
      String(u.username || '').toLowerCase().includes(term) ||
      digits(term).length > 0 && digits(u.phone).includes(digits(term))
    ).slice(-20).reverse();
  };

  const userText = u =>
    '👤 ПОЛЬЗОВАТЕЛЬ\n\n' +
    'Имя: ' + (u.name || '—') +
    '\nID: ' + u.id +
    '\nТелефон: ' + (u.phone || '—') +
    '\nUsername: ' + (u.username ? '@' + u.username : '—') +
    '\nStars: ' + (Number(u.stars)||0) +
    '\nTON: ' + (Number(u.ton)||0) +
    '\nПодарков: ' + (u.gifts || []).length +
    '\nPremium: ' + (Number(u.premiumUntil) > Date.now()
      ? new Date(u.premiumUntil).toLocaleDateString('ru-RU') : 'Нет');

  const userDetailKeyboard = id => [
    [{ text: '💰 Изменить баланс', callback_data: 'balance:' + id }],
    [{ text: '⬅️ К пользователям', callback_data: 'menu:users' }],
    ...back
  ];

  if (cq) {
    await adminTg('answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});
    const data = String(cq.data || '');

    if (data === 'menu:home')
      return edit('🛠 VEYGRAM ADMIN\n\nВыбери нужный раздел:', mainKeyboard);

    if (data === 'menu:stats')
      return edit(statsText(), back);

    if (data === 'menu:users') {
      const list = userList('');
      if (!list.length) return edit('Пользователей пока нет.', back);
      return edit('👥 ПОЛЬЗОВАТЕЛИ\n\nВыбери пользователя:', userKeyboard(list));
    }

    if (data === 'menu:search') {
      adminStates.set(String(chat), { type: 'search' });
      return edit('🔎 Поиск пользователя\n\nОтправь ID, имя, username или номер телефона.', back);
    }

    if (data.startsWith('user:')) {
      const u = db.users[data.slice(5)];
      if (!u) return edit('Пользователь не найден.', back);
      return edit(userText(u), userDetailKeyboard(u.id));
    }

    if (data.startsWith('balance:')) {
      const id = data.slice(8);
      if (!db.users[id]) return edit('Пользователь не найден.', back);
      adminStates.set(String(chat), { type: 'balance', id });
      return edit(
        '💰 ИЗМЕНЕНИЕ БАЛАНСА\n\nПользователь ID: ' + id +
        '\nОтправь две величины через пробел: STARS TON\n\n' +
        'Например: 100 2.5\nДля уменьшения используй минус.',
        [[{ text: '⬅️ Назад к пользователю', callback_data: 'user:' + id }],
         ...back]
      );
    }

    if (data === 'menu:gifts') {
      const list = GIFTS.slice(0, 15).map(g =>
        g.emoji + ' ' + g.name + ' — ' + g.price + ' Stars' +
        (g.total ? ' · остаток ' + (db.left[g.id] || 0) : ' · без лимита')
      ).join('\n');
      return edit(
        '🎁 ПОДАРКИ\n\nСейчас в сервере находится временный каталог эмодзи. Он не является финальным каталогом Veygram.\n\n' +
        list + '\n\nПолноценное управление подарками, изображениями, ценами и тиражами предстоит добавить.',
        back
      );
    }

    const sections = {
      'menu:premium': '⭐ PREMIUM\n\nУправление подписками Premium ещё предстоит подключить.',
      'menu:numbers': '📱 НОМЕРА\n\nУправление номерами и их продажей ещё предстоит подключить.',
      'menu:shop': '🛍 МАГАЗИН\n\nУправление товарами и ценами ещё предстоит подключить.',
      'menu:payments': '💳 ПЛАТЕЖИ\n\nИстория платежей и управление оплатами ещё предстоит подключить.',
      'menu:settings': '⚙️ НАСТРОЙКИ\n\nУправление настройками Veygram ещё предстоит подключить.',
      'menu:admins': '🛡 АДМИНИСТРАТОРЫ\n\nУправление ролями и правами других администраторов ещё предстоит подключить.'
    };

    if (sections[data]) return edit(sections[data], back);
    return edit('Неизвестный раздел.', back);
  }

  const text = String(m.text || '').trim();
  if (!text) return;

  if (text === '/start' || text === '/help') {
    adminStates.delete(String(chat));
    return send('🛠 VEYGRAM ADMIN\n\nВыбери нужный раздел:', mainKeyboard);
  }

  const state = adminStates.get(String(chat));
  if (state && !text.startsWith('/')) {
    if (state.type === 'search') {
      adminStates.delete(String(chat));
      const list = userList(text);
      if (!list.length) return send('Пользователи не найдены.', back);
      return send('🔎 РЕЗУЛЬТАТЫ ПОИСКА:', userKeyboard(list));
    }

    if (state.type === 'balance') {
      const p = text.split(/\s+/);
      const ds = Number(p[0]), dt = Number(p[1]);
      const u = db.users[state.id];

      if (!u) {
        adminStates.delete(String(chat));
        return send('Пользователь не найден.', back);
      }
      if (p.length !== 2 || !Number.isSafeInteger(ds) ||
          !Number.isFinite(dt) || Math.abs(ds) > 1e9 || Math.abs(dt) > 1e9)
        return send('Неверный формат. Отправь две величины: STARS TON\nНапример: 100 2.5');

      const stars = (Number(u.stars)||0) + ds;
      const ton = Math.round(((Number(u.ton)||0) + dt) * 1e6) / 1e6;
      if (stars < 0 || ton < 0)
        return send('Баланс не может быть отрицательным. Попробуй ещё раз.');

      u.stars = stars;
      u.ton = ton;
      await save();
      adminStates.delete(String(chat));
      return send('✅ Баланс обновлён\n\nStars: ' + stars + '\nTON: ' + ton,
        [[{ text: '👤 Карточка пользователя', callback_data: 'user:' + u.id }],
         ...back]);
    }
  }

  const p = text.split(/\s+/);
  const cmd = (p[0] || '').split('@')[0].toLowerCase();

  if (cmd === '/stats') return send(statsText(), back);

  if (cmd === '/users') {
    const list = userList(p.slice(1).join(' '));
    if (!list.length) return send('Пользователи не найдены.', back);
    return send('👥 ПОЛЬЗОВАТЕЛИ:', userKeyboard(list));
  }

  if (cmd === '/user') {
    const u = db.users[String(p[1] || '')];
    if (!u) return send('Пользователь не найден.', back);
    return send(userText(u), userDetailKeyboard(u.id));
  }

  if (cmd === '/balance') {
    const u = db.users[String(p[1] || '')];
    const ds = Number(p[2]), dt = Number(p[3]);
    if (!u || p.length !== 4 || !Number.isSafeInteger(ds) ||
        !Number.isFinite(dt) || Math.abs(ds) > 1e9 || Math.abs(dt) > 1e9)
      return send('Формат: /balance ID STARS TON');
    const stars = (Number(u.stars)||0) + ds;
    const ton = Math.round(((Number(u.ton)||0) + dt) * 1e6) / 1e6;
    if (stars < 0 || ton < 0)
      return send('Баланс не может быть отрицательным.');
    u.stars = stars;
    u.ton = ton;
    await save();
    return send('✅ Баланс обновлён\nStars: ' + stars + '\nTON: ' + ton, back);
  }

  return send('Используй кнопки меню или команду /start.');
}
const tg = (method, body) => fetch(`${TG_API}/bot${BOT_TOKEN}/${method}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

function newPhone(prefix) { // '1' или '7' + 10 цифр, первая из них 2-9
  for (;;) {
    const p = prefix + crypto.randomInt(2, 10) + String(crypto.randomInt(0, 1e9)).padStart(9, '0');
    if (!db.phones[p]) return p;
  }
}
async function ensureUser(from) {
  let u = db.users[from.id];
  if (!u) u = db.users[from.id] = { id: from.id, name: from.first_name || 'Пользователь', phone: null, stars: 0 };
  u.contacts = Array.isArray(u.contacts) ? u.contacts : [];
  u.username = from.username || u.username || null;
  if (ADMIN_ID && String(from.id) === ADMIN_ID && /^\d{3,6}$/.test(ADMIN_PHONE) && u.phone !== ADMIN_PHONE && (!db.phones[ADMIN_PHONE] || db.phones[ADMIN_PHONE] === u.id)) {
    if (u.phone) delete db.phones[u.phone]; u.phone = ADMIN_PHONE; db.phones[ADMIN_PHONE] = u.id;
  }
  if (u.phone && u.phone !== ADMIN_PHONE && !/^[17]\d{10}$/.test(u.phone)) { delete db.phones[u.phone]; u.phone = null; } // старый формат
  await save();
  const id=String(u.id);
  await pool.query(
    `INSERT INTO users(id,name,username,phone,stars,ton,premium_until,data)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
     ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,username=EXCLUDED.username,
       phone=EXCLUDED.phone,stars=EXCLUDED.stars,ton=EXCLUDED.ton,
       premium_until=EXCLUDED.premium_until,data=EXCLUDED.data,updated_at=NOW()`,
    [id,u.name||'Пользователь',u.username,u.phone||null,Number(u.stars||0),
     Number(u.ton||0),Number(u.premiumUntil||0),JSON.stringify(u)]
  );
  await pool.query('UPDATE user_phones SET is_primary=FALSE WHERE user_id=$1',[id]);
  if(u.phone) await pool.query(
    'INSERT INTO user_phones(user_id,phone,is_primary) VALUES($1,$2,TRUE) ON CONFLICT(phone) DO UPDATE SET user_id=EXCLUDED.user_id,is_primary=TRUE',
    [id,String(u.phone)]
  );
  return u;
}
const shown = u => `Ваш номер: ${fmt(u.phone)}\n\nВведите его в приложении. Код входа придёт сюда, в этот чат.`;
async function onUpdate(up) {
  const cq = up.callback_query;
  if (cq && cq.from && /^p:[17]$/.test(cq.data || '')) {
    const u = await ensureUser(cq.from);
    if (!u.phone) {
      u.phone = newPhone(cq.data[2]); db.phones[u.phone] = u.id; await save();
      await pool.query('UPDATE users SET phone=$2,data=$3::jsonb,updated_at=NOW() WHERE id=$1',[String(u.id),u.phone,JSON.stringify(u)]);
      await pool.query('INSERT INTO user_phones(user_id,phone,is_primary) VALUES($1,$2,TRUE) ON CONFLICT(phone) DO UPDATE SET user_id=EXCLUDED.user_id,is_primary=TRUE',[String(u.id),u.phone]);
    }
    await tg('answerCallbackQuery', { callback_query_id: cq.id });
    return tg('sendMessage', { chat_id: cq.from.id, text: shown(u) });
  }
  const m = up.message; if (!m || !m.from || !m.text) return;
  const u = await ensureUser(m.from);
  if (!/^\/(start|number)/.test(m.text)) return tg('sendMessage', { chat_id: m.chat.id, text: 'Нажмите /start, чтобы получить номер.' });
  if (u.phone) return tg('sendMessage', { chat_id: m.chat.id, text: shown(u) });
  return tg('sendMessage', { chat_id: m.chat.id, text: 'Выберите код страны для вашего номера:',
    reply_markup: { inline_keyboard: [[{ text: '+1', callback_data: 'p:1' }, { text: '+7', callback_data: 'p:7' }]] } });
}

// ---- HTTP
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization' }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > 10000) { req.destroy(); no(); } }); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
const limited = ip => { const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 60000); h.push(now); hits.set(ip, h); return h.length > 150; };

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0], ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  try {
    if (req.method === 'OPTIONS') return json(res, 204, {});
    if (url === '/health') {
      if (!dbReady) return json(res, 503, { ok: false, database: 'not_ready' });
      try {
        await pool.query('SELECT 1');
        return json(res, 200, { ok: true, database: 'connected' });
      } catch (e) {
        console.error('Health check database error:', e.message);
        return json(res, 503, { ok: false, database: 'unavailable' });
      }
    }
    if (req.method === 'GET' && url === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); let h; try { h = fs.readFileSync(__dirname + '/index.html'); } catch { h = PAGE; } return res.end(h); }


    if (req.method === 'POST' && url === '/tg-admin/' + ADMIN_WEBHOOK_SECRET) {
      if (req.headers['x-telegram-bot-api-secret-token'] !== ADMIN_WEBHOOK_SECRET)
        return json(res, 403, {});
      const up = await readBody(req);
      await processTelegramUpdate('admin', up, veygramBots.onAdmin);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url === '/tg-veygram/' + VEYGRAM_BOT_WEBHOOK_SECRET) {
      if (req.headers['x-telegram-bot-api-secret-token'] !== VEYGRAM_BOT_WEBHOOK_SECRET)
        return json(res, 403, {});
      const up = await readBody(req);
      await processTelegramUpdate('veygram-customer', up, veygramBots.onCustomer);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url === '/tg/' + WEBHOOK_SECRET) {
      if (req.headers['x-telegram-bot-api-secret-token'] !== WEBHOOK_SECRET) return json(res, 403, {});
      const up = await readBody(req);
      await processTelegramUpdate('main', up, onUpdate);
      return json(res, 200, { ok: true });
    }
    if (limited(ip)) return json(res, 429, { error: 'Слишком много запросов, подождите минуту.' });

    if (req.method === 'POST' && url === '/api/code') {
      const p = digits((await readBody(req)).phone), tgId = db.phones[p];
      if (!tgId) return json(res, 404, { error: 'Номер не найден. Получите его у бота командой /start.' });
      const old = codes.get(p);
      if (old && Date.now() - old.sent < 60000) return json(res, 429, { error: 'Код уже отправлен. Подождите минуту.' });
      // Не больше 10 кодов на номер за сутки (защита от подбора)
      const recent = (codeRequests.get(p) || []).filter(t => Date.now() - t < 864e5);
      if (recent.length >= 10) return json(res, 429, { error: 'Слишком много кодов за сутки. Попробуйте позже.' });
      codeRequests.set(p, [...recent, Date.now()]);
      const code = String(crypto.randomInt(0, 100000)).padStart(5, '0');
      const r = await tg('sendMessage', { chat_id: tgId, text: `Код входа: ${code}\nНикому его не сообщайте.` });
      if (!r.ok) return json(res, 502, { error: 'Не удалось отправить код в бота. Напишите боту /start.' });
      codes.set(p, { code, exp: Date.now() + 300000, tries: 0, sent: Date.now() });
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url === '/api/login') {
      const b = await readBody(req), p = digits(b.phone), c = codes.get(p);
      if (!c || Date.now() > c.exp) return json(res, 400, { error: 'Код не запрошен или истёк.' });
      if (++c.tries > 5) { codes.delete(p); return json(res, 429, { error: 'Слишком много попыток. Запросите новый код.' }); }
      const a = Buffer.from(String(b.code || '').padEnd(5)), z = Buffer.from(c.code.padEnd(5));
      if (a.length !== z.length || !crypto.timingSafeEqual(a, z)) return json(res, 401, { error: 'Неверный код.' });
      codes.delete(p);
      const token = crypto.randomBytes(24).toString('hex'); db.sessions[token] = db.phones[p]; await save();
      const u = db.users[db.phones[p]];
      if (u.bonus !== 2) { u.stars = (u.stars || 0) + BONUS - (u.bonus === 1 ? 100 : 0); u.ton = (u.ton || 0) + BONUS_TON; u.premiumUntil = Math.max(u.premiumUntil || 0, Date.now()) + PREMIUM_DAYS * 864e5; u.bonus = 2; await save(); }
      return json(res, 200, { token, user: pub(u) });
    }
    // ---- всё ниже требует входа
    const me = db.users[db.sessions[(req.headers.authorization || '').replace('Bearer ', '')]];
    if (url.startsWith('/api/') && !me) return json(res, 401, { error: 'Нужен вход.' });
    const isAdmin = !!(me && ADMIN_ID && String(me.id) === String(ADMIN_ID));
    if (url.startsWith('/api/admin/') && !isAdmin)
      return json(res, 403, { error: 'Нет прав администратора.' });

    const q = new URL(req.url, 'http://x').searchParams;

    // ---- VEYGRAM SHOP ORDERS

    if (req.method === 'POST' && url === '/api/orders') {
      const body = await readBody(req);

      try {
        const order = await shop.createOrder(pool, me.id, body);
        return json(res, 201, { ok: true, order });
      } catch (e) {
        const known = [
          'Некорректный товар.',
          'Некорректное количество.',
          'Неизвестный способ оплаты.',
          'Некорректный ключ заказа.',
          'Конфликт ключа заказа.',
          'Ключ заказа уже использован с другими параметрами.',
          'Товар не найден или недоступен.',
          'У товара не настроена цена.',
          'Недостаточно товара на складе.',
          'Некорректная стоимость товара.'
        ];

        return json(
          e.message === 'Ключ заказа уже использован с другими параметрами.'
            ? 409
            : known.includes(e.message) ? 400 : 500,
          {
          error: known.includes(e.message)
            ? e.message
            : 'Не удалось создать заказ.'
        });
      }
    }

    if (req.method === 'GET' && url === '/api/orders') {
      const orders = await shop.listOrders(pool, me.id);
      return json(res, 200, orders);
    }

    const orderMatch = url.match(/^\/api\/orders\/([0-9a-f-]{36})$/i);

    if (req.method === 'GET' && orderMatch) {
      const order = await shop.getOrder(pool, me.id, orderMatch[1]);

      if (!order)
        return json(res, 404, { error: 'Заказ не найден.' });

      return json(res, 200, order);
    }


    // ---- VEYGRAM SHOP PAYMENT CREATION
    const paymentMatch = url.match(/^\/api\/orders\/([0-9a-f-]{36})\/payment$/i);
    if (req.method === 'POST' && paymentMatch) {
      const body = await readBody(req);
      try {
        const payment = await shop.createPayment(
          pool, me.id, paymentMatch[1], body.provider
        );
        return json(res, 201, { ok: true, payment });
      } catch (e) {
        const known = [
          'Неподдерживаемый способ оплаты.',
          'Заказ не найден.',
          'Заказ уже не ожидает оплаты.',
          'Способ оплаты не совпадает с заказом.',
          'Срок оплаты заказа истёк.'
        ];
        return json(
          res,
          known.includes(e.message) ? 400 : 500,
          { error: known.includes(e.message) ? e.message : 'Не удалось создать платёж.' }
        );
      }
    }

    if (req.method === 'GET' && url === '/api/me') {
      const names = await pool.query(
        "SELECT username FROM usernames WHERE user_id=$1 AND source='veygram_marketplace' ORDER BY id", [String(me.id)]);
      const numbers = await pool.query(
        "SELECT asset_code FROM shop_user_assets WHERE user_id=$1 AND asset_type='phone_number' ORDER BY id", [String(me.id)]);
      return json(res, 200, { ...pub(me),
        usernames: names.rows.map(r => r.username), numbers: numbers.rows.map(r => r.asset_code) });
    }
    if (req.method === 'POST' && url === '/api/profile') {
      const b = await readBody(req);
      const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      const username = String(b.username || '').trim().replace(/^@/, '').toLowerCase();
      const bio = String(b.bio || '').trim().slice(0, 160);
      if (!name) return json(res, 400, { error: 'Имя не может быть пустым.' });
      if (username && !/^[a-z0-9_]{5,32}$/.test(username)) return json(res, 400, { error: 'Никнейм: 5–32 символа, латиница, цифры и _.' });
      if (username && Object.values(db.users).some(u => String(u.id) !== String(me.id) && (u.username || '').toLowerCase() === username))
        return json(res, 409, { error: 'Этот никнейм уже занят.' });
      if (username) {
        const taken = await pool.query(
          `SELECT 1 FROM usernames WHERE normalized_username=$1 AND source<>'free' AND user_id IS DISTINCT FROM $2
           UNION ALL
           SELECT 1 FROM bot_usernames WHERE normalized_username=$1 AND owner_user_id IS DISTINCT FROM $2
             AND (active OR owner_user_id IS NOT NULL OR reserved_request_id IS NOT NULL)`,
          [username, String(me.id)]);
        if (taken.rowCount) return json(res, 409, { error: 'Этот никнейм уже занят.' });
      }
      // Прежний бесплатный ник освобождаем и в таблице
      await pool.query("DELETE FROM usernames WHERE user_id=$1 AND source='free' AND normalized_username<>$2",
        [String(me.id), username]);
      me.name = name; me.username = username; me.bio = bio; await save();
      return json(res, 200, pub(me));
    }
    if (req.method === 'GET' && url === '/api/users') {
      const term = String(q.get('q') || '').trim().replace(/^@/, '').toLowerCase().slice(0, 64);
      if (term.length < 2) return json(res, 200, []);
      const found = Object.values(db.users).filter(u => String(u.id) !== String(me.id) &&
        ((u.name || '').toLowerCase().includes(term) || (u.username || '').toLowerCase().includes(term) || (digits(term).length > 0 && digits(u.phone).includes(digits(term)))))
        .slice(0, 50).map(u => ({ id: u.id, name: u.name || 'Пользователь', username: u.username || '', last: '', t: 0 }));
      return json(res, 200, found);
    }
    if (req.method === 'POST' && url === '/api/logout') {
      const authToken = (req.headers.authorization || '').replace('Bearer ', '');
      delete db.sessions[authToken]; await save(); return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url === '/api/contacts') {
      const contacts = (me.contacts || [])
        .map(id => db.users[id])
        .filter(u => u && u.phone)
        .map(u => ({ phone: u.phone, name: u.name || 'Пользователь', last: '', t: 0 }));
      return json(res, 200, contacts);
    }
    if (req.method === 'POST' && url === '/api/contacts') {
      const b = await readBody(req), phone = digits(b.phone), id = db.phones[phone];
      if (!id) return json(res, 404, { error: 'Пользователь с таким номером не найден.' });
      if (String(id) === String(me.id)) return json(res, 400, { error: 'Нельзя добавить себя в контакты.' });
      me.contacts = Array.isArray(me.contacts) ? me.contacts : [];
      if (!me.contacts.some(x => String(x) === String(id))) me.contacts.push(id);
      await save();
      const u = db.users[id];
      return json(res, 200, { phone: u.phone, name: u.name || 'Пользователь', last: '', t: 0 });
    }
    if (req.method === 'POST' && url === '/api/contacts/delete') {
      const b = await readBody(req), id = db.phones[digits(b.phone)];
      if (!id) return json(res, 404, { error: 'Контакт не найден.' });
      me.contacts = (me.contacts || []).filter(x => String(x) !== String(id)); await save();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url === '/api/gifts')
      return json(res, 200, GIFTS.map(g => ({ id: g.id, emoji: g.emoji, name: g.name, price: g.price, total: g.total, left: g.total ? db.left[g.id] : null })));
    if (req.method === 'POST' && url === '/api/buy') {
      const b = await readBody(req), g = GIFT[b.gift];
      if (!g) return json(res, 404, { error: 'Такого подарка нет.' });
      const to = b.to ? db.phones[digits(b.to)] : me.id;
      if (!to) return json(res, 404, { error: 'Получатель не найден.' });
      if (g.total && !(db.left[g.id] > 0)) return json(res, 409, { error: 'Подарок распродан.' });
      if ((me.stars || 0) < g.price) return json(res, 402, { error: 'Не хватает звёзд.' });
      me.stars -= g.price; if (g.total) db.left[g.id]--;
      const tu = db.users[to]; (tu.gifts = tu.gifts || []).push(g.id);
      if (to !== me.id) addMsg(me.id, to, '', g.id);
      await save(); return json(res, 200, { stars: me.stars });
    }
    if (req.method === 'POST' && url === '/api/msg') {
      const b = await readBody(req), to = b.toId ? db.users[String(b.toId)]?.id : db.phones[digits(b.to)], text = String(b.text || '').trim().slice(0, 4000);
      if (!to) return json(res, 404, { error: 'Получатель не найден.' });
      if (!text) return json(res, 400, { error: 'Пустое сообщение.' });
      addMsg(me.id, to, text); await save(); return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url === '/api/msg/edit') {
      const b = await readBody(req), msg = db.msgs.find(m => m.id === String(b.id));
      const text = String(b.text || '').trim().slice(0, 4000);
      if (!msg || String(msg.from) !== String(me.id)) return json(res, 404, { error: 'Сообщение не найдено или нельзя изменить.' });
      if (!text) return json(res, 400, { error: 'Сообщение не может быть пустым.' });
      if (msg.gift) return json(res, 400, { error: 'Подарки нельзя редактировать.' });
      msg.text = text; msg.edited = true; msg.editedAt = Date.now(); await save();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url === '/api/msg/delete') {
      const b = await readBody(req), ids = Array.isArray(b.ids) ? b.ids.map(String) : [String(b.id || '')];
      const before = db.msgs.length;
      db.msgs = db.msgs.filter(m => !(ids.includes(String(m.id)) && (String(m.from) === String(me.id) || String(m.to) === String(me.id))));
      await save(); return json(res, 200, { ok: true, deleted: before - db.msgs.length });
    }
    if (req.method === 'GET' && url === '/api/chats') {
      const c = new Map();
      for (const m of db.msgs) {
        if (m.from !== me.id && m.to !== me.id) continue;
        const other = m.from === me.id ? m.to : m.from, u = db.users[other]; if (!u) continue;
        c.set(other, { id: u.id, phone: u.phone, name: other === me.id ? 'Избранное' : u.name, last: m.text || '🎁 Подарок', t: m.t });
      }
      return json(res, 200, [...c.values()].sort((x, y) => y.t - x.t));
    }
    if (req.method === 'GET' && url === '/api/msgs') {
      const o = q.get('withId') ? db.users[String(q.get('withId'))]?.id : db.phones[digits(q.get('with'))]; if (!o) return json(res, 404, { error: 'Не найдено.' });
      const out = db.msgs.filter(m => (m.from === me.id && m.to === o) || (m.from === o && m.to === me.id)).slice(-200)
        .map(m => ({ id: m.id, me: String(m.from) === String(me.id), text: m.text, gift: m.gift, edited: !!m.edited, t: m.t }));
      return json(res, 200, { name: o === me.id ? 'Избранное' : db.users[o].name, msgs: out });
    }

    // ---- VEYGRAM ADMIN API
    if (req.method === 'GET' && url === '/api/admin/stats') {
      const users = Object.values(db.users);
      return json(res, 200, {
        users: users.length,
        premium: users.filter(u => Number(u.premiumUntil) > Date.now()).length,
        stars: users.reduce((n, u) => n + (Number(u.stars) || 0), 0),
        ton: users.reduce((n, u) => n + (Number(u.ton) || 0), 0),
        gifts: Object.keys(GIFT).length,
        messages: db.msgs.length
      });
    }
    if (req.method === 'GET' && url === '/api/admin/users') {
      const term = String(q.get('q') || '').trim().replace(/^@/, '').toLowerCase();
      const users = Object.values(db.users).filter(u =>
        !term ||
        String(u.id).includes(term) ||
        (u.name || '').toLowerCase().includes(term) ||
        (u.username || '').toLowerCase().includes(term) ||
        digits(u.phone).includes(digits(term))
      ).slice(0, 100).map(u => ({
        id: u.id, name: u.name || 'Пользователь',
        username: u.username || '', phone: u.phone || '',
        stars: Number(u.stars) || 0, ton: Number(u.ton) || 0,
        premiumUntil: Number(u.premiumUntil) || 0,
        gifts: Array.isArray(u.gifts) ? u.gifts.length : 0
      }));
      return json(res, 200, users);
    }
    if (req.method === 'GET' && url === '/api/admin/user') {
      const id = String(q.get('id') || '');
      const u = db.users[id];
      if (!u) return json(res, 404, { error: 'Пользователь не найден.' });
      return json(res, 200, {
        id: u.id, name: u.name, username: u.username || '',
        phone: u.phone || '', bio: u.bio || '',
        stars: Number(u.stars) || 0, ton: Number(u.ton) || 0,
        premiumUntil: Number(u.premiumUntil) || 0,
        gifts: u.gifts || [], contacts: u.contacts || []
      });
    }
    if (req.method === 'POST' && url === '/api/admin/balance') {
      const b = await readBody(req);
      const u = db.users[String(b.id || '')];
      if (!u) return json(res, 404, { error: 'Пользователь не найден.' });
      const ds = b.starsDelta === undefined ? 0 : Number(b.starsDelta);
      const dt = b.tonDelta === undefined ? 0 : Number(b.tonDelta);
      if (!Number.isSafeInteger(ds) || !Number.isFinite(dt) ||
          Math.abs(ds) > 1000000000 || Math.abs(dt) > 1000000000)
        return json(res, 400, { error: 'Некорректная сумма.' });
      const stars = (Number(u.stars) || 0) + ds;
      const ton = Math.round(((Number(u.ton) || 0) + dt) * 1000000) / 1000000;
      if (stars < 0 || ton < 0)
        return json(res, 400, { error: 'Баланс не может быть отрицательным.' });
      u.stars = stars;
      u.ton = ton;
      await save();
      return json(res, 200, { ok: true, id: u.id, stars, ton });
    }
    json(res, 404, { error: 'Не найдено' });
  } catch (e) { console.error(e); json(res, 500, { error: 'Ошибка сервера' }); }
});
async function startServer() {
  await initDb();
  server.listen(PORT, async () => {
  console.log('listening', PORT);
  if (ADMIN_BOT_TOKEN && ADMIN_ID && PUBLIC_URL) {
    const r = await adminTg('setWebhook', {
      url: PUBLIC_URL + '/tg-admin/' + ADMIN_WEBHOOK_SECRET,
      secret_token: ADMIN_WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query']
    }).catch(e => ({ error: e.message }));
    console.log('Veygram Admin webhook', JSON.stringify(r));
  } else console.log('Admin bot not configured: check ADMIN_BOT_TOKEN, ADMIN_ID, PUBLIC_URL');

  if (VEYGRAM_BOT_TOKEN && PUBLIC_URL) {
    const r = await fetch(TG_API + '/bot' + VEYGRAM_BOT_TOKEN + '/setWebhook', {
      method: 'POST', headers: {'content-type':'application/json'},
      body: JSON.stringify({
        url: PUBLIC_URL + '/tg-veygram/' + VEYGRAM_BOT_WEBHOOK_SECRET,
        secret_token: VEYGRAM_BOT_WEBHOOK_SECRET,
        allowed_updates: ['message', 'callback_query']
      })
    }).then(x => x.json()).catch(e => ({error:e.message}));
    console.log('Veygram Bot webhook', JSON.stringify(r));
  } else console.log('Veygram Bot not configured: set VEYGRAM_BOT_TOKEN and PUBLIC_URL');

  if (BOT_TOKEN && PUBLIC_URL) {
    const r = await tg('setWebhook', { url: `${PUBLIC_URL}/tg/${WEBHOOK_SECRET}`, secret_token: WEBHOOK_SECRET, allowed_updates: ['message', 'callback_query'] }).catch(e => ({ error: e.message }));
    console.log('webhook', JSON.stringify(r));
  } else console.log('BOT_TOKEN или PUBLIC_URL не заданы: бот не подключён');
  });
}

startServer().catch(e => {
  console.error('startup failed:', e);
  process.exit(1);
});

const PAGE = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Вход</title>
<style>body{font:16px system-ui;background:#0e1621;color:#fff;max-width:380px;margin:12vh auto;padding:0 18px}
input,button{width:100%;padding:14px;margin:8px 0;border-radius:12px;border:1px solid #2b3a4d;background:#17212b;color:#fff;font:inherit;box-sizing:border-box}
button{background:#2f9bf0;border:0;font-weight:600}#m{color:#9fb3c8;min-height:1.5em}</style>
<h2>Вход</h2><input id=p inputmode=numeric placeholder="Номер из бота, например +7 912 345 6789"><button onclick=a()>Получить код</button>
<input id=c inputmode=numeric placeholder="Код из бота" maxlength=5><button onclick=b()>Войти</button><p id=m></p>
<script>const m=t=>document.getElementById('m').textContent=t,v=i=>document.getElementById(i).value;
async function q(u,d){const r=await fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});return[r.ok,await r.json()]}
async function a(){const[o,j]=await q('/api/code',{phone:v('p')});m(o?'Код отправлен в бота.':j.error)}
async function b(){const[o,j]=await q('/api/login',{phone:v('p'),code:v('c')});if(o){localStorage.token=j.token;m('Вы вошли: '+j.user.name)}else m(j.error)}</script>`;
