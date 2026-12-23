// Настройки и дополнительные администраторы. Меняются из Veygram Admin.
'use strict';

const DEFS = {
  seller: { title: 'Продавец (username)', def: process.env.VEYGRAM_SELLER_USERNAME || 'rodass9', type: 'name' },
  welcome: { title: 'Приветствие магазина', def: 'Магазин цифровых товаров и сервисов.', type: 'text' },
  max_requests: { title: 'Открытых заявок на человека', def: 5, type: 'int', min: 1 },
  support_per_minute: { title: 'Сообщений в поддержку в минуту', def: 8, type: 'int', min: 1 },
  codes_per_day: { title: 'Кодов входа на номер в сутки', def: 10, type: 'int', min: 1 },
  bonus_stars: { title: 'Бонус новичку: Stars', def: 2000, type: 'int', min: 0 },
  bonus_ton: { title: 'Бонус новичку: TON', def: 15, type: 'int', min: 0 },
  premium_days: { title: 'Бонус новичку: дней Premium', def: 365, type: 'int', min: 0 },
  price_latin_ordinary: { title: 'Латиница обычные, ₽', def: 20, type: 'int', min: 1 },
  price_latin_beautiful: { title: 'Латиница красивые, ₽', def: 40, type: 'int', min: 1 },
  price_latin_rare: { title: 'Латиница редкие, ₽', def: 70, type: 'int', min: 1 },
  price_cyrillic_ordinary: { title: 'Кириллица обычные, ₽', def: 50, type: 'int', min: 1 },
  price_cyrillic_beautiful: { title: 'Кириллица красивые, ₽', def: 90, type: 'int', min: 1 },
  price_cyrillic_rare: { title: 'Кириллица редкие, ₽', def: 150, type: 'int', min: 1 },
  veygram_bot_url: { title: 'Veygram Bot (ссылка на магазин)', def: '', type: 'url' },
  veygram_news_url: { title: 'Системный канал Veygram (ссылка)', def: '', type: 'url' },
  veygram_support_url: { title: 'Veygram Support (ссылка)', def: '', type: 'url' },
  rubup_mini_app_url: { title: 'RubUP Mini App (ссылка)', def: '', type: 'url' }
};

const values = {};
const get = key => values[key] ?? DEFS[key].def;

async function init(pool) {
  await pool.query('CREATE TABLE IF NOT EXISTS bot_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  await pool.query("CREATE TABLE IF NOT EXISTS bot_admins (telegram_id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('manager','support')), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  const r = await pool.query('SELECT key, value FROM bot_settings');
  for (const row of r.rows)
    if (DEFS[row.key]) values[row.key] = DEFS[row.key].type === 'int' ? Number(row.value) : row.value;
}

async function set(pool, key, raw) {
  const d = DEFS[key];
  let value = String(raw).trim();
  if (d.type === 'int') {
    value = Number(value);
    if (!/^\d+$/.test(String(raw).trim()) || value < d.min || value > 1000000)
      throw new Error('Нужно целое число от ' + d.min + ' до 1000000.');
  } else if (d.type === 'name') {
    value = value.replace(/^@/, '');
    if (!/^[A-Za-z0-9_]{4,32}$/.test(value)) throw new Error('Нужен username Telegram, например rodass9.');
  } else if (d.type === 'url') {
    if (value && (!/^https:\/\/t\.me\/[A-Za-z0-9_+/?=&%-]+$/.test(value) && !/^tg:\/\/resolve\?[A-Za-z0-9_=&%-]+$/.test(value)))
      throw new Error('Нужна ссылка Telegram: https://t.me/... или tg://resolve?...');
  } else if (!value || value.length > 500) throw new Error('Текст от 1 до 500 символов.');
  await pool.query('INSERT INTO bot_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value', [key, String(value)]);
  values[key] = value;
}

const namePrice = x => get('price_' + x.language + '_' + x.rarity);

module.exports = { DEFS, get, set, init, namePrice };
