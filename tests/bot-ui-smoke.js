'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const bot = fs.readFileSync(require.resolve('../bot-system'), 'utf8');
const server = fs.readFileSync(require.resolve('../server'), 'utf8');
const art = fs.readFileSync(require.resolve('../bot-art'), 'utf8');
const productArt = fs.readFileSync(require.resolve('../bot-product-art'), 'utf8');

const menuStart = bot.indexOf('const menu=[');
const menuEnd = bot.indexOf('const registered=', menuStart);
assert.ok(menuStart >= 0 && menuEnd > menuStart, 'home menu must exist');
const menu = bot.slice(menuStart, menuEnd);
assert.ok(menu.includes("[{text:'🛍 Магазин',callback_data:'catalog'}]") &&
  menu.includes("[{text:'🎟 Промокод',callback_data:'promo'}]") &&
  menu.includes("[{text:'📘 Правила Veygram',callback_data:'rules'}]"),
  'home menu actions must be separated into clean rows with breathing room');
assert.ok(!/Мои покупки|Поддержка|Мои обращения|История промокодов|Профиль/.test(menu));
assert.ok(bot.includes("Номер для входа: <code>") && bot.includes("esc(linked.phone)"),
  'registered home must show the selected free number clearly');
assert.ok(bot.includes('━━━━━━━━━━━━━━') && bot.includes('Выбери нужный раздел ниже.'),
  'home copy must use clear visual spacing and concise descriptions');
assert.ok(!bot.includes('copy_text:') && !bot.includes('Скопировать номер'));

const storeStart = bot.indexOf('const store=async msg=>');
const storeEnd = bot.indexOf('const requireUser=', storeStart);
const store = bot.slice(storeStart, storeEnd);
for (const value of ['Анонимные номера', 'Veygram Stars', 'Верификация',
  'shop_numbers', 'shop_stars', 'shop_verify']) {
  assert.ok(store.includes(value), 'missing store category button: ' + value);
}
assert.ok(store.includes("callback_data:'shop_numbers'") &&
  store.includes("callback_data:'shop_stars'") &&
  store.includes("callback_data:'shop_verify'"),
  'store must show all categories on one visual card');
for (const value of ['shop_numbers_7', 'mark_buy:FAKE', 'mark_buy:SCAM', 'mark_buy:CHECK',
  'Метка FAKE · 30 ⭐ / 30 ₽', 'Метка SCAM · 30 ⭐ / 30 ₽', 'Галочка · 100 ⭐ / 120 ₽']) {
  assert.ok(bot.includes(value), 'missing category product or purchase route: ' + value);
}
assert.ok(!/text:'[^']*[✓✦👑⭐+]/.test(store), 'category labels must not have decorative symbols');

assert.ok(bot.includes('async function photoCard') &&
  bot.includes("customer('editMessageMedia'") &&
  bot.includes("// The only sendPhoto path is the first /start response") &&
  bot.includes("if (!msg.photo?.length) throw new Error") &&
  !bot.includes("replacing the card") &&
  !bot.includes("const replacement = await send"),
  'button navigation must edit the original photo card and must never replace it with a new message');
assert.ok(bot.includes("customer('editMessageCaption'") &&
  bot.includes("Veygram media edit used same-message caption fallback") &&
  !/if\(!registered && \['catalog','shop_numbers'/.test(bot),
  'shop and promo must remain navigable in the same message even when Telegram rejects media replacement');
assert.ok(bot.includes("A failed edit must never create a replacement message") &&
  !bot.includes("await send(api,chat,text,keyboard)") &&
  !bot.includes("await customer('deleteMessage'"),
  'failed edits must not send a replacement or delete the original card');
assert.ok(bot.includes("const ART_VERSION = '20261225-veygram-refresh-14'"),
  'refreshed artwork must use a new cache version');
assert.ok(art.includes("welcome: {a:[91,78,226],b:[35,174,207]") &&
  art.includes("numbers: {a:[31,151,226],b:[112,91,239]"),
  'cover artwork must use the refreshed Veygram palette');
assert.ok(server.includes('productArtMatch') && server.includes('await productArt.getProductArt') &&
  server.includes('await productArt.getCoverArt'),
  'server must render and expose cover and product artwork');

assert.ok(bot.includes("const sellerContactText = (productTitle, paymentMethod='(не выбран)')") &&
  bot.includes("Юз Veygram: (укажу сам)\\nЮз Telegram: ") &&
  bot.includes("\\nОплата: '+paymentMethod"),
  'seller contact text must include the selected payment method');
assert.ok(bot.includes("sellerContactText(r.title,paymentLabel(r.currency))"),
  'checkout must pass the selected currency into the seller message');
assert.ok(bot.includes("Способ оплаты:</b> '+esc(paymentLabel(r.currency))"),
  'order card must show the chosen payment method');
const checkoutStart = bot.indexOf("if(d.startsWith('bcheckout:'))");
const checkoutEnd = bot.indexOf("if(d.startsWith('bpay:'))", checkoutStart);
assert.ok(checkoutStart >= 0 && checkoutEnd > checkoutStart);
const checkout = bot.slice(checkoutStart, checkoutEnd);
assert.ok(checkout.includes('return photoCard(chat,msg,') && !checkout.includes('return send(customer,chat,'),
  'payment selection must replace the current product card instead of sending a new message');
const requestStart = bot.indexOf('const showRequest=async r=>');
const requestEnd = bot.indexOf("if(q){", requestStart);
const request = bot.slice(requestStart, requestEnd);
assert.ok(request.includes('return photoCard(chat,msg,') && request.includes('sellerUrl(note)'),
  'order confirmation must stay in the same card and link to the seller');

assert.ok(bot.includes("artUrl('/bot-art/product/anonymous_number/ANON_888'+value+'.png')") &&
  bot.includes("artUrl('/bot-art/product/anonymous_number/ANON_888'+suffix+'.png')"),
  'roulette must display changing and final numbers as images');
assert.ok(productArt.includes('stroke-dasharray="5 13"') &&
  art.includes('YOUR UNIQUE NUMBER'),
  'anonymous-number artwork must include a visual roulette wheel');
assert.ok(bot.includes("if(d.startsWith('roulette_spin:'))") &&
  bot.includes('ORDER BY random() LIMIT 1') &&
  bot.includes('Крутить ещё') && bot.includes('Купить этот номер'),
  'roulette must select a real available number and offer purchase or another spin');
assert.ok(productArt.includes("k.match(/^ANON_(888\\d{4}|888\\d{7})$/)") &&
  productArt.includes("numberValue = numberMatch ? '+' + numberMatch[1] : '+888'"),
  'number artwork must display the exact 4- or 7-digit combination');

assert.ok(bot.includes("customerStates.set(tgId,{type:'promo',messageId:msg.message_id})") &&
  bot.includes("edit(customer,chat,state.messageId,'Промокод принят."),
  'promo replies must edit the existing bot card');
assert.ok(bot.includes("customerStates.set(tgId,{type:'custom_stars',messageId:msg.message_id})") &&
  bot.includes("edit(customer,chat,state.messageId,'<b>⭐ Заказ:"),
  'custom Stars checkout must reuse its original card');
assert.ok(bot.includes("customerStates.set(tgId,{type:'support',messageId:msg.message_id})") &&
  bot.includes("edit(customer,chat,state?.messageId||msg.message_id,'Сообщение добавлено"),
  'support acknowledgements must reuse the existing card');

assert.ok(bot.includes("callback_data:'shop_numbers_4'") &&
  bot.includes("callback_data:'shop_numbers_7'"),
  'number category must offer both digit lengths');
assert.ok(bot.includes("length(regexp_replace(title,'[^0-9]','','g'))=3+$2") &&
  bot.includes("length(regexp_replace(title,'[^0-9]','','g'))=3+$1"),
  'four- and seven-digit number filters must use the exact suffix length');
assert.ok(!bot.includes('LIMIT 50'), 'number catalogue must not impose a 50-item limit');
assert.ok(bot.includes('не является SIM-картой и не принимает SMS'),
  '+888 must be described as internal Veygram numbers, not SIMs');
assert.ok(!bot.includes('images.unsplash.com') && !bot.includes('nshrawards.com'),
  'bot must not depend on third-party stock image hosts');
assert.ok(bot.includes("if(d==='rules')return photoCard(chat,msg,SHOP_ART.rules") &&
  bot.includes("if(d==='promo'){customerStates.set(tgId,{type:'promo',messageId:msg.message_id})"),
  'rules and promo must each use dedicated cards');
assert.ok(bot.includes("artUrl('/bot-art/product/'+p.product_type+'/'+encodeURIComponent(p.code)+'.png')"),
  'each product detail must use its matching artwork');

console.log('Veygram visual storefront smoke test passed.');
