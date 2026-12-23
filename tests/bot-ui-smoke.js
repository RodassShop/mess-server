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
assert.match(menu, /Мои покупки/);
assert.match(menu, /Поддержка/);
assert.doesNotMatch(menu, /Профиль|profile/);

const storeStart = bot.indexOf('const store=id=>');
const storeEnd = bot.indexOf('const requireUser=', storeStart);
const store = bot.slice(storeStart, storeEnd);
assert.match(store, /shop_numbers/);
assert.match(store, /shop_stars/);
assert.match(store, /shop_marks/);
assert.doesNotMatch(store, /shop_names|Юзернеймы/);

assert.match(bot, /Купить навсегда/);
assert.match(bot, /sellerUrl\('Здравствуйте! Хочу купить анонимный номер \+888 Veygram навсегда\.'/);
assert.match(bot, /products\('profile_decoration'\)/);
assert.doesNotMatch(bot, /callback_data:'profile'|callback_data:'shop_names'/);

assert.match(server, /callback_data: 'p:7'/);
assert.match(server, /callback_data: 'p:1'/);
assert.match(server, /callback_data: 'p:380'/);
assert.ok(server.includes('/^p:(?:1|7|380)$/'), 'all three prefixes must be accepted');
assert.ok(server.includes('380\\\\d{9}'), '+380 numbers must pass validation');
assert.match(server, /prefix === '380'/);

console.log('Veygram Bot UI and three free number prefixes smoke test passed.');
