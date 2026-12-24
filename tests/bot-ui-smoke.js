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
assert.ok(menu.includes("[{text:'🛍 Магазин',callback_data:'catalog'},{text:'🎟 Промокод',callback_data:'promo'}]"),
  'registered home must have the two agreed primary actions on one row');
assert.ok(!/Мои покупки|Поддержка|Мои обращения|История промокодов|Профиль/.test(menu));
assert.ok(menu.includes("{text:'📘 Правила Veygram',callback_data:'rules'}"), 'registered home must expose rules clearly without crowding primary actions');
assert.ok(bot.includes("{text:'📘 Правила Veygram',callback_data:'rules'}"), 'first-run welcome menu must expose rules too');
assert.ok(bot.includes("Номер для входа: <code>") && bot.includes("esc(linked.phone)"), 'registered home must show the selected free number clearly');
assert.ok(!bot.includes('copy_text:') && !bot.includes('Скопировать номер'), 'home must not show a copy-number action');

const storeStart = bot.indexOf('const store=async msg=>');
const storeEnd = bot.indexOf('const requireUser=', storeStart);
const store = bot.slice(storeStart, storeEnd);
for (const value of ['Анонимные номера', 'Veygram Stars', 'Верификация',
  'shop_numbers', 'shop_stars', 'shop_verify']) {
  assert.ok(store.includes(value), 'missing store category button: ' + value);
}
for (const value of ['shop_numbers_7', 'mark_buy:FAKE', 'mark_buy:SCAM', 'mark_buy:CHECK',
  'Метка FAKE · 30 ⭐ / 30 ₽', 'Метка SCAM · 30 ⭐ / 30 ₽', 'Галочка · 100 ⭐ / 120 ₽']) {
  assert.ok(bot.includes(value), 'missing category product or purchase route: ' + value);
}
assert.ok(store.includes("callback_data:'shop_numbers'") && store.includes("callback_data:'shop_stars'") &&
  store.includes("callback_data:'shop_verify'"),
  'store must show three category navigation buttons on one visual card');
assert.ok(store.includes('Здесь собраны цифровые товары для аккаунта') && store.includes('покажем доступные варианты и стоимость'), 'store copy must explain what the categories contain without filler');
assert.ok(!/text:'[^']*[✓✦👑⭐+]/.test(store), 'category labels must not have decorative symbols');

assert.ok(!store.includes('for(const item of categories)') && !store.includes('await photoCard(chat,null,art'),
  'opening the store must not spam multiple category messages');
assert.ok(bot.includes("if(d==='shop_verify')return photoCard(chat,msg,SHOP_ART.verify") && bot.includes("rules: artUrl('/bot-art/rules.jpg')") && bot.includes("promo: artUrl('/bot-art/promo.jpg')"), 'verification, rules and promo categories must each use dedicated cover art');
assert.ok(bot.includes("rules: artUrl('/bot-art/rules.jpg')") && bot.includes("promo: artUrl('/bot-art/promo.jpg')"), 'rules and promo must each use dedicated cover images');
assert.ok(bot.includes("if(d==='rules')return photoCard(chat,msg,SHOP_ART.rules") && bot.includes("if(d==='promo'){customerStates.set(tgId,{type:'promo'});return photoCard(chat,msg,SHOP_ART.promo"), 'rules and promo screens must render separate image cards');
assert.ok(bot.includes("if(d==='shop_numbers'||d==='anon')return photoCard"), 'numbers must open a category page before the digit choices');
assert.ok(bot.includes("callback_data:'shop_numbers_4'") && bot.includes("callback_data:'shop_numbers_7'"), 'numbers category must offer both digit lengths');
assert.ok(bot.includes("if(d==='shop_verify')") && bot.includes('Отметка верификации — Галочка') && bot.includes('Метка профиля SCAM') && bot.includes('Метка профиля FAKE'), 'verification must open its own category screen and use explicit product names');
assert.ok(bot.includes("Метка SCAM · 30 ⭐ / 30 ₽") && bot.includes("Метка FAKE · 30 ⭐ / 30 ₽") && bot.includes("Галочка · 100 ⭐ / 120 ₽"), 'verification must contain all three products');
assert.ok(!bot.includes('shop_marks') && !bot.includes('Знаки'), 'there must be no separate marks category or route');

assert.ok(bot.includes("const ART_VERSION = '20261224-veygram-final-12'") && bot.includes("const artUrl = path => ART_BASE_URL + path + '?v=' + ART_VERSION"),
  'all storefront artwork URLs must be versioned to bypass Telegram cached images');
assert.ok(server.includes("welcome.jpg?v=20261224-veygram-final-12"),
  'first-run login artwork must also use the refreshed image URL');
assert.ok(bot.includes("callback_data:'bproduct:'+p.code+':'+(digits||'')") && bot.includes("const rows=r.rows.map(p=>{"), 'number choices must open the matching product details screen');
assert.ok(bot.includes("callback_data:'bcheckout:'+p.code+':'+(digits||'')") && bot.includes("if(d.startsWith('bcheckout:'))"), 'details must lead to a distinct checkout step');
assert.ok(bot.includes("Never fall back to editMessageCaption here"), 'failed image edits must not leave the previous section image in place');
assert.ok(bot.includes("if(/^\\/(?:start|menu)(?:@\\w+)?(?:\\s|$)/.test(text))"), 'start and menu commands must accept bot usernames and deep-link payloads');
assert.ok(bot.includes('async function photoCard'), 'shop must render native Telegram photo cards');
assert.ok(bot.includes("customer('sendPhoto'"), 'shop cards must use sendPhoto');
assert.ok(bot.includes("customer('editMessageMedia'"), 'shop navigation must replace photo cards in place');
assert.ok(!bot.includes("customer('editMessageCaption'"), 'failed photo edits must replace the card instead of keeping a stale image');
assert.ok(!bot.includes('copy_text:') && !bot.includes('Скопировать номер'), 'registered home must not provide a copy-number button');
assert.ok(bot.includes("esc(linked.phone)"), 'registered home must show the actual number');
assert.ok(bot.includes('const rows=r.rows.map(p=>{'),
  'number catalogue must map each SKU to a distinct selectable row');
assert.ok(bot.includes('const rows=r.rows.map(p=>{') && bot.includes('return photoCard(chat,msg,art,caption,rows)'),
  'number catalogue must render one category card with a compact list instead of one photo per SKU');
assert.ok(bot.includes("artUrl('/bot-art/product/'+p.product_type+'/'+encodeURIComponent(p.code)+'.png')"),
  'product detail must reuse its matching SKU image');
assert.ok(bot.includes("String(p.title)+' · '+priceLine"), 'each selectable number row must show its own price');
assert.ok(bot.includes("callback_data:'bproduct:'+p.code"), 'SKU card must open matching product details');
assert.ok(bot.includes("text:'Купить · связаться с продавцом'") || bot.includes("text:'Связаться с продавцом'"),
  'purchase flow must lead to the seller');

assert.ok(server.includes('await productArt.getProductArt') && server.includes('await productArt.getCoverArt'), 'server must render high-resolution product and cover artwork');
assert.ok(server.includes('productArtMatch') && server.includes('await productArt.getProductArt'), 'server must expose the product artwork route');
assert.ok(art.includes('function getProductArt(kind,code)'), 'legacy art renderer remains available');
assert.ok(productArt.includes('sharp(Buffer.from(makeSvg(type, code)))'), 'product renderer must rasterize crisp SVG artwork');
assert.ok(productArt.includes('cache.set(key') && productArt.includes('async function getCoverArt'), 'product and cover artwork must be cached and available');
assert.ok(productArt.includes('text x="600" y="92"') && productArt.includes('linearGradient id="metal"') && !productArt.includes('ЦИФРОВЫЕ ТОВАРЫ VEYGRAM'), 'product art must use the Russian Veygram design system');
assert.ok(productArt.includes("k === 'SCAM' || k === 'SKAM'") && productArt.includes("'SCAM'"), 'SCAM must have its own correctly spelled artwork');
assert.ok(productArt.includes("rules:['profile_decoration','RULES']") && productArt.includes("promo:['profile_decoration','PROMO']") && productArt.includes("verify:['profile_decoration','VERIFY_CATEGORY']"), 'rules, promo and verification category must each have distinct artwork');
assert.ok(productArt.includes("k.match(/^ANON_(888\\d{4}|888\\d{7})$/)"),
  'each anonymous-number image must identify the exact 4- or 7-digit SKU');
assert.ok(productArt.includes("numberValue = numberMatch ? '+' + numberMatch[1] : '+888'"),
  'anonymous-number artwork must display the actual purchased number, not a generic cover');
assert.ok(bot.includes("callback_data:'bproduct:'+p.code+':'+(digits||'')"),
  'opening a number product must preserve the selected 4/7-digit category');
assert.ok(bot.includes("const productParts=d.split(':')") && bot.includes("[productParts[1]]"),
  'product detail callback must extract the SKU separately from the digit-filter context');
assert.ok(bot.includes("const backList=p.product_type==='anonymous_number'"),
  'returning from a number detail must go back to the same digit category');
assert.ok(!bot.includes('images.unsplash.com') && !bot.includes('nshrawards.com'),
  'bot must not depend on third-party stock image hosts');

for (const value of ['FAKE', 'SCAM', '30 ⭐ / 30 ₽',
  'mark_buy:CHECK', 'stars_order:1000', 'stars_order:10000', 'stars_order:50000', 'stars_custom']) {
  assert.ok(bot.includes(value), 'missing agreed catalog item or price: ' + value);
}
assert.ok(bot.includes('не является SIM-картой и не принимает SMS'),
  '+888 must be described as internal Veygram numbers, not SIMs');
assert.ok(!bot.includes('[впиши свой Veygram username]'), 'seller checkout must not contain a username placeholder');
assert.ok(bot.includes("const sellerContactText = (productTitle, paymentMethod='(укажи удобный способ оплаты)')") && bot.includes("Мой Veygram username: (укажу здесь)\\nМой Telegram:") && bot.includes("Способ оплаты: '+paymentMethod"), 'seller contact text must use the requested buyer-fillable Veygram username and payment fields');
assert.ok(bot.includes("from.username?'@'+from.username:'(username не указан)'") && bot.includes("sellerContactText(r.title)") && bot.includes("paymentMethod='(укажи удобный способ оплаты)'"), 'seller contact text must insert Telegram username and leave payment method for the buyer');
assert.ok(!bot.includes('orderIdentity') && !bot.includes('getVeygramUsername'), 'seller message must not replace the buyer-entered Veygram username with database identity fields');
assert.ok(bot.includes("artUrl('/bot-art/product/'+p.product_type+'/'+encodeURIComponent(p.code)+'.png')"), 'each selected number detail must use its own matching artwork');
assert.ok(bot.includes("rouletteCard(d==='shop_numbers_4'?4:7,msg)") && bot.includes('ensureNumberStock=async digits') && bot.includes('crypto.randomInt(0,10**digits)'), '4- and 7-digit choices must open the live roulette picker');
assert.ok(bot.includes("if(d.startsWith('roulette_spin:'))") && bot.includes('ORDER BY random() LIMIT 1') && bot.includes('Крутить ещё') && bot.includes('Купить этот номер'), 'roulette must animate, select one real available SKU, and offer purchase');
assert.ok(bot.includes('setTimeout(resolve,130+i*35)') && bot.includes("callback_data:'bproduct:'+p.code+':'+digits"), 'roulette animation must finish on the selected SKU detail flow');
assert.ok(bot.includes("length(regexp_replace(title,'[^0-9]','','g'))=3+$2") && bot.includes("length(regexp_replace(title,'[^0-9]','','g'))=3+$1"), 'four- and seven-digit number filters must use the exact suffix length');
assert.ok(bot.includes("SELECT count(*)::int n FROM bot_products"), 'number catalogue must paginate the complete live inventory');
assert.ok(!bot.includes('LIMIT 50'), 'number catalogue must not impose a 50-item limit');
assert.ok(bot.includes("artUrl('/bot-art/product/stars/STARS_'+amount+'.png')"), 'each Stars package must show its own quantity in the artwork');
assert.ok(bot.includes("return photoCard(chat,null,artUrl('/bot-art/product/stars/STARS_'+amount+'.png')"),
  'custom Stars quantities must also receive a matching product image');

assert.ok(server.includes("const askCountry = chat => tg('sendPhoto'") && server.includes("callback_data: 'p:380'"), 'first launch must show a visual card with +7, +1 and +380 choices');
assert.ok(bot.includes('Выбрать бесплатный номер') || bot.includes('Получить бесплатный номер'),
  'new users must have a registration path');

assert.ok(bot.includes('Коды входа приходят в этот чат. Здесь можно выбрать товары для профиля и оформить заказ.') && bot.includes('В магазине доступны номера +888, Veygram Stars и отметки профиля.'), 'home screen must provide useful next-step context');
assert.ok(bot.includes("'<b>🎟 Промокод</b>\\n\\nОтправь код одним сообщением.'") && !bot.includes('проверит срок действия и условия активации'), 'promo screen must stay concise and avoid unnecessary detail');
assert.ok(bot.includes('До оплаты согласуй итоговую цену, способ оплаты и порядок получения товара.') && bot.includes('Не оплачивай заказ по ссылкам от посторонних лиц.'), 'rules must clearly explain purchase and account safety');
assert.ok(bot.includes("const ART_VERSION = '20261224-veygram-final-12'") && server.includes('welcome.jpg?v=20261224-veygram-final-12'), 'refreshed artwork must use a new cache version in the bot and login screen');
console.log('Veygram visual storefront smoke test passed.');

const verifyStart = bot.indexOf("if(d==='shop_verify')return photoCard");
const verifyEnd = bot.indexOf("if(d.startsWith('mark_buy:'))", verifyStart);
const verifyScreen = bot.slice(verifyStart, verifyEnd);
assert.ok(verifyScreen.includes("Галочка · 100 ⭐ / 120 ₽") && !verifyScreen.includes("Галочка · верификация"), 'the checkmark button must say Галочка without repeating verification');
assert.ok(productArt.includes('width="1920" height="1080"'), 'Veygram artwork must render in Full HD');
assert.ok(productArt.includes('x="68" y="218" width="142" height="230"') && productArt.includes('stroke-dasharray="3 18"') && productArt.includes('EXCLUSIVE')===false, 'product artwork must include richer side panels, orbit rings and decorative highlights');
