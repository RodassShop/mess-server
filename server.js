// Сервер входа через Telegram-бота. Node 18+, без зависимостей.
const http = require('http'), crypto = require('crypto'), fs = require('fs');
const { Pool } = require('pg');
const shop = require('./shop');
const settings = require('./settings');

const { TG_API = 'https://api.telegram.org', PORT = 8080,
  DATA_FILE = './data.json', WEBHOOK_SECRET = crypto.randomBytes(12).toString('hex') } = process.env;
// One Telegram bot serves both Veygram login and the customer-facing shop.
// Accept either existing Render variable, but use one canonical token everywhere.
const BOT_TOKEN = process.env.BOT_TOKEN || process.env.VEYGRAM_BOT_TOKEN;
const VEYGRAM_BOT_TOKEN = BOT_TOKEN;
const PUBLIC_URL = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000
});
pool.on('error', e => console.error('PostgreSQL pool error:', e.message));

// Customer shop and login share one Telegram bot/token/webhook. Admin remains separate.
const { createBotHandlers } = require('./bot-system');
const botArt = require('./bot-art');
const productArt = require('./bot-product-art');
const botArtCache = new Map();
const veygramBots = createBotHandlers(pool, {
  customerToken: VEYGRAM_BOT_TOKEN,
  adminToken: process.env.ADMIN_BOT_TOKEN,
  adminId: process.env.ADMIN_ID,
  adminPhone: String(process.env.ADMIN_PHONE || '').replace(/\D/g, ''),
  authBotToken: BOT_TOKEN,
  tgApi: TG_API,
  grantPremium: async (userId, days) => {
    const user = db.users[String(userId)];
    if (!user) return false;
    user.premiumUntil = days ? Math.max(Number(user.premiumUntil) || 0, Date.now()) + days * 864e5 : 0;
    await pool.query('UPDATE users SET premium_until=$2,updated_at=NOW() WHERE id=$1', [String(userId), user.premiumUntil]);
    return true;
  },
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
  const usedVeygramIds = new Set();
  let identityChanged = false;
  for (const u of Object.values(db.users)) {
    let id = String(u.veygramId || '');
    if (!id || usedVeygramIds.has(id)) { do { id = String(crypto.randomInt(100000000, 999999999)); } while (usedVeygramIds.has(id)); u.veygramId = id; identityChanged = true; }
    usedVeygramIds.add(id);
  }
  if (identityChanged) await save();
  await settings.init(pool);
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
const addMsg = (from, to, text, gift) => { db.msgs.push({ id: crypto.randomUUID(), from, to, text: text || '', gift: gift || '', t: Date.now(), edited: false }); };
const pub = u => ({ phone: u.phone, name: u.name, username: '', bio: u.bio || '', stars: u.stars || 0, ton: u.ton || 0, premium: (u.premiumUntil || 0) > Date.now() ? u.premiumUntil : 0, gifts: u.gifts || [], id: u.veygramId || null, veygramId: u.veygramId || null });
const internalUserId = value => { const key = String(value || ''); if (db.users[key]) return key; const found = Object.values(db.users).find(u => String(u.veygramId || '') === key); return found ? String(found.id) : null; };
const digits = s => String(s || '').replace(/\D/g, '');
const fmt = p => p.startsWith('380') && p.length === 12
  ? `+380 ${p.slice(3, 5)} ${p.slice(5, 8)} ${p.slice(8, 10)} ${p.slice(10)}`
  : p.length === 11 ? `+${p[0]} ${p.slice(1, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : '+' + p;
// Админ: в настройках Render задайте ADMIN_ID (ваш числовой Telegram-id) и ADMIN_PHONE (короткий номер цифрами, 3-6 цифр)
const ADMIN_ID = process.env.ADMIN_ID, ADMIN_PHONE = digits(process.env.ADMIN_PHONE || '');


const ADMIN_BOT_TOKEN = process.env.ADMIN_BOT_TOKEN;
const ADMIN_WEBHOOK_SECRET = process.env.ADMIN_WEBHOOK_SECRET || crypto.randomBytes(24).toString('hex');
const adminTg = (method, body) => fetch(TG_API + '/bot' + ADMIN_BOT_TOKEN + '/' + method, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
}).then(r => r.json());


const tg = (method, body) => fetch(`${TG_API}/bot${BOT_TOKEN}/${method}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

function newPhone(prefix) { // +7/+1: 10 цифр после кода; +380: 9 цифр после кода.
  for (;;) {
    const tail = prefix === '380'
      ? crypto.randomInt(2, 10) + String(crypto.randomInt(0, 1e8)).padStart(8, '0')
      : crypto.randomInt(2, 10) + String(crypto.randomInt(0, 1e9)).padStart(9, '0');
    const p = prefix + tail;
    if (!db.phones[p]) return p;
  }
}
async function ensureUser(from) {
  let u = db.users[from.id];
  if (!u) u = db.users[from.id] = { id: from.id, name: from.first_name || 'Пользователь', phone: null, stars: 0 };
  u.contacts = Array.isArray(u.contacts) ? u.contacts : [];
  if (ADMIN_ID && String(from.id) === ADMIN_ID && /^\d{3,6}$/.test(ADMIN_PHONE) && u.phone !== ADMIN_PHONE && (!db.phones[ADMIN_PHONE] || db.phones[ADMIN_PHONE] === u.id)) {
    if (u.phone) delete db.phones[u.phone]; u.phone = ADMIN_PHONE; db.phones[ADMIN_PHONE] = u.id;
  }
  if (u.phone && u.phone !== ADMIN_PHONE && !/^(?:[17]\d{10}|380\d{9})$/.test(u.phone)) { delete db.phones[u.phone]; u.phone = null; }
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
// Бот выдачи номера и кодов входа
const loginKeyboard = { keyboard: [[{ text: 'Мой номер' }, { text: 'Как войти' }]], resize_keyboard: true };
const shown = u => `Ваш номер Veygram:\n${fmt(u.phone)}\n\nЧто делать дальше:\n1. Откройте приложение Veygram.\n2. Введите этот номер.\n3. Нажмите «Получить код».\n4. Код придёт сюда, в этот чат.\n\nЭто номер для входа в Veygram, не SIM-карта. Код никому не сообщайте.`;
const askCountry = chat => tg('sendPhoto', { chat_id: chat,
  photo: (PUBLIC_URL || 'https://veygram.onrender.com').replace(/\/+$/, '') + '/bot-art/welcome.jpg?v=20261225-veygram-refresh-14',
  caption: '<b>Добро пожаловать в Veygram 👋</b>\n\nВыбери бесплатный номер для входа в приложение. После выбора он закрепится за твоим аккаунтом.',
  parse_mode: 'HTML',
  reply_markup: { inline_keyboard: [[{ text: '+7', callback_data: 'p:7' }, { text: '+1', callback_data: 'p:1' }, { text: '+380', callback_data: 'p:380' }]] } });
const showNumber = (chat, u) => tg('sendMessage', { chat_id: chat, text: shown(u), reply_markup: loginKeyboard });
async function onUpdate(up) {
  const cq = up.callback_query;
  if (cq && cq.from && /^p:(?:1|7|380)$/.test(cq.data || '')) {
    const u = await ensureUser(cq.from);
    if (!u.phone) {
      u.phone = newPhone(cq.data.slice(2)); db.phones[u.phone] = u.id; await save();
      await pool.query('UPDATE users SET phone=$2,data=$3::jsonb,updated_at=NOW() WHERE id=$1',[String(u.id),u.phone,JSON.stringify(u)]);
      await pool.query('INSERT INTO user_phones(user_id,phone,is_primary) VALUES($1,$2,TRUE) ON CONFLICT(phone) DO UPDATE SET user_id=EXCLUDED.user_id,is_primary=TRUE',[String(u.id),u.phone]);
    }
    await tg('answerCallbackQuery', { callback_query_id: cq.id });
    // After the first free-number choice, open the Veygram home card with the assigned number.
    return veygramBots.onCustomer({message:{chat:{id:cq.from.id},from:cq.from,text:'/start'}});
  }
  const m = up.message; if (!m || !m.from || !m.text) return;
  const u = await ensureUser(m.from);
  if (!u.phone) return askCountry(m.chat.id);
  return showNumber(m.chat.id, u);
}

// Route updates from the single Veygram bot to the correct feature handler.
async function dispatchVeygramUpdate(up) {
  const callback = up && up.callback_query;
  if (callback) {
    // Country selection belongs to login onboarding; all shop/menu callbacks
    // belong to the customer bot handler.
    if (/^p:(?:1|7|380)$/.test(callback.data || '')) return onUpdate(up);
    return veygramBots.onCustomer(up);
  }

  const message = up && up.message;
  const from = message && message.from;
  if (!from) return;

  // A user who already received a Veygram login number should see the shop
  // home on /start and have all subsequent messages handled by the customer bot.
  const linked = await pool.query(
    'SELECT 1 FROM user_phones WHERE user_id=$1 LIMIT 1',
    [String(from.id)]
  );
  if (linked.rowCount) return veygramBots.onCustomer(up);

  // Recover routing for accounts whose phone is stored on users but whose
  // primary user_phones index row is missing or stale.
  const account = await pool.query(
    'SELECT 1 FROM users WHERE id=$1 AND phone IS NOT NULL LIMIT 1',
    [String(from.id)]
  );
  if (account.rowCount) return veygramBots.onCustomer(up);

  // New users (without a Veygram phone) stay in the free-number onboarding flow.
  return onUpdate(up);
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

    // Public, cacheable Veygram JPG artwork, tailored to each bot section.
    const artMatch = url.match(/^\/bot-art\/([a-z]+)\.jpg$/);
    if (req.method === 'GET' && artMatch) {
      try {
        const name = artMatch[1];
        if (!['welcome','catalog','numbers','stars','verify','rules','promo'].includes(name)) {
          return json(res, 404, { error: 'Изображение не найдено.' });
        }
        const image = await productArt.getCoverArt(name);
        res.writeHead(200, {
          'content-type': 'image/png',
          'content-length': image.length,
          'cache-control': 'public, max-age=86400'
        });
        return res.end(image);
      } catch (error) {
        console.error('Veygram artwork unavailable:', error.message);
        return json(res, 404, { error: 'Изображение не найдено.' });
      }
    }

    // Product-specific PNG illustrations: stable per SKU, generated locally (no stock-image dependency).
    const productArtMatch = url.match(/^\/bot-art\/product\/(anonymous_number|profile_decoration|stars)\/([a-zA-Z0-9_-]+)\.png$/);
    if (req.method === 'GET' && productArtMatch) {
      try {
        const image = await productArt.getProductArt(productArtMatch[1], productArtMatch[2]);
        res.writeHead(200, {'content-type':'image/png','content-length':image.length,'cache-control':'public, max-age=86400'});
        return res.end(image);
      } catch (error) {
        console.error('Veygram product artwork unavailable:', error.message);
        return json(res, 404, {error:'Изображение товара не найдено.'});
      }
    }

    // Legacy PNG route remains available for cached links from older bot versions.
    const legacyArtMatch = url.match(/^\/bot-art\/([a-z]+)\.png$/);
    if (req.method === 'GET' && legacyArtMatch) {
      try {
        const image = botArt.getArt(legacyArtMatch[1]);
        res.writeHead(200, {'content-type':'image/png','content-length':image.length,'cache-control':'public, max-age=86400'});
        return res.end(image);
      } catch {
        return json(res, 404, {error:'Изображение не найдено.'});
      }
    }


    if (req.method === 'POST' && url === '/tg-admin/' + ADMIN_WEBHOOK_SECRET) {
      if (req.headers['x-telegram-bot-api-secret-token'] !== ADMIN_WEBHOOK_SECRET)
        return json(res, 403, {});
      const up = await readBody(req);
      await processTelegramUpdate('admin', up, veygramBots.onAdmin);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url === '/tg/' + WEBHOOK_SECRET) {
      if (req.headers['x-telegram-bot-api-secret-token'] !== WEBHOOK_SECRET) return json(res, 403, {});
      const up = await readBody(req);
      await processTelegramUpdate('veygram-shared', up, dispatchVeygramUpdate);
      return json(res, 200, { ok: true });
    }
    if (limited(ip)) return json(res, 429, { error: 'Слишком много запросов, подождите минуту.' });

    if (req.method === 'POST' && url === '/api/code') {
      const p = digits((await readBody(req)).phone);
      if (!/^(?:(?:[17]\d{10}|380\d{9})|888(?:\d{4}|\d{7}))$/.test(p)) {
        return json(res, 400, { error: 'Введите номер Veygram, выданный вам ботом.' });
      }
      if (!BOT_TOKEN) return json(res, 503, { error: 'На сервере не настроен токен бота авторизации.' });
      // PostgreSQL is authoritative: a stale in-memory phone map must never
      // route a login code to a different Telegram account.
      const owner = await pool.query(
        `SELECT up.user_id, u.data, u.name, u.username, u.phone, u.stars, u.ton, u.premium_until
         FROM user_phones up LEFT JOIN users u ON u.id=up.user_id
         WHERE up.phone=$1 ORDER BY up.is_primary DESC, up.id DESC LIMIT 1`,
        [p]
      );
      let tgId = owner.rowCount ? String(owner.rows[0].user_id) : null;
      if (!tgId) {
        const mappedId = db.phones[p];
        const mappedUser = mappedId != null ? db.users[String(mappedId)] : null;
        if (mappedUser && digits(mappedUser.phone) === p) {
          tgId = String(mappedUser.id ?? mappedId);
        }
      }
      if (!tgId) return json(res, 404, { error: 'Этот номер не привязан. Откройте бота авторизации, нажмите «Старт» и получите номер заново.' });
      if (owner.rowCount) {
        const row = owner.rows[0];
        if (!db.users[tgId]) {
          const saved = row.data && typeof row.data === 'object' ? row.data : {};
          db.users[tgId] = {
            ...saved, id: saved.id ?? tgId,
            name: row.name || saved.name || 'Пользователь',
            username: row.username || saved.username || null,
            phone: row.phone || p,
            stars: Number(row.stars ?? saved.stars ?? 0),
            ton: Number(row.ton ?? saved.ton ?? 0),
            premiumUntil: Number(row.premium_until ?? saved.premiumUntil ?? 0)
          };
        }
        db.phones[p] = tgId;
      }
      const old = codes.get(p);
      if (old && Date.now() - old.sent < 60000) return json(res, 429, { error: 'Код уже отправлен. Подождите минуту.' });
      // Не больше 10 кодов на номер за сутки (защита от подбора)
      const recent = (codeRequests.get(p) || []).filter(t => Date.now() - t < 864e5);
      if (recent.length >= settings.get('codes_per_day')) return json(res, 429, { error: 'Слишком много кодов за сутки. Попробуйте позже.' });
      const code = String(crypto.randomInt(0, 100000)).padStart(5, '0');
      const r = await tg('sendMessage', { chat_id: tgId, text: `Код входа: ${code}\nНикому его не сообщайте.` });
      if (!r.ok) {
        console.error('Login code delivery failed:', {
          error_code: r.error_code || null,
          description: r.description || 'unknown Telegram API error',
          auth_bot: 'configured',
          chat_id_suffix: String(tgId).slice(-4)
        });
        const detail = r.description || 'неизвестная ошибка бота';
        return json(res, 502, { error: 'Telegram не доставил код: ' + detail });
      }
      // Count only successfully delivered codes; failed Telegram calls must not
      // consume the user's daily quota.
      codeRequests.set(p, [...recent, Date.now()]);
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
      if (u.bonus !== 2) { u.stars = Math.max(0, (u.stars || 0) + settings.get('bonus_stars') - (u.bonus === 1 ? 100 : 0)); u.ton = (u.ton || 0) + settings.get('bonus_ton'); if (settings.get('premium_days')) u.premiumUntil = Math.max(u.premiumUntil || 0, Date.now()) + settings.get('premium_days') * 864e5; u.bonus = 2; await save(); }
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

    if (req.method === 'GET' && url === '/api/app-links') {
      return json(res, 200, {
        shop: settings.get('veygram_bot_url') || '',
        news: settings.get('veygram_news_url') || '',
        support: settings.get('veygram_support_url') || '',
        rubup: settings.get('rubup_mini_app_url') || ''
      });
    }

    if (req.method === 'GET' && url === '/api/me') {
      // Merge identities issued by the Android marketplace and the Telegram commerce bot.
      const names = await pool.query(
        `SELECT username FROM usernames
           WHERE user_id=$1 AND source='veygram_marketplace'
         UNION
         SELECT username FROM bot_usernames WHERE owner_user_id=$1
         UNION
         SELECT asset_code AS username FROM shop_user_assets
           WHERE user_id=$1 AND asset_type='veygram_username'
         ORDER BY username`, [String(me.id)]);
      // Bot-issued +888 numbers are represented by completed purchase requests;
      // legacy shop numbers remain in shop_user_assets.
      const numbers = await pool.query(
        `SELECT asset_code FROM shop_user_assets
           WHERE user_id=$1 AND asset_type='phone_number'
         UNION
         SELECT product_title AS asset_code FROM bot_purchase_requests
           WHERE user_id=$1 AND product_type='anonymous_number' AND status='completed'
         ORDER BY asset_code DESC`, [String(me.id)]);
      return json(res, 200, { ...pub(me), isAdmin: !!(ADMIN_ID && String(me.id) === String(ADMIN_ID)),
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
        ((u.name || '').toLowerCase().includes(term) || String(u.veygramId || '').includes(term)))
        .slice(0, 50).map(u => ({ id: u.veygramId, name: u.name || 'Пользователь', username: '', last: '', t: 0 }));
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
        .map(u => ({ id: u.veygramId, name: u.name || 'Пользователь', username: '', last: '', t: 0 }));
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
      const b = await readBody(req), to = b.toId ? internalUserId(b.toId) : db.phones[digits(b.to)], text = String(b.text || '').trim().slice(0, 4000);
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
        c.set(other, { id: u.veygramId, name: other === me.id ? 'Избранное' : u.name, last: m.text || '🎁 Подарок', t: m.t });
      }
      return json(res, 200, [...c.values()].sort((x, y) => y.t - x.t));
    }
    if (req.method === 'GET' && url === '/api/msgs') {
      const o = q.get('withId') ? internalUserId(q.get('withId')) : db.phones[digits(q.get('with'))]; if (!o) return json(res, 404, { error: 'Не найдено.' });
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
        String(u.veygramId || '').includes(term) ||
        (u.name || '').toLowerCase().includes(term) ||
        digits(u.phone).includes(digits(term))
      ).slice(0, 100).map(u => ({
        id: u.veygramId, name: u.name || 'Пользователь',
        username: '', phone: u.phone || '',
        stars: Number(u.stars) || 0, ton: Number(u.ton) || 0,
        premiumUntil: Number(u.premiumUntil) || 0,
        gifts: Array.isArray(u.gifts) ? u.gifts.length : 0
      }));
      return json(res, 200, users);
    }
    if (req.method === 'GET' && url === '/api/admin/user') {
      const id = internalUserId(q.get('id'));
      const u = id ? db.users[id] : null;
      if (!u) return json(res, 404, { error: 'Пользователь не найден.' });
      return json(res, 200, {
        id: u.veygramId, name: u.name, username: '',
        phone: u.phone || '', bio: u.bio || '',
        stars: Number(u.stars) || 0, ton: Number(u.ton) || 0,
        premiumUntil: Number(u.premiumUntil) || 0,
        gifts: u.gifts || [], contacts: u.contacts || []
      });
    }
    if (req.method === 'POST' && url === '/api/admin/balance') {
      const b = await readBody(req);
      const u = db.users[internalUserId(b.id) || ''];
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
      return json(res, 200, { ok: true, id: u.veygramId, stars, ton });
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

  if (BOT_TOKEN && PUBLIC_URL) {
    const r = await tg('setWebhook', {
      url: `${PUBLIC_URL}/tg/${WEBHOOK_SECRET}`,
      secret_token: WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query']
    }).catch(e => ({ error: e.message }));
    console.log('Veygram shared login/shop webhook', JSON.stringify(r));
  } else console.log('Veygram bot not configured: set BOT_TOKEN or VEYGRAM_BOT_TOKEN and PUBLIC_URL');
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
