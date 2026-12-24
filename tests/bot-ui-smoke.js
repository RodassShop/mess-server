'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');

const bot = fs.readFileSync(require.resolve('../bot-system'), 'utf8');
const server = fs.readFileSync(require.resolve('../server'), 'utf8');

const menuStart = bot.indexOf('const menu=[');
const menuEnd = bot.indexOf('const homeText=', menuStart);
assert.ok(menuStart >= 0 && menuEnd > menuStart, 'customer menu must exist');
const menu = bot.slice(menuStart, menuEnd);
assert.match(menu, /Магазин/);
assert.match(menu, /Промокод/);
assert.doesNotMatch(menu, /Мои покупки|Поддержка|Мои обращения|История промокодов|Профиль/);

const storeStart = bot.indexOf('const store=id=>');
const storeEnd = bot.indexOf('const requireUser=', storeStart);
const store = bot.slice(storeStart, storeEnd);
assert.match(store, /shop_numbers_4/);
assert.match(store, /shop_numbers_7/);
assert.match(store, /shop_stars/);
assert.match(store, /shop_marks/);
assert.match(store, /⭐ \\+888 · 4 цифры/);
assert.match(store, /⭐ \\+888 · 7 цифр/);
assert.match(store, /⭐ Звёзды Veygram/);
assert.doesNotMatch(store, /shop_names|Юзернеймы/);

assert.match(bot, /100 ⭐ \\/ 120 ₽/);
assert.match(bot, /75 ⭐ \\/ 80 ₽/);
assert.match(bot, /FAKE/);
assert.match(bot, /SCAM/);
assert.match(bot, /100 ⭐ \\/ 120 ₽/);
assert.match(bot, /30 ⭐ \\/ 30 ₽/);
assert.match(bot, /mark_buy:CHECK/);
assert.match(bot, /mark_buy:FAKE/);
assert.match(bot, /mark_buy:SCAM/);
assert.match(bot, /Стоимость пакетов пока уточняется/);
assert.match(bot, /Цена:<\\/b> уточняется у продавца/);
assert.match(bot, /stars_order:1000/);
assert.match(bot, /stars_order:10000/);
assert.match(bot, /stars_order:50000/);
assert.match(bot, /stars_custom/);
assert.match(bot, /Связаться с продавцом/);
assert.ok(bot.includes('бесплатный номер для входа: +7, +1 или +380'), 'customer onboarding must mention all free prefixes');
assert.match(bot, /Назад в магазин/);

assert.match(server, /callback_data: 'p:7'/);
assert.match(server, /callback_data: 'p:1'/);
assert.match(server, /callback_data: 'p:380'/);
assert.ok(server.includes('/^p:(?:1|7|380)$/'), 'all three prefixes must be accepted');
assert.ok(server.includes('380\\\\d{9}'), '+380 numbers must pass validation');
assert.match(server, /prefix === '380'/);

assert.match(bot, /getVeygramUsername/);
assert.match(bot, /source='veygram_marketplace'/);
assert.match(bot, /Telegram username:/);
assert.doesNotMatch(bot, /Veygram username: '\\+\\(linked\\?\\.username/);
assert.match(bot, /authBotUrl/);
assert.match(bot, /Выбрать бесплатный номер/);
assert.match(server, /authBotToken: BOT_TOKEN/);

console.log('Veygram Bot catalog, pricing, identity and onboarding smoke test passed.');
