'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');

const bot = fs.readFileSync(require.resolve('../bot-system'), 'utf8');
const server = fs.readFileSync(require.resolve('../server'), 'utf8');

const menuStart = bot.indexOf('const menu=[');
const menuEnd = bot.indexOf('const homeText=', menuStart);
assert.ok(menuStart >= 0 && menuEnd > menuStart, 'customer menu must exist');
const menu = bot.slice(menuStart, menuEnd);
assert.ok(menu.includes('🛍 Магазин'));
assert.ok(menu.includes('🛍 Магазин') && menu.includes('🎟 Промокод'), 'main menu must use clear branded action buttons');
assert.ok(menu.includes("[{text:'🛍 Магазин',callback_data:'catalog'},{text:'🎟 Промокод',callback_data:'promo'}]"), 'home must have exactly the two agreed primary actions');
assert.ok(menu.includes('Промокод'));
assert.ok(!menu.includes('Правила'), 'rules must not appear in the main menu');
assert.ok(!/Мои покупки|Поддержка|Мои обращения|История промокодов|Профиль/.test(menu));

const storeStart = bot.indexOf('const store=msg=>');
const storeEnd = bot.indexOf('const requireUser=', storeStart);
const store = bot.slice(storeStart, storeEnd);
for (const value of ['shop_numbers_4', 'shop_numbers_7', 'shop_stars', 'shop_marks',
  '+888 · 4 цифры', '+888 · 7 цифр', '⭐ Звёзды Veygram']) {
  assert.ok(store.includes(value), 'missing store item: ' + value);
}
assert.ok(!store.includes('shop_names') && !store.includes('Юзернеймы'));
assert.ok(!store.includes('Правила магазина'), 'store must not duplicate the rules button');
assert.ok(bot.includes('async function photoCard'), 'shop must render native Telegram photo cards');
assert.ok(bot.includes("customer('sendPhoto'"), 'shop cards must use sendPhoto');
assert.ok(bot.includes("customer('editMessageMedia'"), 'shop navigation must replace the photo card in place');
assert.ok(bot.includes("customer('editMessageCaption'"), 'photo card fallback must edit the existing caption');
assert.ok(bot.includes('SHOP_ART.welcome'), 'main menu must have its own welcome artwork');
assert.ok(bot.includes("copy_text:{text:String(linked.phone)}"), 'registered home must provide a one-tap copy-number action');
assert.ok(bot.includes("📱 <b>Твой номер</b>") && bot.includes("esc(linked.phone)"), 'registered phone number must be shown in the message text');
assert.ok(bot.includes("text:'📋 Скопировать номер'"), 'copy action must have a clear label separate from the number');
assert.ok(bot.includes('Скопировать номер'), 'copy action must be clearly labelled');
assert.ok(bot.includes('Нажми кнопку копирования и вставь номер в Veygram.'), 'home hint must explain one-tap number copying');
assert.ok(bot.includes('Твой профиль — твои правила.'), 'shop landing page must stay concise and friendly');
assert.ok(!store.includes('Это не SIM-карты и они не принимают SMS.'), 'shop landing page must not explain individual products');
assert.ok(bot.includes('После подтверждения заказа и передачи цифрового товара возврат невозможен.'), 'rules page must show the refund policy');
assert.ok(bot.includes("'/bot-art/welcome.jpg'"), 'main menu must use generated Veygram welcome artwork');
assert.ok(bot.includes("'/bot-art/catalog.jpg'"), 'catalog must use store artwork');
assert.ok(bot.includes("'/bot-art/numbers.jpg'"), 'numbers must use +888 artwork');
assert.ok(bot.includes("'/bot-art/stars.jpg'"), 'Stars must use star artwork');
assert.ok(bot.includes("'/bot-art/verify.jpg'"), 'verification must use shield artwork');
assert.ok(!bot.includes('images.unsplash.com') && !bot.includes('nshrawards.com'), 'customer bot must not depend on third-party stock image hosts');
assert.ok(bot.includes('Veygram · твой аккаунт') && bot.includes('Добро пожаловать в Veygram'), 'home screen must distinguish registered and new users');
assert.ok(bot.includes('✓ Отметки профиля'), 'store categories must use a balanced two-column layout');
assert.ok(bot.includes('📱 Получить бесплатный номер'), 'new users must get a clear registration action');
assert.ok(bot.includes('return photoCard(chat,msg,SHOP_ART.welcome,homeText'), 'main menu must render as a photo card');
assert.ok(bot.includes('Магазин Veygram'), 'catalog must use the branded Russian heading');
assert.ok(bot.includes('Твой профиль — твои правила.'), 'store landing card must have a clear visual subtitle');
assert.ok(bot.includes('КОЛЛЕКЦИОННЫЙ НОМЕР +888'), 'number category must use a distinct product-card heading');
assert.ok(bot.includes('Each product is its own Telegram photo card'), 'each catalog item must render as a separate Telegram product card');
assert.ok(bot.includes('/bot-art/product/'), 'catalog and details must use SKU-specific artwork URLs');
assert.ok(server.includes('botArt.getProductArt'), 'server must render product-specific artwork');
assert.ok(bot.includes("text:'Знак FAKE'") && bot.includes("text:'Галочка ✓'"), 'store must expose separate visual product entries');
assert.ok(bot.includes("await photoCard(chat,i===0?msg:null,productArt(p),caption,rows)"), 'each SKU must use its own product-code artwork URL');
assert.ok(bot.includes("<b>Цена:</b> '+esc(priceLine)"), 'each product card must show its own price');
assert.ok(bot.includes("callback_data:'bproduct:'+p.code"), 'each product card must open its matching product detail');

assert.ok(bot.includes('не SIM-карта и не номер для получения SMS'), 'anonymous +888 numbers must be described accurately');
assert.ok(bot.includes('Доступны варианты FAKE, SKAM и галочка'), 'verification choices must be explained');

for (const value of ['100 ⭐  ·  120 ₽', '75 ⭐  ·  80 ₽', 'FAKE', 'SKAM',
  '30 ⭐ / 30 ₽', 'mark_buy:CHECK', 'mark_buy:FAKE', 'mark_buy:SKAM',
  'stars_order:1000', 'stars_order:10000', 'stars_order:50000', 'stars_custom',
  'Связаться с продавцом', '‹ Все категории']) {
  assert.ok(bot.includes(value), 'missing product/catalog content: ' + value);
}
assert.ok(bot.includes('доступны коды +7, +1 и +380') || bot.includes('бесплатный номер') || server.includes("callback_data: 'p:7'"), 'welcome/onboarding must explain how to get a free phone number');

for (const value of ["callback_data: 'p:7'", "callback_data: 'p:1'",
  "callback_data: 'p:380'", "prefix === '380'"]) {
  assert.ok(server.includes(value), 'missing onboarding option: ' + value);
}
assert.ok(server.includes('380\\d{9}'), '+380 numbers must pass validation');

for (const value of ['Нажми кнопку копирования и вставь номер в Veygram.', 'Veygram username: [впиши свой Veygram username]', 'Telegram username:',
  'authBotUrl', 'Выбрать бесплатный номер']) {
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
