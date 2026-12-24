'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');

const bot = fs.readFileSync(require.resolve('../bot-system'), 'utf8');
const server = fs.readFileSync(require.resolve('../server'), 'utf8');

const menuStart = bot.indexOf('const menu=[');
const menuEnd = bot.indexOf('const homeText=', menuStart);
assert.ok(menuStart >= 0 && menuEnd > menuStart, 'customer menu must exist');
const menu = bot.slice(menuStart, menuEnd);
assert.ok(menu.includes('Магазин'));
assert.ok(menu.includes('Промокод'));
assert.ok(!/Мои покупки|Поддержка|Мои обращения|История промокодов|Профиль/.test(menu));

const storeStart = bot.indexOf('const store=msg=>');
const storeEnd = bot.indexOf('const requireUser=', storeStart);
const store = bot.slice(storeStart, storeEnd);
for (const value of ['shop_numbers_4', 'shop_numbers_7', 'shop_stars', 'shop_marks',
  '+888 · 4 цифры', '+888 · 7 цифр', '⭐ Звёзды Veygram']) {
  assert.ok(store.includes(value), 'missing store item: ' + value);
}
assert.ok(!store.includes('shop_names') && !store.includes('Юзернеймы'));
assert.ok(bot.includes('async function photoCard'), 'shop must render native Telegram photo cards');
assert.ok(bot.includes("customer('sendPhoto'"), 'shop cards must use sendPhoto');
assert.ok(bot.includes("customer('editMessageMedia'"), 'shop navigation must replace the photo card in place');

for (const value of ['100 ⭐ / 120 ₽', '75 ⭐  ·  80 ₽', 'FAKE', 'SKAM',
  '30 ⭐ / 30 ₽', 'mark_buy:CHECK', 'mark_buy:FAKE', 'mark_buy:SKAM',
  'Стоимость и способ оплаты уточняются у продавца', 'Цена:</b> уточняется у продавца',
  'stars_order:1000', 'stars_order:10000', 'stars_order:50000', 'stars_custom',
  'Связаться с продавцом', '‹ Все категории']) {
  assert.ok(bot.includes(value), 'missing product/catalog content: ' + value);
}
assert.ok(bot.includes('бесплатный номер для входа: +7, +1 или +380'));

for (const value of ["callback_data: 'p:7'", "callback_data: 'p:1'",
  "callback_data: 'p:380'", "prefix === '380'"]) {
  assert.ok(server.includes(value), 'missing onboarding option: ' + value);
}
assert.ok(server.includes('380\\d{9}'), '+380 numbers must pass validation');

for (const value of ['Твой номер:', 'Veygram username: [впиши свой Veygram username]', 'Telegram username:',
  'Telegram username:', 'authBotUrl', 'Выбрать бесплатный номер']) {
  assert.ok(bot.includes(value), 'missing identity/onboarding logic: ' + value);
}
assert.ok(server.includes('authBotToken: BOT_TOKEN'));
const identityStart = bot.indexOf('const orderIdentity = async');
const identityEnd = bot.indexOf('async function createSupport', identityStart);
const identity = bot.slice(identityStart, identityEnd);
assert.ok(!identity.includes('Veygram ID:') && !identity.includes('Telegram ID:'), 'seller identity must not expose numeric IDs');
assert.ok(identity.includes('[впиши свой Veygram username]'));
assert.ok(identity.includes('telegramUser?.username'));

console.log('Veygram Bot catalog, pricing, identity and onboarding smoke test passed.');
