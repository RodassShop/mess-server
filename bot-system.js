// Separate customer-facing Veygram Bot and owner-only Veygram Admin.
// Existing login-code bot (BOT_TOKEN) remains untouched.
'use strict';
const crypto = require('crypto');
const shop = require('./shop');
const settings = require('./settings');
const { relay } = require('./relay');
const { createAdminHandler } = require('./admin-bot');

function withoutPremiumEmoji(body) {
 const fallback = {...body};
 if (typeof fallback.text === 'string') {
 fallback.text = fallback.text.replace(/<tg-emoji\b[^>]*>([\s\S]*?)<\/tg-emoji>/g, '$1');
 }
 if (fallback.reply_markup?.inline_keyboard) {
 fallback.reply_markup = {
 ...fallback.reply_markup,
 inline_keyboard: fallback.reply_markup.inline_keyboard.map(row =>
 row.map(button => {
 if (!button || typeof button !== 'object') return button;
 const clean = {...button};
 delete clean.icon_custom_emoji_id;
 return clean;
 })
 )
 };
 }
 return fallback;
}

function makeBotApi(token, api) {
 return async (method, body) => {
 if (!token) throw new Error('Bot token is not configured');
 if ((method === 'sendMessage' || method === 'editMessageText') && typeof body?.text === 'string' && !body.parse_mode) {
 body = {...body, text:veygramPremiumText(esc(body.text)), parse_mode:'HTML'};
 }
 if (body?.reply_markup?.inline_keyboard) {
 body = {...body, reply_markup:{...body.reply_markup, inline_keyboard:veygramPremiumKeyboard(body.reply_markup.inline_keyboard)}};
 }
 const post = async payload => {
 const r = await fetch(`${api}/bot${token}/${method}`, {
 method: 'POST', headers: {'content-type':'application/json'},
 body: JSON.stringify(payload)
 });
 return r.json();
 };
 let data = await post(body);
 if (!data.ok) {
 const hasPremiumEmoji = JSON.stringify(body).includes('<tg-emoji') || JSON.stringify(body).includes('icon_custom_emoji_id');
 if (hasPremiumEmoji) {
 const fallback = withoutPremiumEmoji(body);
 const retry = await post(fallback);
 if (retry.ok) return retry.result;
 throw new Error(retry.description || data.description || `Telegram ${method} failed`);
 }
 throw new Error(data.description || `Telegram ${method} failed`);
 }
 return data.result;
 };
}
const esc = s => String(s ?? '').replace(/[<>&]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));

// Veygram Bot uses plain text buttons and messages; no Premium Emoji dependency.
function veygramPremiumText(value) {
  return String(value ?? '');
}
function veygramButtonEmoji() {
  return null;
}
function veygramPremiumKeyboard(rows) {
  return (rows || []).map(row => row.map(button => {
    if (!button || typeof button !== 'object') return button;
    const clean = {...button};
    delete clean.icon_custom_emoji_id;
    return clean;
  }));
}

const kb = rows => ({inline_keyboard: veygramPremiumKeyboard(rows)});
const money = (v,c) => `${v} ${c || ''}`.trim();

// Stable public cover artwork for Telegram's native photo-card messages.
const ART_BASE_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || 'https://veygram.onrender.com').replace(/\/+$/, '');
const ART_VERSION = '20261224-veygram-final-08';
const artUrl = path => ART_BASE_URL + path + '?v=' + ART_VERSION;
const SHOP_ART = {
 welcome: artUrl('/bot-art/welcome.jpg'),
 catalog: artUrl('/bot-art/catalog.jpg'),
 numbers: artUrl('/bot-art/numbers.jpg'),
 stars: artUrl('/bot-art/stars.jpg'),
 verify: artUrl('/bot-art/verify.jpg'),
 rules: artUrl('/bot-art/rules.jpg'),
 promo: artUrl('/bot-art/promo.jpg'),
};

function createBotHandlers(pool, {customerToken, adminToken, adminId, adminPhone, authBotToken, tgApi='https://api.telegram.org', onStarsCredit=()=>{}, grantPremium=async()=>false}={}) {
 const customer = makeBotApi(customerToken, tgApi);
 const admin = makeBotApi(adminToken, tgApi);
 const customerStates = new Map();
 let authBotLinkPromise;
 const authBotUrl = async () => {
  if (!authBotToken) return null;
  if (!authBotLinkPromise) authBotLinkPromise = fetch(tgApi+'/bot'+authBotToken+'/getMe')
   .then(r=>r.json()).then(r=>r.ok&&r.result?.username?'https://t.me/'+r.result.username+'?start=choose_number':null).catch(()=>null);
  return authBotLinkPromise;
 };
 const sendFile = (chatId, message, toCustomer) => relay({api:tgApi, fromToken:toCustomer?adminToken:customerToken, toToken:toCustomer?customerToken:adminToken, chatId, message});
 const { onAdmin, notify } = createAdminHandler(pool, {admin, customer, sendFile, adminId, adminPhone, onStarsCredit, grantPremium});

 async function send(api, chat, text, keyboard) {
 return api('sendMessage', {chat_id:chat, text:veygramPremiumText(text), parse_mode:'HTML',
 ...(keyboard ? {reply_markup:kb(keyboard)} : {})});
 }
 async function edit(api, chat, messageId, text, keyboard) {
 const payload = {chat_id:chat,message_id:messageId,text:veygramPremiumText(text),parse_mode:'HTML',
 reply_markup:kb(keyboard || [[{text:'Меню',callback_data:'home'}]])};
 try { return await api('editMessageText', payload); }
 catch (error) {
  try { return await api('editMessageCaption', {chat_id:chat,message_id:messageId,
   caption:veygramPremiumText(text),parse_mode:'HTML',reply_markup:payload.reply_markup}); }
  catch { return send(api,chat,text,keyboard); }
 }
 }
 async function photoCard(chat, msg, photo, caption, keyboard) {
  const reply_markup = kb(keyboard || [[{text:'‹ В магазин',callback_data:'catalog'}]]);
  const media = {type:'photo',media:photo,caption:veygramPremiumText(caption),parse_mode:'HTML'};
  if (msg?.message_id) {
   if (msg.photo?.length) {
    try { return await customer('editMessageMedia',{chat_id:chat,message_id:msg.message_id,media,reply_markup}); }
    catch (error) { console.error('Shop card media edit failed:',error.message); }
    try { return await customer('editMessageCaption',{chat_id:chat,message_id:msg.message_id,caption:veygramPremiumText(caption),parse_mode:'HTML',reply_markup}); }
    catch (error) { console.error('Shop card caption edit failed:',error.message); }
   }
   try { return await customer('editMessageText',{chat_id:chat,message_id:msg.message_id,text:veygramPremiumText(caption),parse_mode:'HTML',reply_markup}); }
   catch (error) { console.error('Shop card text edit failed:',error.message); return null; }
  }
  try { return await customer('sendPhoto',{chat_id:chat,photo,caption:veygramPremiumText(caption),parse_mode:'HTML',reply_markup}); }
  catch (error) {
   console.error('Shop card photo delivery failed:',error.message);
   return send(customer,chat,caption,keyboard || [[{text:'‹ В магазин',callback_data:'catalog'}]]);
  }
 }
 async function getCatalog() {
 const r = await pool.query(`SELECT code,title,description,price,currency,item_type,quantity_available
 FROM catalog_items WHERE active=TRUE ORDER BY id DESC`);
 return r.rows;
 }
 async function userByTg(tgId) {
 const r = await pool.query(`SELECT id,name,username,phone FROM users WHERE id=$1 LIMIT 1`,[String(tgId)]);
 return r.rows[0] || null;
 }
 async function createSupport(userId, text, msg) {
 const c = await pool.connect();
 try {
 await c.query('BEGIN');
 let ticket = await c.query(`SELECT id FROM support_tickets WHERE user_id=$1 AND status IN ('open','in_progress') ORDER BY id DESC LIMIT 1 FOR UPDATE`,[String(userId)]);
 let id=ticket.rows[0]?.id;
 if (!id) {
 const t=await c.query(`INSERT INTO support_tickets(user_id,status,subject) VALUES($1,'open',$2) RETURNING id`,[String(userId),String(text||'Обращение').slice(0,120)]);
 id=t.rows[0].id;
 }
 await c.query(`INSERT INTO support_messages(ticket_id,sender_type,message_type,text,file_id,metadata)
 VALUES($1,'user',$2,$3,$4,$5::jsonb)`,[id,msg?.photo?'photo':msg?.video?'video':msg?.document?'document':msg?.voice?'voice':msg?.audio?'audio':msg?.animation?'animation':msg?.video_note?'video_note':'text',String(text||''),msg?.photo?.slice(-1)[0]?.file_id||msg?.video?.file_id||msg?.document?.file_id||msg?.voice?.file_id||msg?.audio?.file_id||msg?.animation?.file_id||msg?.video_note?.file_id||null,JSON.stringify({telegram_chat_id:msg?.chat?.id})]);
 await c.query('COMMIT'); return id;
 } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
 }

 async function onCustomer(up) {
 const m=up.message, q=up.callback_query, msg=m||q?.message, from=m?.from||q?.from;
 if(!msg||!from)return;
 const chat=msg.chat.id,tgId=String(from.id);
 const seller=settings.get('seller');
 const sellerUrl = text => 'https://t.me/'+seller+'?text='+encodeURIComponent(text);
 const sellerContactText = (productTitle, paymentMethod='(укажи удобный способ оплаты)') => 'Здравствуйте! Хочу оформить покупку в Veygram: '+productTitle+'\n\nМой Veygram username: (укажу здесь)\nМой Telegram: '+(from.username?'@'+from.username:'(username не указан)')+'\nСпособ оплаты: '+paymentMethod;
 const paymentLabel = currency => currency==='RUB'?'₽':currency==='XTR'?'Telegram Stars':currency==='TON'?'TON':'(способ оплаты)';
 const priceText=(v,c)=>c==='RUB'?v+' ₽':c==='XTR'?v+' Telegram Stars':v+' TON';
 const linked=await userByTg(tgId);
 const menu=[
 [{text:'🛍 Магазин',callback_data:'catalog'},{text:'🎟 Промокод',callback_data:'promo'}],
 [{text:'📘 Правила Veygram',callback_data:'rules'}],
 ];
 const registered=!!(linked&&linked.phone);
 const homeText=registered
  ? '<b>Твой Veygram 👋</b>\nНомер для входа: <code>'+esc(linked.phone)+'</code>\nКод подтверждения придёт сюда.'
  : '<b>Добро пожаловать в Veygram</b> 👋\nВыбери бесплатный номер для входа в приложение. После регистрации здесь появится твой номер.';
  const home=async (id,msg)=>{
   if(registered) return photoCard(chat,msg,SHOP_ART.welcome,homeText,[
    ...menu
   ]);
   const auth=await authBotUrl();
   const rows=auth
    ? [[{text:'🛍 Магазин',callback_data:'catalog'},{text:'🎟 Промокод',callback_data:'promo'}],[{text:'📘 Правила Veygram',callback_data:'rules'}],[{text:'📱 Получить бесплатный номер',url:auth}]]
    : [[{text:'🛍 Магазин',callback_data:'catalog'},{text:'🎟 Промокод',callback_data:'promo'}],[{text:'📘 Правила Veygram',callback_data:'rules'}]];
   return photoCard(chat,msg,SHOP_ART.welcome,homeText,rows);
  };
  const store=async msg=>photoCard(chat,msg,SHOP_ART.catalog,
   '🛍 <b>Магазин Veygram</b>\n<i>Выбери, что хочешь добавить в свой профиль.</i>',
   [
    [{text:'Анонимные номера',callback_data:'shop_numbers'}],
    [{text:'Veygram Stars',callback_data:'shop_stars'}],
    [{text:'Верификация',callback_data:'shop_verify'}],
    [{text:'‹ Главное меню',callback_data:'home'}]
   ]);
  const requireUser=async()=>{
 if(linked&&linked.phone)return linked;
 const auth=await authBotUrl();
 const rows=auth?[[{text:'Выбрать бесплатный номер',url:auth}],[{text:'Главное меню',callback_data:'home'}]]:[[{text:'Главное меню',callback_data:'home'}]];
 await send(customer,chat,'Сначала выбери бесплатный номер Veygram: +7, +1 или +380. Открой бот авторизации, выбери код страны и вернись сюда.',rows);
 return null;
 };
 const ensureNumberStock=async digits=>{
  const countAvailable=async()=>{
   const r=await pool.query("SELECT count(*)::int n FROM bot_products WHERE product_type='anonymous_number' AND active=TRUE AND (quantity_available IS NULL OR quantity_available>0) AND regexp_replace(title,'[^0-9]','','g') LIKE '888%' AND length(regexp_replace(title,'[^0-9]','','g'))=3+$1",[digits]);
   return r.rows[0].n;
  };
  let available=await countAvailable();
  // Fill the visible page with unique internal Veygram numbers; no fixed catalogue cap.
  for(let attempt=0;available<8&&attempt<500;attempt++){
   const suffix=String(crypto.randomInt(0,10**digits)).padStart(digits,'0');
   const phone='+888'+suffix;
   const code='anon_888'+suffix;
   const prices=digits===4?{RUB:120,XTR:100}:{RUB:80,XTR:75};
   const added=await pool.query(
    "INSERT INTO bot_products(product_type,code,title,description,prices,quantity_total,quantity_available) SELECT 'anonymous_number',$1,$2,'Внутренний номер Veygram для профиля. Закрепляется за покупателем навсегда; не принимает SMS.',$3::jsonb,1,1 WHERE NOT EXISTS(SELECT 1 FROM bot_products WHERE title=$2) AND NOT EXISTS(SELECT 1 FROM user_phones WHERE phone=$2) ON CONFLICT(code) DO NOTHING RETURNING id",
    [code,phone,JSON.stringify(prices)]);
   if(added.rowCount)available++;
  }
 };
 const products=async(type,page=0,digits=null)=>{
  if(type==='anonymous_number'&&(digits===4||digits===7))await ensureNumberStock(digits);
  const digitFilter="($2::int IS NULL OR (regexp_replace(title,'[^0-9]','','g') LIKE '888%' AND length(regexp_replace(title,'[^0-9]','','g'))=3+$2))";
  const r=await pool.query("SELECT code,title,description,prices,quantity_available FROM bot_products WHERE active=TRUE AND product_type=$1 AND (quantity_available IS NULL OR quantity_available>0) AND "+digitFilter+" ORDER BY id LIMIT 8 OFFSET $3",[type,digits,page*8]);
  const n=await pool.query("SELECT count(*)::int n FROM bot_products WHERE active=TRUE AND product_type=$1 AND (quantity_available IS NULL OR quantity_available>0) AND "+digitFilter,[type,digits]);
  const art=type==='anonymous_number'?SHOP_ART.numbers:type==='profile_decoration'?SHOP_ART.verify:SHOP_ART.stars;
  const category=type==='anonymous_number'?'Анонимные номера +888'+(digits?' · '+digits+' цифр':''):type==='profile_decoration'?'ВЕРИФИКАЦИЯ':'VEYGRAM STARS';
  const productArt=p=>artUrl('/bot-art/product/'+type+'/'+encodeURIComponent(p.code)+'.png');
  if(!r.rows.length){
   const caption='<b>'+category+'</b>\n\nСвободные номера закончились. Попробуй обновить список чуть позже.';
   return photoCard(chat,msg,art,caption,[[{text:'‹ Назад в магазин',callback_data:'catalog'}],[{text:'Главное меню',callback_data:'home'}]]);
  }
  for(let i=0;i<r.rows.length;i++){
   const p=r.rows[i];
   const prices=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null).map(k=>priceText(p.prices[k],k));
   const priceLine=prices.length?prices.join('  ·  '):'Стоимость уточняется';
   const description=String(p.description||'Описание товара уточняется.').slice(0,420);
   const caption='<b>'+esc(p.title)+'</b>\n<i>'+category+'</i>\n\n'+esc(description)+'\n\n<b>Цена:</b> '+esc(priceLine);
   const rows=[[{text:'Подробнее и купить',callback_data:'bproduct:'+p.code+':'+(digits||'')}]];
   if(i===r.rows.length-1){
    if(page>0)rows.push([{text:'‹ Предыдущая страница',callback_data:'blist:'+type+':'+(page-1)+(digits?':'+digits:'')}]);
    if((page+1)*8<n.rows[0].n)rows.push([{text:'Следующие товары ›',callback_data:'blist:'+type+':'+(page+1)+(digits?':'+digits:'')}]);
    rows.push([{text:'‹ В магазин',callback_data:'catalog'}]);
   }
   await photoCard(chat,i===0?msg:null,productArt(p),caption,rows);
  }
 };
 const checkLimit=async c=>{
 await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['bot-requests:'+linked.id]);
 const n=await c.query("SELECT count(*)::int n FROM bot_purchase_requests WHERE user_id=$1 AND status IN ('contact_pending','processing')",[String(linked.id)]);
 if(n.rows[0].n>=settings.get('max_requests'))throw new Error('У тебя уже '+n.rows[0].n+' открытых заявок. Дождись их обработки или попроси продавца отменить лишние.');
 };
 const makeRequest=async(p,currency,price)=>{
 const c=await pool.connect();
 try{
 await c.query('BEGIN');
 await checkLimit(c);
 const r=await c.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE FOR UPDATE',[p.code]);
 if(!r.rowCount)throw new Error('Товар больше недоступен.');
 const x=r.rows[0];
 if(x.prices?.[currency]==null||Number(x.prices[currency])!==Number(price))throw new Error('Цена изменилась. Открой товар заново.');
 if(x.quantity_available!==null&&x.quantity_available<1)throw new Error('Товар закончился.');
 if(x.quantity_available!==null)await c.query('UPDATE bot_products SET quantity_available=quantity_available-1,updated_at=NOW() WHERE code=$1',[x.code]);
 const z=await c.query("INSERT INTO bot_purchase_requests(user_id,telegram_id,product_code,product_type,product_title,quantity,payment_method,unit_price,total,status,seller_username) VALUES($1,$2,$3,$4,$5,1,$6,$7,$7,'contact_pending',$8) RETURNING id",[String(linked.id),tgId,x.code,x.product_type,x.title,currency,price,seller]);
 await c.query('COMMIT');return {id:z.rows[0].id,title:x.title,total:Number(price),currency};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 };
 const showRequest=async r=>{
  const note=sellerContactText(r.title);
 if(adminToken&&adminId)await notify('<b>Новая заявка #'+r.id+'</b>\n'+esc(r.title)+' · '+esc(priceText(r.total,r.currency))+'\nVeygram ID: <code>'+esc(linked.id)+'</code>',[[{text:'Открыть заявку',callback_data:'botreq:'+r.id}]],['manager']);
 return send(customer,chat,'<b>Заявка #'+r.id+' создана.</b>\n'+esc(r.title)+'\nК оплате: <b>'+esc(priceText(r.total,r.currency))+'</b>\n\nОстался последний шаг — согласовать оплату и получение с продавцом @'+esc(seller)+'. Бот не показывает реквизиты и не принимает оплату автоматически.',
 [[{text:'Написать продавцу',url:sellerUrl(note)}],[{text:'Назад в магазин',callback_data:'catalog'}],[{text:'Меню',callback_data:'home'}]]);
 };
 if(q){
 await customer('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
 const d=String(q.data||'');
 if(!registered && ['catalog','shop_numbers','shop_numbers_4','shop_numbers_7','shop_stars','shop_verify'].includes(d)) return requireUser();
 if(d==='home'){customerStates.delete(tgId);return home(msg.message_id,msg);}
 if(d==='catalog')return store(msg);
 if(d==='rules')return photoCard(chat,msg,SHOP_ART.rules,
 '<b>📘 ПРАВИЛА VEYGRAM</b>\n<i>Главное о номерах, заказах и безопасности</i>\n\n<b>1. Бесплатный номер</b>\nПри первом запуске выбери +7, +1 или +380. Номер закрепляется за аккаунтом и показывается на главной. Это номер Veygram, не SIM-карта.\n\n<b>2. Номера +888</b>\nЭто внутренние номера для профиля. Они не принимают SMS и не подходят для входа. Наличие и условия продавец подтвердит до оплаты.\n\n<b>3. Заказы и оплата</b>\nОформление проходит через @'+esc(seller)+'. Перед оплатой уточни товар, цену и способ получения. Бот не принимает оплату автоматически.\n\n<b>4. Цифровые товары</b>\nПроверь характеристики до оплаты. После передачи цифрового товара возврат может быть ограничен применимыми правилами и законом.\n\n<b>5. Безопасность</b>\nНикому не сообщай код входа и пароль. Администратор Veygram никогда не просит код подтверждения.',
 [[{text:'‹ Назад',callback_data:'home'}],[{text:'Открыть магазин',callback_data:'catalog'}]]);
 if(d==='shop_numbers_4'||d==='shop_numbers_7')return products('anonymous_number',0,d==='shop_numbers_4'?4:7);
 if(d==='shop_numbers'||d==='anon')return photoCard(chat,msg,SHOP_ART.numbers,
 '<b>Анонимные номера +888</b>\nУникальный внутренний номер для профиля Veygram. Закрепляется за тобой навсегда, не является SIM-картой и не принимает SMS.\n\nВыбери количество цифр после +888:',
 [[{text:'+888 · 4 цифры',callback_data:'shop_numbers_4'}],
  [{text:'+888 · 7 цифр',callback_data:'shop_numbers_7'}],
  [{text:'‹ Назад к категориям',callback_data:'catalog'}]]);
 if(d==='shop_stars')return photoCard(chat,msg,SHOP_ART.stars,
 '<b>Veygram Stars</b>\nВыбери пакет или укажи своё количество. Стоимость подтвердит продавец.',
 [[{text:'1 000 ⭐',callback_data:'stars_order:1000'},{text:'10 000 ⭐',callback_data:'stars_order:10000'}],
  [{text:'50 000 ⭐',callback_data:'stars_order:50000'}],
  [{text:'Другое количество',callback_data:'stars_custom'}],
  [{text:'‹ В магазин',callback_data:'catalog'}]]);
 if(d.startsWith('stars_order:')){
 const amount=Number(d.split(':')[1]);
 if(![1000,10000,50000].includes(amount))return store(msg);
  const note=sellerContactText(amount.toLocaleString('ru-RU')+' звёзд Veygram');
 return photoCard(chat,msg,artUrl('/bot-art/product/stars/STARS_'+amount+'.png'),'<b>'+amount.toLocaleString('ru-RU')+' звёзд Veygram</b>\n\nЦена согласуется с продавцом перед оплатой. Заказ и выдача выполняются вручную.',
 [[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад',callback_data:'shop_stars'}]]);
 }
 if(d==='stars_custom'){customerStates.set(tgId,{type:'custom_stars'});return edit(customer,chat,msg.message_id,'Отправь нужное количество звёзд Veygram одним числом.',[[{text:'Отмена',callback_data:'shop_stars'}]]);}
 if(d==='shop_verify')return photoCard(chat,msg,artUrl('/bot-art/product/profile_decoration/verify.png'),
 '<b>Отметки профиля</b>\nВыбери, какую отметку хочешь добавить.',
 [[{text:'Галочка · верификация · 100 ⭐ / 120 ₽',callback_data:'mark_buy:CHECK'}],
  [{text:'Метка SCAM · 30 ⭐ / 30 ₽',callback_data:'mark_buy:SCAM'}],
  [{text:'Метка FAKE · 30 ⭐ / 30 ₽',callback_data:'mark_buy:FAKE'}],
  [{text:'‹ Назад в магазин',callback_data:'catalog'}]]);
 if(d.startsWith('mark_buy:')){const code=d.slice(9);const item=code==='CHECK'?{title:'Отметка верификации — Галочка',stars:100,rub:120}:code==='FAKE'?{title:'Метка профиля FAKE',stars:30,rub:30}:code==='SCAM'||code==='SKAM'?{title:'Метка профиля SCAM',stars:30,rub:30}:null;if(!item)return store(msg);const note=sellerContactText(item.title);return photoCard(chat,msg,artUrl('/bot-art/product/profile_decoration/'+encodeURIComponent(code)+'.png'),'<b>'+esc(item.title)+'</b>\n\n<b>Цена:</b> '+item.stars+' ⭐ / '+item.rub+' ₽\n\nОформление и выдача — вручную через продавца.',[[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад к верификации',callback_data:'shop_verify'}],[{text:'Назад в магазин',callback_data:'catalog'}]]);}
 if(d.startsWith('blist:')){const a=d.split(':');return products(a[1],Number(a[2])||0,a[3]?Number(a[3]):null);}
 if(d.startsWith('bproduct:')){
 const productParts=d.split(':');
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[productParts[1]]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар больше недоступен.');
 const p=r.rows[0],curr=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null);
 const digits=Number(productParts[2])||null;
 const rows=curr.map(k=>[{text:priceText(p.prices[k],k),callback_data:'bpay:'+p.code+':'+k}]);
 const backList=p.product_type==='anonymous_number'
  ? 'blist:anonymous_number:0'+(digits?':'+digits:'')
  : 'blist:'+p.product_type+':0';
 rows.push([{text:'‹ Назад к товарам',callback_data:backList}]);
 const numberInfo=p.product_type==='anonymous_number'
  ? '\n\nНомер закрепляется за тобой навсегда. Это не SIM-карта и не для SMS.'
  : p.product_type==='profile_decoration' ? '\n\nМетка приобретается навсегда.' : '';
 return photoCard(chat,msg,artUrl('/bot-art/product/'+p.product_type+'/'+encodeURIComponent(p.code)+'.png'),'<b>'+esc(p.title)+'</b>\n━━━━━━━━━━━━━━━━━━\n'+esc(p.description||'Описание товара уточняется.')+numberInfo+'\n\n<b>Выбери способ оплаты</b>\nПосле оформления продавец подтвердит оплату и выдачу.',rows);
 }
 if(d.startsWith('bpay:')){
 const a=d.split(':'),u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[a[1]]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар недоступен.');
 const price=Number(r.rows[0].prices?.[a[2]]);
 if(!price)return edit(customer,chat,msg.message_id,'Способ оплаты недоступен.');
 try{return showRequest(await makeRequest(r.rows[0],a[2],price));}catch(e){return edit(customer,chat,msg.message_id,esc(e.message));}
 }
 if(d==='purchases'){
 const u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT id,product_title,total,payment_method,status FROM bot_purchase_requests WHERE user_id=$1 ORDER BY id DESC LIMIT 15',[String(u.id)]);
 const assets=await pool.query('SELECT asset_code FROM shop_user_assets WHERE user_id=$1 ORDER BY id DESC LIMIT 15',[String(u.id)]);
 const statusLabel={contact_pending:'Ожидает связи с продавцом',completed:'Выполнена',cancelled:'Отменена'};
 const lines=r.rows.map(x=>'#'+x.id+' · '+x.product_title+' · '+priceText(x.total,x.payment_method)+' · '+(statusLabel[x.status]||x.status));
 return edit(customer,chat,msg.message_id,'<b>Мои покупки</b>\n\nЗаявки:\n'+esc(lines.join('\n')||'Пока нет заявок.')+'\n\nВыдано:\n'+esc(assets.rows.map(x=>x.asset_code).join('\n')||'Пока ничего не выдано.'),
 [[{text:'Связаться с продавцом',url:sellerUrl('Мои заявки Veygram. ID '+u.id)}],[{text:'Меню',callback_data:'home'}]]);
 }
 if(d==='promo_history') { const u=await requireUser();if(!u)return; const r=await pool.query('SELECT pc.code,pr.status,pr.created_at FROM promo_redemptions pr JOIN promo_codes pc ON pc.id=pr.promo_id WHERE pr.user_id=$1 ORDER BY pr.id DESC LIMIT 20',[String(u.id)]); const statusLabel={pending:'На проверке',approved:'Одобрен',rejected:'Отклонён'}; const lines=r.rows.map(x=>x.code+' · '+(statusLabel[x.status]||x.status)+' · '+new Date(x.created_at).toLocaleString('ru-RU')); return edit(customer,chat,msg.message_id,'<b>История промокодов</b>\n'+esc(lines.join('\n')||'Пока пусто.'),[[{text:'Меню',callback_data:'home'}]]); }
 if(d==='promo'){customerStates.set(tgId,{type:'promo'});return photoCard(chat,msg,SHOP_ART.promo,'<b>🎟 Активация промокода</b>\n\nВведи свой промокод одним сообщением. Если он действителен, бот проверит срок действия и условия активации.',[[{text:'‹ Назад',callback_data:'home'}]]);}
 if(d==='support_history') {
 const u=await userByTg(tgId);
 if(!u)return edit(customer,chat,msg.message_id,'Сначала зарегистрируйся в Veygram.',[[{text:'Меню',callback_data:'home'}]]);
 const r=await pool.query('SELECT id,status,subject FROM support_tickets WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 10',[String(u.id)]);
 const statusLabel={open:'Открыто',in_progress:'В обработке',closed:'Закрыто'};
 const rows=r.rows.map(x=>[{text:'#'+x.id+' · '+(statusLabel[x.status]||x.status)+' · '+String(x.subject||'').slice(0,25),callback_data:'myticket:'+x.id}]);
 rows.push([{text:'Новое обращение',callback_data:'support'}],[{text:'Меню',callback_data:'home'}]);
 return edit(customer,chat,msg.message_id,r.rowCount?'<b>Мои обращения</b>':'Обращений пока нет.',rows);
 }
 if(d.startsWith('myticket:')) {
 const u=await userByTg(tgId);if(!u)return;
 const id=Number(d.slice(9));
 const t=await pool.query('SELECT id,status,subject FROM support_tickets WHERE id=$1 AND user_id=$2',[id,String(u.id)]);
 if(!t.rowCount)return edit(customer,chat,msg.message_id,'Обращение не найдено.');
 const h=await pool.query('SELECT sender_type,message_type,text FROM support_messages WHERE ticket_id=$1 ORDER BY id DESC LIMIT 10',[id]);
 const lines=h.rows.reverse().map(x=>x.sender_type+': '+(x.text||'['+x.message_type+']'));
 const statusLabel={open:'Открыто',in_progress:'В обработке',closed:'Закрыто'};
 const rows=[[{text:'Продолжить обращение',callback_data:'support'}],[{text:'К обращениям',callback_data:'support_history'}],[{text:'Главное меню',callback_data:'home'}]];
 return edit(customer,chat,msg.message_id,'<b>Обращение #'+id+'</b>\nСтатус: '+(statusLabel[t.rows[0].status]||t.rows[0].status)+'\n\n'+esc(lines.join('\n')),rows);
 }
 if(d==='support'){customerStates.set(tgId,{type:'support'});return edit(customer,chat,msg.message_id,'Напиши сообщение в поддержку. Можно приложить фото, видео или документ.',[[{text:'Отмена',callback_data:'home'}]]);}
 return;
 }
 const text=String(m.text||m.caption||'').trim();
 if(text==='/start'||text==='/menu'){customerStates.delete(tgId);return home();}
 const state=customerStates.get(tgId);
 if(state?.type==='custom_stars'){
 customerStates.delete(tgId);
 const amount=Number(text.replace(/[\s,_]/g,''));
 if(!Number.isSafeInteger(amount)||amount<1||amount>1000000000)
 return send(customer,chat,'Укажи целое число от 1 до 1 000 000 000.',[[{text:'Назад к звёздам',callback_data:'shop_stars'}]]);
  const note=sellerContactText(amount.toLocaleString('ru-RU')+' звёзд Veygram');
 return photoCard(chat,null,artUrl('/bot-art/product/stars/STARS_'+amount+'.png'),'<b>⭐ Заказ: '+amount.toLocaleString('ru-RU')+' звёзд Veygram</b>\n\n<b>Цена:</b> уточняется у продавца. Проверь данные и отправь сообщение продавцу.',
 [[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад к звёздам',callback_data:'shop_stars'}]]);
 }
 if(state?.type==='promo'){
 customerStates.delete(tgId);
 const u=await requireUser();if(!u)return;
 const c=await pool.connect();
 try{
 await c.query('BEGIN');
 const p=await c.query("SELECT * FROM promo_codes WHERE upper(code)=upper($1) AND active=TRUE AND (expires_at IS NULL OR expires_at>NOW()) AND (max_activations IS NULL OR activation_count<max_activations) FOR UPDATE",[text.toUpperCase()]);
 if(!p.rowCount)throw new Error('Промокод недействителен или закончился.');
 const r=await c.query("INSERT INTO promo_redemptions(promo_id,user_id,status) VALUES($1,$2,'pending') ON CONFLICT(promo_id,user_id) DO NOTHING RETURNING id",[p.rows[0].id,String(u.id)]);
 if(!r.rowCount)throw new Error('Ты уже активировал этот промокод.');
 await c.query('UPDATE promo_codes SET activation_count=activation_count+1 WHERE id=$1',[p.rows[0].id]);
 await c.query('COMMIT');
 return send(customer,chat,'Промокод принят. Награда сохранена и ожидает обработки Veygram Admin.');
 }catch(e){await c.query('ROLLBACK');return send(customer,chat,esc(e.message));}finally{c.release();}
 }
 if(state?.type==='support'||(!m.text&&(m.sticker||m.photo||m.video||m.document||m.voice||m.audio||m.animation||m.video_note))){
 const u=await requireUser();if(!u)return;
 const rate=await pool.query("INSERT INTO bot_support_rate_limits(telegram_id,last_message_at,message_count) VALUES($1,NOW(),1) ON CONFLICT(telegram_id) DO UPDATE SET message_count=CASE WHEN bot_support_rate_limits.last_message_at<NOW()-INTERVAL '1 minute' THEN 1 ELSE bot_support_rate_limits.message_count+1 END,last_message_at=NOW() RETURNING message_count",[tgId]);
 if(Number(rate.rows[0].message_count)>settings.get('support_per_minute'))return send(customer,chat,'Слишком много сообщений. Подожди минуту и попробуй снова.');
 const ticket=await createSupport(u.id,text,m);
 if(adminToken&&adminId){
 const ids=await notify('<b>Новое сообщение в поддержке #'+ticket+'</b>\nПользователь: <code>'+esc(u.id)+'</code>\n'+esc(text||'[вложение]'),[[{text:'Открыть обращение',callback_data:'ticket:'+ticket}]],['manager','support']);
 for(const id of ids)await sendFile(id,m,false).catch(e=>console.error('Support attachment:',e.message));
 }
 customerStates.set(tgId,{type:'support'});
 return send(customer,chat,'Сообщение добавлено в обращение #'+ticket+'. Ответ придёт сюда.',[[{text:'Меню',callback_data:'home'}]]);
 }
 return send(customer,chat,'Нажми /start, чтобы открыть меню.');
 }

 return {onCustomer,onAdmin};
}
module.exports={createBotHandlers,makeBotApi,withoutPremiumEmoji,veygramPremiumKeyboard,veygramPremiumText};
)",[digits]);
  let available=(await countAvailable()).rows[0].n;
  // Поддерживаем витрину заполненной: после резервирования/покупки автоматически создаём новые уникальные номера.
  for(let attempt=0;available<8&&attempt<160;attempt++){
   const suffix=String(crypto.randomInt(0,10**digits)).padStart(digits,'0');
   const phone='+888'+suffix;
   const code='anon_888'+suffix;
   const prices=digits===4?{RUB:120,XTR:100}:{RUB:80,XTR:75};
   const added=await pool.query("INSERT INTO bot_products(product_type,code,title,description,prices,quantity_total,quantity_available) SELECT 'anonymous_number',$1,$2,'Внутренний номер Veygram для профиля. Закрепляется за покупателем навсегда; не принимает SMS.',$3::jsonb,1,1 WHERE NOT EXISTS(SELECT 1 FROM bot_products WHERE title=$2) AND NOT EXISTS(SELECT 1 FROM user_phones WHERE phone=$2) ON CONFLICT(code) DO NOTHING",[code,phone,JSON.stringify(prices)]);
   if(added.rowCount)available++;
  }
 };
 const products=async(type,page=0,digits=null)=>{
 if(type==='anonymous_number'&&(digits===4||digits===7))await ensureNumberStock(digits);
 const digitFilter="($2::int IS NULL OR ($2::int=4 AND regexp_replace(title,'[^0-9]','','g') ~ '^888[0-9]{4}
 const art=type==='anonymous_number'?SHOP_ART.numbers:type==='profile_decoration'?SHOP_ART.verify:SHOP_ART.stars;
 const category=type==='anonymous_number'?'Анонимные номера +888'+(digits?' · '+digits+(digits===4?' цифры':' цифр'):''):type==='profile_decoration'?'ОТМЕТКИ ПРОФИЛЯ':'ЗВЁЗДЫ VEYGRAM';
  const productArt=p=>artUrl('/bot-art/product/'+type+'/'+encodeURIComponent(p.code)+'.png');
 if(!r.rows.length){
  const caption='<b>'+category+'</b>\n\nВ этой категории пока нет доступных товаров.';
  return photoCard(chat,msg,type==='anonymous_number'?SHOP_ART.numbers:type==='profile_decoration'?SHOP_ART.verify:SHOP_ART.stars,caption,[[{text:'‹ Назад в магазин',callback_data:'catalog'}],[{text:'Главное меню',callback_data:'home'}]]);
 }
 // Each product is its own Telegram photo card, not a long list hidden behind buttons.
 for(let i=0;i<r.rows.length;i++){
  const p=r.rows[i];
  const prices=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null).map(k=>priceText(p.prices[k],k));
  const priceLine=prices.length?prices.join('  ·  '):'Стоимость уточняется';
  const description=String(p.description||'Описание товара уточняется.').slice(0,420);
  const caption='<b>'+esc(p.title)+'</b>\n<i>'+category+'</i>\n\n'+esc(description)+'\n\n<b>Цена:</b> '+esc(priceLine);
  const rows=[[{text:'Подробнее и купить',callback_data:'bproduct:'+p.code+':'+(digits||'')}]];
  if(i===r.rows.length-1){
   if(page>0)rows.push([{text:'‹ Предыдущая страница',callback_data:'blist:'+type+':'+(page-1)+(digits?':'+digits:'')}]);
   if((page+1)*8<n.rows[0].n)rows.push([{text:'Следующие товары ›',callback_data:'blist:'+type+':'+(page+1)+(digits?':'+digits:'')}]);
   rows.push([{text:'‹ В магазин',callback_data:'catalog'}]);
  }
  await photoCard(chat,i===0?msg:null,productArt(p),caption,rows);
 }
 };
 const checkLimit=async c=>{
 await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['bot-requests:'+linked.id]);
 const n=await c.query("SELECT count(*)::int n FROM bot_purchase_requests WHERE user_id=$1 AND status IN ('contact_pending','processing')",[String(linked.id)]);
 if(n.rows[0].n>=settings.get('max_requests'))throw new Error('У тебя уже '+n.rows[0].n+' открытых заявок. Дождись их обработки или попроси продавца отменить лишние.');
 };
 const makeRequest=async(p,currency,price)=>{
 const c=await pool.connect();
 try{
 await c.query('BEGIN');
 await checkLimit(c);
 const r=await c.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE FOR UPDATE',[p.code]);
 if(!r.rowCount)throw new Error('Товар больше недоступен.');
 const x=r.rows[0];
 if(x.prices?.[currency]==null||Number(x.prices[currency])!==Number(price))throw new Error('Цена изменилась. Открой товар заново.');
 if(x.quantity_available!==null&&x.quantity_available<1)throw new Error('Товар закончился.');
 if(x.quantity_available!==null)await c.query('UPDATE bot_products SET quantity_available=quantity_available-1,updated_at=NOW() WHERE code=$1',[x.code]);
 const z=await c.query("INSERT INTO bot_purchase_requests(user_id,telegram_id,product_code,product_type,product_title,quantity,payment_method,unit_price,total,status,seller_username) VALUES($1,$2,$3,$4,$5,1,$6,$7,$7,'contact_pending',$8) RETURNING id",[String(linked.id),tgId,x.code,x.product_type,x.title,currency,price,seller]);
 await c.query('COMMIT');return {id:z.rows[0].id,title:x.title,total:Number(price),currency};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 };
 const showRequest=async r=>{
  const note=sellerContactText(r.title);
 if(adminToken&&adminId)await notify('<b>Новая заявка #'+r.id+'</b>\n'+esc(r.title)+' · '+esc(priceText(r.total,r.currency))+'\nVeygram ID: <code>'+esc(linked.id)+'</code>',[[{text:'Открыть заявку',callback_data:'botreq:'+r.id}]],['manager']);
 return send(customer,chat,'<b>Заявка #'+r.id+' создана.</b>\n'+esc(r.title)+'\nК оплате: <b>'+esc(priceText(r.total,r.currency))+'</b>\n\nОстался последний шаг — согласовать оплату и получение с продавцом @'+esc(seller)+'. Бот не показывает реквизиты и не принимает оплату автоматически.',
 [[{text:'Написать продавцу',url:sellerUrl(note)}],[{text:'Назад в магазин',callback_data:'catalog'}],[{text:'Меню',callback_data:'home'}]]);
 };
 if(q){
 await customer('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
 const d=String(q.data||'');
 if(!registered && ['catalog','shop_numbers','shop_numbers_4','shop_numbers_7','shop_stars','shop_verify'].includes(d)) return requireUser();
 if(d==='home'){customerStates.delete(tgId);return home(msg.message_id,msg);}
 if(d==='catalog')return store(msg);
 if(d==='rules')return edit(customer,chat,msg.message_id,
 '<b>📘 ПРАВИЛА VEYGRAM</b>\n<i>Главное о номерах, заказах и безопасности</i>\n\n<b>1. Бесплатный номер</b>\nПри первом запуске выбери +7, +1 или +380. Номер закрепляется за аккаунтом и показывается на главной. Это номер Veygram, не SIM-карта.\n\n<b>2. Номера +888</b>\nЭто внутренние номера для профиля. Они не принимают SMS и не подходят для входа. Наличие и условия продавец подтвердит до оплаты.\n\n<b>3. Заказы и оплата</b>\nОформление проходит через @'+esc(seller)+'. Перед оплатой уточни товар, цену и способ получения. Бот не принимает оплату автоматически.\n\n<b>4. Цифровые товары</b>\nПроверь характеристики до оплаты. После передачи цифрового товара возврат может быть ограничен применимыми правилами и законом.\n\n<b>5. Безопасность</b>\nНикому не сообщай код входа и пароль. Администратор Veygram никогда не просит код подтверждения.',
 [[{text:'‹ Назад',callback_data:'home'}],[{text:'Открыть магазин',callback_data:'catalog'}]]);
 if(d==='shop_numbers_4'||d==='shop_numbers_7')return products('anonymous_number',0,d==='shop_numbers_4'?4:7);
 if(d==='shop_numbers'||d==='anon')return photoCard(chat,msg,SHOP_ART.numbers,
 '<b>Анонимные номера +888</b>\nВнутренний номер для профиля — навсегда. Это не SIM-карта и не номер для получения SMS.\n\nВыбери длину:',
 [[{text:'+888 · 4 цифры',callback_data:'shop_numbers_4'}],
  [{text:'+888 · 7 цифр',callback_data:'shop_numbers_7'}],
  [{text:'‹ Назад к категориям',callback_data:'catalog'}]]);
 if(d==='shop_stars')return photoCard(chat,msg,SHOP_ART.stars,
 '<b>Veygram Stars</b>\nВыбери пакет или укажи своё количество. Стоимость подтвердит продавец.',
 [[{text:'1 000 ⭐',callback_data:'stars_order:1000'},{text:'10 000 ⭐',callback_data:'stars_order:10000'}],
  [{text:'50 000 ⭐',callback_data:'stars_order:50000'}],
  [{text:'Другое количество',callback_data:'stars_custom'}],
  [{text:'‹ В магазин',callback_data:'catalog'}]]);
 if(d.startsWith('stars_order:')){
 const amount=Number(d.split(':')[1]);
 if(![1000,10000,50000].includes(amount))return store(msg);
  const note=sellerContactText(amount.toLocaleString('ru-RU')+' звёзд Veygram');
 return photoCard(chat,msg,artUrl('/bot-art/product/stars/STARS_'+amount+'.png'),'<b>'+amount.toLocaleString('ru-RU')+' звёзд Veygram</b>\n\nЦена согласуется с продавцом перед оплатой. Заказ и выдача выполняются вручную.',
 [[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад',callback_data:'shop_stars'}]]);
 }
 if(d==='stars_custom'){customerStates.set(tgId,{type:'custom_stars'});return edit(customer,chat,msg.message_id,'Отправь нужное количество звёзд Veygram одним числом.',[[{text:'Отмена',callback_data:'shop_stars'}]]);}
 if(d==='shop_verify')return photoCard(chat,msg,artUrl('/bot-art/product/profile_decoration/verify.png'),
 '<b>Верификация</b>\nВыбери отметку для профиля.',
 [[{text:'Галочка · 100 ⭐ / 120 ₽',callback_data:'mark_buy:CHECK'}],
  [{text:'SCAM · 30 ⭐ / 30 ₽',callback_data:'mark_buy:SCAM'}],
  [{text:'FAKE · 30 ⭐ / 30 ₽',callback_data:'mark_buy:FAKE'}],
  [{text:'‹ Назад в магазин',callback_data:'catalog'}]]);
 if(d.startsWith('mark_buy:')){const code=d.slice(9);const item=code==='CHECK'?{title:'Галочка',stars:100,rub:120}:code==='FAKE'?{title:'Метка FAKE',stars:30,rub:30}:code==='SCAM'||code==='SKAM'?{title:'Метка SCAM',stars:30,rub:30}:null;if(!item)return store(msg);const note=sellerContactText(item.title);return photoCard(chat,msg,artUrl('/bot-art/product/profile_decoration/'+encodeURIComponent(code)+'.png'),'<b>'+esc(item.title)+'</b>\n\n<b>Цена:</b> '+item.stars+' ⭐ / '+item.rub+' ₽\n\nОформление и выдача — вручную через продавца.',[[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад к верификации',callback_data:'shop_verify'}],[{text:'Назад в магазин',callback_data:'catalog'}]]);}
 if(d.startsWith('blist:')){const a=d.split(':');return products(a[1],Number(a[2])||0,a[3]?Number(a[3]):null);}
 if(d.startsWith('bproduct:')){
 const productParts=d.split(':');
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[productParts[1]]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар больше недоступен.');
 const p=r.rows[0],curr=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null);
 const digits=Number(productParts[2])||null;
 const rows=curr.map(k=>[{text:priceText(p.prices[k],k),callback_data:'bpay:'+p.code+':'+k}]);
 const backList=p.product_type==='anonymous_number'
  ? 'blist:anonymous_number:0'+(digits?':'+digits:'')
  : 'blist:'+p.product_type+':0';
 rows.push([{text:'‹ Назад к товарам',callback_data:backList}]);
 const numberInfo=p.product_type==='anonymous_number'
  ? '\n\nНомер закрепляется за тобой навсегда. Это не SIM-карта и не для SMS.'
  : p.product_type==='profile_decoration' ? '\n\nМетка приобретается навсегда.' : '';
 return photoCard(chat,msg,artUrl('/bot-art/product/'+p.product_type+'/'+encodeURIComponent(p.code)+'.png'),'<b>'+esc(p.title)+'</b>\n━━━━━━━━━━━━━━━━━━\n'+esc(p.description||'Описание товара уточняется.')+numberInfo+'\n\n<b>Выбери способ оплаты</b>\nПосле оформления продавец подтвердит оплату и выдачу.',rows);
 }
 if(d.startsWith('bpay:')){
 const a=d.split(':'),u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[a[1]]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар недоступен.');
 const price=Number(r.rows[0].prices?.[a[2]]);
 if(!price)return edit(customer,chat,msg.message_id,'Способ оплаты недоступен.');
 try{return showRequest(await makeRequest(r.rows[0],a[2],price));}catch(e){return edit(customer,chat,msg.message_id,esc(e.message));}
 }
 if(d==='purchases'){
 const u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT id,product_title,total,payment_method,status FROM bot_purchase_requests WHERE user_id=$1 ORDER BY id DESC LIMIT 15',[String(u.id)]);
 const assets=await pool.query('SELECT asset_code FROM shop_user_assets WHERE user_id=$1 ORDER BY id DESC LIMIT 15',[String(u.id)]);
 const statusLabel={contact_pending:'Ожидает связи с продавцом',completed:'Выполнена',cancelled:'Отменена'};
 const lines=r.rows.map(x=>'#'+x.id+' · '+x.product_title+' · '+priceText(x.total,x.payment_method)+' · '+(statusLabel[x.status]||x.status));
 return edit(customer,chat,msg.message_id,'<b>Мои покупки</b>\n\nЗаявки:\n'+esc(lines.join('\n')||'Пока нет заявок.')+'\n\nВыдано:\n'+esc(assets.rows.map(x=>x.asset_code).join('\n')||'Пока ничего не выдано.'),
 [[{text:'Связаться с продавцом',url:sellerUrl('Мои заявки Veygram. ID '+u.id)}],[{text:'Меню',callback_data:'home'}]]);
 }
 if(d==='promo_history') { const u=await requireUser();if(!u)return; const r=await pool.query('SELECT pc.code,pr.status,pr.created_at FROM promo_redemptions pr JOIN promo_codes pc ON pc.id=pr.promo_id WHERE pr.user_id=$1 ORDER BY pr.id DESC LIMIT 20',[String(u.id)]); const statusLabel={pending:'На проверке',approved:'Одобрен',rejected:'Отклонён'}; const lines=r.rows.map(x=>x.code+' · '+(statusLabel[x.status]||x.status)+' · '+new Date(x.created_at).toLocaleString('ru-RU')); return edit(customer,chat,msg.message_id,'<b>История промокодов</b>\n'+esc(lines.join('\n')||'Пока пусто.'),[[{text:'Меню',callback_data:'home'}]]); }
 if(d==='promo'){customerStates.set(tgId,{type:'promo'});return edit(customer,chat,msg.message_id,'Отправь промокод одним сообщением.',[[{text:'Отмена',callback_data:'home'}]]);}
 if(d==='support_history') {
 const u=await userByTg(tgId);
 if(!u)return edit(customer,chat,msg.message_id,'Сначала зарегистрируйся в Veygram.',[[{text:'Меню',callback_data:'home'}]]);
 const r=await pool.query('SELECT id,status,subject FROM support_tickets WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 10',[String(u.id)]);
 const statusLabel={open:'Открыто',in_progress:'В обработке',closed:'Закрыто'};
 const rows=r.rows.map(x=>[{text:'#'+x.id+' · '+(statusLabel[x.status]||x.status)+' · '+String(x.subject||'').slice(0,25),callback_data:'myticket:'+x.id}]);
 rows.push([{text:'Новое обращение',callback_data:'support'}],[{text:'Меню',callback_data:'home'}]);
 return edit(customer,chat,msg.message_id,r.rowCount?'<b>Мои обращения</b>':'Обращений пока нет.',rows);
 }
 if(d.startsWith('myticket:')) {
 const u=await userByTg(tgId);if(!u)return;
 const id=Number(d.slice(9));
 const t=await pool.query('SELECT id,status,subject FROM support_tickets WHERE id=$1 AND user_id=$2',[id,String(u.id)]);
 if(!t.rowCount)return edit(customer,chat,msg.message_id,'Обращение не найдено.');
 const h=await pool.query('SELECT sender_type,message_type,text FROM support_messages WHERE ticket_id=$1 ORDER BY id DESC LIMIT 10',[id]);
 const lines=h.rows.reverse().map(x=>x.sender_type+': '+(x.text||'['+x.message_type+']'));
 const statusLabel={open:'Открыто',in_progress:'В обработке',closed:'Закрыто'};
 const rows=[[{text:'Продолжить обращение',callback_data:'support'}],[{text:'К обращениям',callback_data:'support_history'}],[{text:'Главное меню',callback_data:'home'}]];
 return edit(customer,chat,msg.message_id,'<b>Обращение #'+id+'</b>\nСтатус: '+(statusLabel[t.rows[0].status]||t.rows[0].status)+'\n\n'+esc(lines.join('\n')),rows);
 }
 if(d==='support'){customerStates.set(tgId,{type:'support'});return edit(customer,chat,msg.message_id,'Напиши сообщение в поддержку. Можно приложить фото, видео или документ.',[[{text:'Отмена',callback_data:'home'}]]);}
 return;
 }
 const text=String(m.text||m.caption||'').trim();
 if(text==='/start'||text==='/menu'){customerStates.delete(tgId);return home();}
 const state=customerStates.get(tgId);
 if(state?.type==='custom_stars'){
 customerStates.delete(tgId);
 const amount=Number(text.replace(/[\s,_]/g,''));
 if(!Number.isSafeInteger(amount)||amount<1||amount>1000000000)
 return send(customer,chat,'Укажи целое число от 1 до 1 000 000 000.',[[{text:'Назад к звёздам',callback_data:'shop_stars'}]]);
  const note=sellerContactText(amount.toLocaleString('ru-RU')+' звёзд Veygram');
 return photoCard(chat,null,artUrl('/bot-art/product/stars/STARS_'+amount+'.png'),'<b>⭐ Заказ: '+amount.toLocaleString('ru-RU')+' звёзд Veygram</b>\n\n<b>Цена:</b> уточняется у продавца. Проверь данные и отправь сообщение продавцу.',
 [[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад к звёздам',callback_data:'shop_stars'}]]);
 }
 if(state?.type==='promo'){
 customerStates.delete(tgId);
 const u=await requireUser();if(!u)return;
 const c=await pool.connect();
 try{
 await c.query('BEGIN');
 const p=await c.query("SELECT * FROM promo_codes WHERE upper(code)=upper($1) AND active=TRUE AND (expires_at IS NULL OR expires_at>NOW()) AND (max_activations IS NULL OR activation_count<max_activations) FOR UPDATE",[text.toUpperCase()]);
 if(!p.rowCount)throw new Error('Промокод недействителен или закончился.');
 const r=await c.query("INSERT INTO promo_redemptions(promo_id,user_id,status) VALUES($1,$2,'pending') ON CONFLICT(promo_id,user_id) DO NOTHING RETURNING id",[p.rows[0].id,String(u.id)]);
 if(!r.rowCount)throw new Error('Ты уже активировал этот промокод.');
 await c.query('UPDATE promo_codes SET activation_count=activation_count+1 WHERE id=$1',[p.rows[0].id]);
 await c.query('COMMIT');
 return send(customer,chat,'Промокод принят. Награда сохранена и ожидает обработки Veygram Admin.');
 }catch(e){await c.query('ROLLBACK');return send(customer,chat,esc(e.message));}finally{c.release();}
 }
 if(state?.type==='support'||(!m.text&&(m.sticker||m.photo||m.video||m.document||m.voice||m.audio||m.animation||m.video_note))){
 const u=await requireUser();if(!u)return;
 const rate=await pool.query("INSERT INTO bot_support_rate_limits(telegram_id,last_message_at,message_count) VALUES($1,NOW(),1) ON CONFLICT(telegram_id) DO UPDATE SET message_count=CASE WHEN bot_support_rate_limits.last_message_at<NOW()-INTERVAL '1 minute' THEN 1 ELSE bot_support_rate_limits.message_count+1 END,last_message_at=NOW() RETURNING message_count",[tgId]);
 if(Number(rate.rows[0].message_count)>settings.get('support_per_minute'))return send(customer,chat,'Слишком много сообщений. Подожди минуту и попробуй снова.');
 const ticket=await createSupport(u.id,text,m);
 if(adminToken&&adminId){
 const ids=await notify('<b>Новое сообщение в поддержке #'+ticket+'</b>\nПользователь: <code>'+esc(u.id)+'</code>\n'+esc(text||'[вложение]'),[[{text:'Открыть обращение',callback_data:'ticket:'+ticket}]],['manager','support']);
 for(const id of ids)await sendFile(id,m,false).catch(e=>console.error('Support attachment:',e.message));
 }
 customerStates.set(tgId,{type:'support'});
 return send(customer,chat,'Сообщение добавлено в обращение #'+ticket+'. Ответ придёт сюда.',[[{text:'Меню',callback_data:'home'}]]);
 }
 return send(customer,chat,'Нажми /start, чтобы открыть меню.');
 }

 return {onCustomer,onAdmin};
}
module.exports={createBotHandlers,makeBotApi,withoutPremiumEmoji,veygramPremiumKeyboard,veygramPremiumText};
) OR ($2::int=7 AND regexp_replace(title,'[^0-9]','','g') ~ '^888[0-9]{7}
 const art=type==='anonymous_number'?SHOP_ART.numbers:type==='profile_decoration'?SHOP_ART.verify:SHOP_ART.stars;
 const category=type==='anonymous_number'?'Анонимные номера +888'+(digits?' · '+digits+(digits===4?' цифры':' цифр'):''):type==='profile_decoration'?'ОТМЕТКИ ПРОФИЛЯ':'ЗВЁЗДЫ VEYGRAM';
  const productArt=p=>artUrl('/bot-art/product/'+type+'/'+encodeURIComponent(p.code)+'.png');
 if(!r.rows.length){
  const caption='<b>'+category+'</b>\n\nВ этой категории пока нет доступных товаров.';
  return photoCard(chat,msg,type==='anonymous_number'?SHOP_ART.numbers:type==='profile_decoration'?SHOP_ART.verify:SHOP_ART.stars,caption,[[{text:'‹ Назад в магазин',callback_data:'catalog'}],[{text:'Главное меню',callback_data:'home'}]]);
 }
 // Each product is its own Telegram photo card, not a long list hidden behind buttons.
 for(let i=0;i<r.rows.length;i++){
  const p=r.rows[i];
  const prices=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null).map(k=>priceText(p.prices[k],k));
  const priceLine=prices.length?prices.join('  ·  '):'Стоимость уточняется';
  const description=String(p.description||'Описание товара уточняется.').slice(0,420);
  const caption='<b>'+esc(p.title)+'</b>\n<i>'+category+'</i>\n\n'+esc(description)+'\n\n<b>Цена:</b> '+esc(priceLine);
  const rows=[[{text:'Подробнее и купить',callback_data:'bproduct:'+p.code+':'+(digits||'')}]];
  if(i===r.rows.length-1){
   if(page>0)rows.push([{text:'‹ Предыдущая страница',callback_data:'blist:'+type+':'+(page-1)+(digits?':'+digits:'')}]);
   if((page+1)*8<n.rows[0].n)rows.push([{text:'Следующие товары ›',callback_data:'blist:'+type+':'+(page+1)+(digits?':'+digits:'')}]);
   rows.push([{text:'‹ В магазин',callback_data:'catalog'}]);
  }
  await photoCard(chat,i===0?msg:null,productArt(p),caption,rows);
 }
 };
 const checkLimit=async c=>{
 await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['bot-requests:'+linked.id]);
 const n=await c.query("SELECT count(*)::int n FROM bot_purchase_requests WHERE user_id=$1 AND status IN ('contact_pending','processing')",[String(linked.id)]);
 if(n.rows[0].n>=settings.get('max_requests'))throw new Error('У тебя уже '+n.rows[0].n+' открытых заявок. Дождись их обработки или попроси продавца отменить лишние.');
 };
 const makeRequest=async(p,currency,price)=>{
 const c=await pool.connect();
 try{
 await c.query('BEGIN');
 await checkLimit(c);
 const r=await c.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE FOR UPDATE',[p.code]);
 if(!r.rowCount)throw new Error('Товар больше недоступен.');
 const x=r.rows[0];
 if(x.prices?.[currency]==null||Number(x.prices[currency])!==Number(price))throw new Error('Цена изменилась. Открой товар заново.');
 if(x.quantity_available!==null&&x.quantity_available<1)throw new Error('Товар закончился.');
 if(x.quantity_available!==null)await c.query('UPDATE bot_products SET quantity_available=quantity_available-1,updated_at=NOW() WHERE code=$1',[x.code]);
 const z=await c.query("INSERT INTO bot_purchase_requests(user_id,telegram_id,product_code,product_type,product_title,quantity,payment_method,unit_price,total,status,seller_username) VALUES($1,$2,$3,$4,$5,1,$6,$7,$7,'contact_pending',$8) RETURNING id",[String(linked.id),tgId,x.code,x.product_type,x.title,currency,price,seller]);
 await c.query('COMMIT');return {id:z.rows[0].id,title:x.title,total:Number(price),currency};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 };
 const showRequest=async r=>{
  const note=sellerContactText(r.title);
 if(adminToken&&adminId)await notify('<b>Новая заявка #'+r.id+'</b>\n'+esc(r.title)+' · '+esc(priceText(r.total,r.currency))+'\nVeygram ID: <code>'+esc(linked.id)+'</code>',[[{text:'Открыть заявку',callback_data:'botreq:'+r.id}]],['manager']);
 return send(customer,chat,'<b>Заявка #'+r.id+' создана.</b>\n'+esc(r.title)+'\nК оплате: <b>'+esc(priceText(r.total,r.currency))+'</b>\n\nОстался последний шаг — согласовать оплату и получение с продавцом @'+esc(seller)+'. Бот не показывает реквизиты и не принимает оплату автоматически.',
 [[{text:'Написать продавцу',url:sellerUrl(note)}],[{text:'Назад в магазин',callback_data:'catalog'}],[{text:'Меню',callback_data:'home'}]]);
 };
 if(q){
 await customer('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
 const d=String(q.data||'');
 if(!registered && ['catalog','shop_numbers','shop_numbers_4','shop_numbers_7','shop_stars','shop_verify'].includes(d)) return requireUser();
 if(d==='home'){customerStates.delete(tgId);return home(msg.message_id,msg);}
 if(d==='catalog')return store(msg);
 if(d==='rules')return edit(customer,chat,msg.message_id,
 '<b>📘 ПРАВИЛА VEYGRAM</b>\n<i>Главное о номерах, заказах и безопасности</i>\n\n<b>1. Бесплатный номер</b>\nПри первом запуске выбери +7, +1 или +380. Номер закрепляется за аккаунтом и показывается на главной. Это номер Veygram, не SIM-карта.\n\n<b>2. Номера +888</b>\nЭто внутренние номера для профиля. Они не принимают SMS и не подходят для входа. Наличие и условия продавец подтвердит до оплаты.\n\n<b>3. Заказы и оплата</b>\nОформление проходит через @'+esc(seller)+'. Перед оплатой уточни товар, цену и способ получения. Бот не принимает оплату автоматически.\n\n<b>4. Цифровые товары</b>\nПроверь характеристики до оплаты. После передачи цифрового товара возврат может быть ограничен применимыми правилами и законом.\n\n<b>5. Безопасность</b>\nНикому не сообщай код входа и пароль. Администратор Veygram никогда не просит код подтверждения.',
 [[{text:'‹ Назад',callback_data:'home'}],[{text:'Открыть магазин',callback_data:'catalog'}]]);
 if(d==='shop_numbers_4'||d==='shop_numbers_7')return products('anonymous_number',0,d==='shop_numbers_4'?4:7);
 if(d==='shop_numbers'||d==='anon')return photoCard(chat,msg,SHOP_ART.numbers,
 '<b>Анонимные номера +888</b>\nВнутренний номер для профиля — навсегда. Это не SIM-карта и не номер для получения SMS.\n\nВыбери длину:',
 [[{text:'+888 · 4 цифры',callback_data:'shop_numbers_4'}],
  [{text:'+888 · 7 цифр',callback_data:'shop_numbers_7'}],
  [{text:'‹ Назад к категориям',callback_data:'catalog'}]]);
 if(d==='shop_stars')return photoCard(chat,msg,SHOP_ART.stars,
 '<b>Veygram Stars</b>\nВыбери пакет или укажи своё количество. Стоимость подтвердит продавец.',
 [[{text:'1 000 ⭐',callback_data:'stars_order:1000'},{text:'10 000 ⭐',callback_data:'stars_order:10000'}],
  [{text:'50 000 ⭐',callback_data:'stars_order:50000'}],
  [{text:'Другое количество',callback_data:'stars_custom'}],
  [{text:'‹ В магазин',callback_data:'catalog'}]]);
 if(d.startsWith('stars_order:')){
 const amount=Number(d.split(':')[1]);
 if(![1000,10000,50000].includes(amount))return store(msg);
  const note=sellerContactText(amount.toLocaleString('ru-RU')+' звёзд Veygram');
 return photoCard(chat,msg,artUrl('/bot-art/product/stars/STARS_'+amount+'.png'),'<b>'+amount.toLocaleString('ru-RU')+' звёзд Veygram</b>\n\nЦена согласуется с продавцом перед оплатой. Заказ и выдача выполняются вручную.',
 [[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад',callback_data:'shop_stars'}]]);
 }
 if(d==='stars_custom'){customerStates.set(tgId,{type:'custom_stars'});return edit(customer,chat,msg.message_id,'Отправь нужное количество звёзд Veygram одним числом.',[[{text:'Отмена',callback_data:'shop_stars'}]]);}
 if(d==='shop_verify')return photoCard(chat,msg,artUrl('/bot-art/product/profile_decoration/verify.png'),
 '<b>Верификация</b>\nВыбери отметку для профиля.',
 [[{text:'Галочка · 100 ⭐ / 120 ₽',callback_data:'mark_buy:CHECK'}],
  [{text:'SCAM · 30 ⭐ / 30 ₽',callback_data:'mark_buy:SCAM'}],
  [{text:'FAKE · 30 ⭐ / 30 ₽',callback_data:'mark_buy:FAKE'}],
  [{text:'‹ Назад в магазин',callback_data:'catalog'}]]);
 if(d.startsWith('mark_buy:')){const code=d.slice(9);const item=code==='CHECK'?{title:'Галочка',stars:100,rub:120}:code==='FAKE'?{title:'Метка FAKE',stars:30,rub:30}:code==='SCAM'||code==='SKAM'?{title:'Метка SCAM',stars:30,rub:30}:null;if(!item)return store(msg);const note=sellerContactText(item.title);return photoCard(chat,msg,artUrl('/bot-art/product/profile_decoration/'+encodeURIComponent(code)+'.png'),'<b>'+esc(item.title)+'</b>\n\n<b>Цена:</b> '+item.stars+' ⭐ / '+item.rub+' ₽\n\nОформление и выдача — вручную через продавца.',[[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад к верификации',callback_data:'shop_verify'}],[{text:'Назад в магазин',callback_data:'catalog'}]]);}
 if(d.startsWith('blist:')){const a=d.split(':');return products(a[1],Number(a[2])||0,a[3]?Number(a[3]):null);}
 if(d.startsWith('bproduct:')){
 const productParts=d.split(':');
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[productParts[1]]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар больше недоступен.');
 const p=r.rows[0],curr=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null);
 const digits=Number(productParts[2])||null;
 const rows=curr.map(k=>[{text:priceText(p.prices[k],k),callback_data:'bpay:'+p.code+':'+k}]);
 const backList=p.product_type==='anonymous_number'
  ? 'blist:anonymous_number:0'+(digits?':'+digits:'')
  : 'blist:'+p.product_type+':0';
 rows.push([{text:'‹ Назад к товарам',callback_data:backList}]);
 const numberInfo=p.product_type==='anonymous_number'
  ? '\n\nНомер закрепляется за тобой навсегда. Это не SIM-карта и не для SMS.'
  : p.product_type==='profile_decoration' ? '\n\nМетка приобретается навсегда.' : '';
 return photoCard(chat,msg,artUrl('/bot-art/product/'+p.product_type+'/'+encodeURIComponent(p.code)+'.png'),'<b>'+esc(p.title)+'</b>\n━━━━━━━━━━━━━━━━━━\n'+esc(p.description||'Описание товара уточняется.')+numberInfo+'\n\n<b>Выбери способ оплаты</b>\nПосле оформления продавец подтвердит оплату и выдачу.',rows);
 }
 if(d.startsWith('bpay:')){
 const a=d.split(':'),u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[a[1]]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар недоступен.');
 const price=Number(r.rows[0].prices?.[a[2]]);
 if(!price)return edit(customer,chat,msg.message_id,'Способ оплаты недоступен.');
 try{return showRequest(await makeRequest(r.rows[0],a[2],price));}catch(e){return edit(customer,chat,msg.message_id,esc(e.message));}
 }
 if(d==='purchases'){
 const u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT id,product_title,total,payment_method,status FROM bot_purchase_requests WHERE user_id=$1 ORDER BY id DESC LIMIT 15',[String(u.id)]);
 const assets=await pool.query('SELECT asset_code FROM shop_user_assets WHERE user_id=$1 ORDER BY id DESC LIMIT 15',[String(u.id)]);
 const statusLabel={contact_pending:'Ожидает связи с продавцом',completed:'Выполнена',cancelled:'Отменена'};
 const lines=r.rows.map(x=>'#'+x.id+' · '+x.product_title+' · '+priceText(x.total,x.payment_method)+' · '+(statusLabel[x.status]||x.status));
 return edit(customer,chat,msg.message_id,'<b>Мои покупки</b>\n\nЗаявки:\n'+esc(lines.join('\n')||'Пока нет заявок.')+'\n\nВыдано:\n'+esc(assets.rows.map(x=>x.asset_code).join('\n')||'Пока ничего не выдано.'),
 [[{text:'Связаться с продавцом',url:sellerUrl('Мои заявки Veygram. ID '+u.id)}],[{text:'Меню',callback_data:'home'}]]);
 }
 if(d==='promo_history') { const u=await requireUser();if(!u)return; const r=await pool.query('SELECT pc.code,pr.status,pr.created_at FROM promo_redemptions pr JOIN promo_codes pc ON pc.id=pr.promo_id WHERE pr.user_id=$1 ORDER BY pr.id DESC LIMIT 20',[String(u.id)]); const statusLabel={pending:'На проверке',approved:'Одобрен',rejected:'Отклонён'}; const lines=r.rows.map(x=>x.code+' · '+(statusLabel[x.status]||x.status)+' · '+new Date(x.created_at).toLocaleString('ru-RU')); return edit(customer,chat,msg.message_id,'<b>История промокодов</b>\n'+esc(lines.join('\n')||'Пока пусто.'),[[{text:'Меню',callback_data:'home'}]]); }
 if(d==='promo'){customerStates.set(tgId,{type:'promo'});return edit(customer,chat,msg.message_id,'Отправь промокод одним сообщением.',[[{text:'Отмена',callback_data:'home'}]]);}
 if(d==='support_history') {
 const u=await userByTg(tgId);
 if(!u)return edit(customer,chat,msg.message_id,'Сначала зарегистрируйся в Veygram.',[[{text:'Меню',callback_data:'home'}]]);
 const r=await pool.query('SELECT id,status,subject FROM support_tickets WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 10',[String(u.id)]);
 const statusLabel={open:'Открыто',in_progress:'В обработке',closed:'Закрыто'};
 const rows=r.rows.map(x=>[{text:'#'+x.id+' · '+(statusLabel[x.status]||x.status)+' · '+String(x.subject||'').slice(0,25),callback_data:'myticket:'+x.id}]);
 rows.push([{text:'Новое обращение',callback_data:'support'}],[{text:'Меню',callback_data:'home'}]);
 return edit(customer,chat,msg.message_id,r.rowCount?'<b>Мои обращения</b>':'Обращений пока нет.',rows);
 }
 if(d.startsWith('myticket:')) {
 const u=await userByTg(tgId);if(!u)return;
 const id=Number(d.slice(9));
 const t=await pool.query('SELECT id,status,subject FROM support_tickets WHERE id=$1 AND user_id=$2',[id,String(u.id)]);
 if(!t.rowCount)return edit(customer,chat,msg.message_id,'Обращение не найдено.');
 const h=await pool.query('SELECT sender_type,message_type,text FROM support_messages WHERE ticket_id=$1 ORDER BY id DESC LIMIT 10',[id]);
 const lines=h.rows.reverse().map(x=>x.sender_type+': '+(x.text||'['+x.message_type+']'));
 const statusLabel={open:'Открыто',in_progress:'В обработке',closed:'Закрыто'};
 const rows=[[{text:'Продолжить обращение',callback_data:'support'}],[{text:'К обращениям',callback_data:'support_history'}],[{text:'Главное меню',callback_data:'home'}]];
 return edit(customer,chat,msg.message_id,'<b>Обращение #'+id+'</b>\nСтатус: '+(statusLabel[t.rows[0].status]||t.rows[0].status)+'\n\n'+esc(lines.join('\n')),rows);
 }
 if(d==='support'){customerStates.set(tgId,{type:'support'});return edit(customer,chat,msg.message_id,'Напиши сообщение в поддержку. Можно приложить фото, видео или документ.',[[{text:'Отмена',callback_data:'home'}]]);}
 return;
 }
 const text=String(m.text||m.caption||'').trim();
 if(text==='/start'||text==='/menu'){customerStates.delete(tgId);return home();}
 const state=customerStates.get(tgId);
 if(state?.type==='custom_stars'){
 customerStates.delete(tgId);
 const amount=Number(text.replace(/[\s,_]/g,''));
 if(!Number.isSafeInteger(amount)||amount<1||amount>1000000000)
 return send(customer,chat,'Укажи целое число от 1 до 1 000 000 000.',[[{text:'Назад к звёздам',callback_data:'shop_stars'}]]);
  const note=sellerContactText(amount.toLocaleString('ru-RU')+' звёзд Veygram');
 return photoCard(chat,null,artUrl('/bot-art/product/stars/STARS_'+amount+'.png'),'<b>⭐ Заказ: '+amount.toLocaleString('ru-RU')+' звёзд Veygram</b>\n\n<b>Цена:</b> уточняется у продавца. Проверь данные и отправь сообщение продавцу.',
 [[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад к звёздам',callback_data:'shop_stars'}]]);
 }
 if(state?.type==='promo'){
 customerStates.delete(tgId);
 const u=await requireUser();if(!u)return;
 const c=await pool.connect();
 try{
 await c.query('BEGIN');
 const p=await c.query("SELECT * FROM promo_codes WHERE upper(code)=upper($1) AND active=TRUE AND (expires_at IS NULL OR expires_at>NOW()) AND (max_activations IS NULL OR activation_count<max_activations) FOR UPDATE",[text.toUpperCase()]);
 if(!p.rowCount)throw new Error('Промокод недействителен или закончился.');
 const r=await c.query("INSERT INTO promo_redemptions(promo_id,user_id,status) VALUES($1,$2,'pending') ON CONFLICT(promo_id,user_id) DO NOTHING RETURNING id",[p.rows[0].id,String(u.id)]);
 if(!r.rowCount)throw new Error('Ты уже активировал этот промокод.');
 await c.query('UPDATE promo_codes SET activation_count=activation_count+1 WHERE id=$1',[p.rows[0].id]);
 await c.query('COMMIT');
 return send(customer,chat,'Промокод принят. Награда сохранена и ожидает обработки Veygram Admin.');
 }catch(e){await c.query('ROLLBACK');return send(customer,chat,esc(e.message));}finally{c.release();}
 }
 if(state?.type==='support'||(!m.text&&(m.sticker||m.photo||m.video||m.document||m.voice||m.audio||m.animation||m.video_note))){
 const u=await requireUser();if(!u)return;
 const rate=await pool.query("INSERT INTO bot_support_rate_limits(telegram_id,last_message_at,message_count) VALUES($1,NOW(),1) ON CONFLICT(telegram_id) DO UPDATE SET message_count=CASE WHEN bot_support_rate_limits.last_message_at<NOW()-INTERVAL '1 minute' THEN 1 ELSE bot_support_rate_limits.message_count+1 END,last_message_at=NOW() RETURNING message_count",[tgId]);
 if(Number(rate.rows[0].message_count)>settings.get('support_per_minute'))return send(customer,chat,'Слишком много сообщений. Подожди минуту и попробуй снова.');
 const ticket=await createSupport(u.id,text,m);
 if(adminToken&&adminId){
 const ids=await notify('<b>Новое сообщение в поддержке #'+ticket+'</b>\nПользователь: <code>'+esc(u.id)+'</code>\n'+esc(text||'[вложение]'),[[{text:'Открыть обращение',callback_data:'ticket:'+ticket}]],['manager','support']);
 for(const id of ids)await sendFile(id,m,false).catch(e=>console.error('Support attachment:',e.message));
 }
 customerStates.set(tgId,{type:'support'});
 return send(customer,chat,'Сообщение добавлено в обращение #'+ticket+'. Ответ придёт сюда.',[[{text:'Меню',callback_data:'home'}]]);
 }
 return send(customer,chat,'Нажми /start, чтобы открыть меню.');
 }

 return {onCustomer,onAdmin};
}
module.exports={createBotHandlers,makeBotApi,withoutPremiumEmoji,veygramPremiumKeyboard,veygramPremiumText};
))";
 const r=await pool.query("SELECT code,title,description,prices,quantity_available FROM bot_products WHERE active=TRUE AND product_type=$1 AND (quantity_available IS NULL OR quantity_available>0) AND "+digitFilter+" ORDER BY id LIMIT 8 OFFSET $3",[type,digits,page*8]);
 const n=await pool.query("SELECT count(*)::int n FROM bot_products WHERE active=TRUE AND product_type=$1 AND (quantity_available IS NULL OR quantity_available>0) AND "+digitFilter,[type,digits]);
 const art=type==='anonymous_number'?SHOP_ART.numbers:type==='profile_decoration'?SHOP_ART.verify:SHOP_ART.stars;
 const category=type==='anonymous_number'?'Анонимные номера +888'+(digits?' · '+digits+(digits===4?' цифры':' цифр'):''):type==='profile_decoration'?'ОТМЕТКИ ПРОФИЛЯ':'ЗВЁЗДЫ VEYGRAM';
  const productArt=p=>artUrl('/bot-art/product/'+type+'/'+encodeURIComponent(p.code)+'.png');
 if(!r.rows.length){
  const caption='<b>'+category+'</b>\n\nВ этой категории пока нет доступных товаров.';
  return photoCard(chat,msg,type==='anonymous_number'?SHOP_ART.numbers:type==='profile_decoration'?SHOP_ART.verify:SHOP_ART.stars,caption,[[{text:'‹ Назад в магазин',callback_data:'catalog'}],[{text:'Главное меню',callback_data:'home'}]]);
 }
 // Each product is its own Telegram photo card, not a long list hidden behind buttons.
 for(let i=0;i<r.rows.length;i++){
  const p=r.rows[i];
  const prices=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null).map(k=>priceText(p.prices[k],k));
  const priceLine=prices.length?prices.join('  ·  '):'Стоимость уточняется';
  const description=String(p.description||'Описание товара уточняется.').slice(0,420);
  const caption='<b>'+esc(p.title)+'</b>\n<i>'+category+'</i>\n\n'+esc(description)+'\n\n<b>Цена:</b> '+esc(priceLine);
  const rows=[[{text:'Подробнее и купить',callback_data:'bproduct:'+p.code+':'+(digits||'')}]];
  if(i===r.rows.length-1){
   if(page>0)rows.push([{text:'‹ Предыдущая страница',callback_data:'blist:'+type+':'+(page-1)+(digits?':'+digits:'')}]);
   if((page+1)*8<n.rows[0].n)rows.push([{text:'Следующие товары ›',callback_data:'blist:'+type+':'+(page+1)+(digits?':'+digits:'')}]);
   rows.push([{text:'‹ В магазин',callback_data:'catalog'}]);
  }
  await photoCard(chat,i===0?msg:null,productArt(p),caption,rows);
 }
 };
 const checkLimit=async c=>{
 await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['bot-requests:'+linked.id]);
 const n=await c.query("SELECT count(*)::int n FROM bot_purchase_requests WHERE user_id=$1 AND status IN ('contact_pending','processing')",[String(linked.id)]);
 if(n.rows[0].n>=settings.get('max_requests'))throw new Error('У тебя уже '+n.rows[0].n+' открытых заявок. Дождись их обработки или попроси продавца отменить лишние.');
 };
 const makeRequest=async(p,currency,price)=>{
 const c=await pool.connect();
 try{
 await c.query('BEGIN');
 await checkLimit(c);
 const r=await c.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE FOR UPDATE',[p.code]);
 if(!r.rowCount)throw new Error('Товар больше недоступен.');
 const x=r.rows[0];
 if(x.prices?.[currency]==null||Number(x.prices[currency])!==Number(price))throw new Error('Цена изменилась. Открой товар заново.');
 if(x.quantity_available!==null&&x.quantity_available<1)throw new Error('Товар закончился.');
 if(x.quantity_available!==null)await c.query('UPDATE bot_products SET quantity_available=quantity_available-1,updated_at=NOW() WHERE code=$1',[x.code]);
 const z=await c.query("INSERT INTO bot_purchase_requests(user_id,telegram_id,product_code,product_type,product_title,quantity,payment_method,unit_price,total,status,seller_username) VALUES($1,$2,$3,$4,$5,1,$6,$7,$7,'contact_pending',$8) RETURNING id",[String(linked.id),tgId,x.code,x.product_type,x.title,currency,price,seller]);
 await c.query('COMMIT');return {id:z.rows[0].id,title:x.title,total:Number(price),currency};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 };
 const showRequest=async r=>{
  const note=sellerContactText(r.title);
 if(adminToken&&adminId)await notify('<b>Новая заявка #'+r.id+'</b>\n'+esc(r.title)+' · '+esc(priceText(r.total,r.currency))+'\nVeygram ID: <code>'+esc(linked.id)+'</code>',[[{text:'Открыть заявку',callback_data:'botreq:'+r.id}]],['manager']);
 return send(customer,chat,'<b>Заявка #'+r.id+' создана.</b>\n'+esc(r.title)+'\nК оплате: <b>'+esc(priceText(r.total,r.currency))+'</b>\n\nОстался последний шаг — согласовать оплату и получение с продавцом @'+esc(seller)+'. Бот не показывает реквизиты и не принимает оплату автоматически.',
 [[{text:'Написать продавцу',url:sellerUrl(note)}],[{text:'Назад в магазин',callback_data:'catalog'}],[{text:'Меню',callback_data:'home'}]]);
 };
 if(q){
 await customer('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
 const d=String(q.data||'');
 if(!registered && ['catalog','shop_numbers','shop_numbers_4','shop_numbers_7','shop_stars','shop_verify'].includes(d)) return requireUser();
 if(d==='home'){customerStates.delete(tgId);return home(msg.message_id,msg);}
 if(d==='catalog')return store(msg);
 if(d==='rules')return edit(customer,chat,msg.message_id,
 '<b>📘 ПРАВИЛА VEYGRAM</b>\n<i>Главное о номерах, заказах и безопасности</i>\n\n<b>1. Бесплатный номер</b>\nПри первом запуске выбери +7, +1 или +380. Номер закрепляется за аккаунтом и показывается на главной. Это номер Veygram, не SIM-карта.\n\n<b>2. Номера +888</b>\nЭто внутренние номера для профиля. Они не принимают SMS и не подходят для входа. Наличие и условия продавец подтвердит до оплаты.\n\n<b>3. Заказы и оплата</b>\nОформление проходит через @'+esc(seller)+'. Перед оплатой уточни товар, цену и способ получения. Бот не принимает оплату автоматически.\n\n<b>4. Цифровые товары</b>\nПроверь характеристики до оплаты. После передачи цифрового товара возврат может быть ограничен применимыми правилами и законом.\n\n<b>5. Безопасность</b>\nНикому не сообщай код входа и пароль. Администратор Veygram никогда не просит код подтверждения.',
 [[{text:'‹ Назад',callback_data:'home'}],[{text:'Открыть магазин',callback_data:'catalog'}]]);
 if(d==='shop_numbers_4'||d==='shop_numbers_7')return products('anonymous_number',0,d==='shop_numbers_4'?4:7);
 if(d==='shop_numbers'||d==='anon')return photoCard(chat,msg,SHOP_ART.numbers,
 '<b>Анонимные номера +888</b>\nВнутренний номер для профиля — навсегда. Это не SIM-карта и не номер для получения SMS.\n\nВыбери длину:',
 [[{text:'+888 · 4 цифры',callback_data:'shop_numbers_4'}],
  [{text:'+888 · 7 цифр',callback_data:'shop_numbers_7'}],
  [{text:'‹ Назад к категориям',callback_data:'catalog'}]]);
 if(d==='shop_stars')return photoCard(chat,msg,SHOP_ART.stars,
 '<b>Veygram Stars</b>\nВыбери пакет или укажи своё количество. Стоимость подтвердит продавец.',
 [[{text:'1 000 ⭐',callback_data:'stars_order:1000'},{text:'10 000 ⭐',callback_data:'stars_order:10000'}],
  [{text:'50 000 ⭐',callback_data:'stars_order:50000'}],
  [{text:'Другое количество',callback_data:'stars_custom'}],
  [{text:'‹ В магазин',callback_data:'catalog'}]]);
 if(d.startsWith('stars_order:')){
 const amount=Number(d.split(':')[1]);
 if(![1000,10000,50000].includes(amount))return store(msg);
  const note=sellerContactText(amount.toLocaleString('ru-RU')+' звёзд Veygram');
 return photoCard(chat,msg,artUrl('/bot-art/product/stars/STARS_'+amount+'.png'),'<b>'+amount.toLocaleString('ru-RU')+' звёзд Veygram</b>\n\nЦена согласуется с продавцом перед оплатой. Заказ и выдача выполняются вручную.',
 [[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад',callback_data:'shop_stars'}]]);
 }
 if(d==='stars_custom'){customerStates.set(tgId,{type:'custom_stars'});return edit(customer,chat,msg.message_id,'Отправь нужное количество звёзд Veygram одним числом.',[[{text:'Отмена',callback_data:'shop_stars'}]]);}
 if(d==='shop_verify')return photoCard(chat,msg,artUrl('/bot-art/product/profile_decoration/verify.png'),
 '<b>Верификация</b>\nВыбери отметку для профиля.',
 [[{text:'Галочка · 100 ⭐ / 120 ₽',callback_data:'mark_buy:CHECK'}],
  [{text:'SCAM · 30 ⭐ / 30 ₽',callback_data:'mark_buy:SCAM'}],
  [{text:'FAKE · 30 ⭐ / 30 ₽',callback_data:'mark_buy:FAKE'}],
  [{text:'‹ Назад в магазин',callback_data:'catalog'}]]);
 if(d.startsWith('mark_buy:')){const code=d.slice(9);const item=code==='CHECK'?{title:'Галочка',stars:100,rub:120}:code==='FAKE'?{title:'Метка FAKE',stars:30,rub:30}:code==='SCAM'||code==='SKAM'?{title:'Метка SCAM',stars:30,rub:30}:null;if(!item)return store(msg);const note=sellerContactText(item.title);return photoCard(chat,msg,artUrl('/bot-art/product/profile_decoration/'+encodeURIComponent(code)+'.png'),'<b>'+esc(item.title)+'</b>\n\n<b>Цена:</b> '+item.stars+' ⭐ / '+item.rub+' ₽\n\nОформление и выдача — вручную через продавца.',[[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад к верификации',callback_data:'shop_verify'}],[{text:'Назад в магазин',callback_data:'catalog'}]]);}
 if(d.startsWith('blist:')){const a=d.split(':');return products(a[1],Number(a[2])||0,a[3]?Number(a[3]):null);}
 if(d.startsWith('bproduct:')){
 const productParts=d.split(':');
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[productParts[1]]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар больше недоступен.');
 const p=r.rows[0],curr=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null);
 const digits=Number(productParts[2])||null;
 const rows=curr.map(k=>[{text:priceText(p.prices[k],k),callback_data:'bpay:'+p.code+':'+k}]);
 const backList=p.product_type==='anonymous_number'
  ? 'blist:anonymous_number:0'+(digits?':'+digits:'')
  : 'blist:'+p.product_type+':0';
 rows.push([{text:'‹ Назад к товарам',callback_data:backList}]);
 const numberInfo=p.product_type==='anonymous_number'
  ? '\n\nНомер закрепляется за тобой навсегда. Это не SIM-карта и не для SMS.'
  : p.product_type==='profile_decoration' ? '\n\nМетка приобретается навсегда.' : '';
 return photoCard(chat,msg,artUrl('/bot-art/product/'+p.product_type+'/'+encodeURIComponent(p.code)+'.png'),'<b>'+esc(p.title)+'</b>\n━━━━━━━━━━━━━━━━━━\n'+esc(p.description||'Описание товара уточняется.')+numberInfo+'\n\n<b>Выбери способ оплаты</b>\nПосле оформления продавец подтвердит оплату и выдачу.',rows);
 }
 if(d.startsWith('bpay:')){
 const a=d.split(':'),u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[a[1]]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар недоступен.');
 const price=Number(r.rows[0].prices?.[a[2]]);
 if(!price)return edit(customer,chat,msg.message_id,'Способ оплаты недоступен.');
 try{return showRequest(await makeRequest(r.rows[0],a[2],price));}catch(e){return edit(customer,chat,msg.message_id,esc(e.message));}
 }
 if(d==='purchases'){
 const u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT id,product_title,total,payment_method,status FROM bot_purchase_requests WHERE user_id=$1 ORDER BY id DESC LIMIT 15',[String(u.id)]);
 const assets=await pool.query('SELECT asset_code FROM shop_user_assets WHERE user_id=$1 ORDER BY id DESC LIMIT 15',[String(u.id)]);
 const statusLabel={contact_pending:'Ожидает связи с продавцом',completed:'Выполнена',cancelled:'Отменена'};
 const lines=r.rows.map(x=>'#'+x.id+' · '+x.product_title+' · '+priceText(x.total,x.payment_method)+' · '+(statusLabel[x.status]||x.status));
 return edit(customer,chat,msg.message_id,'<b>Мои покупки</b>\n\nЗаявки:\n'+esc(lines.join('\n')||'Пока нет заявок.')+'\n\nВыдано:\n'+esc(assets.rows.map(x=>x.asset_code).join('\n')||'Пока ничего не выдано.'),
 [[{text:'Связаться с продавцом',url:sellerUrl('Мои заявки Veygram. ID '+u.id)}],[{text:'Меню',callback_data:'home'}]]);
 }
 if(d==='promo_history') { const u=await requireUser();if(!u)return; const r=await pool.query('SELECT pc.code,pr.status,pr.created_at FROM promo_redemptions pr JOIN promo_codes pc ON pc.id=pr.promo_id WHERE pr.user_id=$1 ORDER BY pr.id DESC LIMIT 20',[String(u.id)]); const statusLabel={pending:'На проверке',approved:'Одобрен',rejected:'Отклонён'}; const lines=r.rows.map(x=>x.code+' · '+(statusLabel[x.status]||x.status)+' · '+new Date(x.created_at).toLocaleString('ru-RU')); return edit(customer,chat,msg.message_id,'<b>История промокодов</b>\n'+esc(lines.join('\n')||'Пока пусто.'),[[{text:'Меню',callback_data:'home'}]]); }
 if(d==='promo'){customerStates.set(tgId,{type:'promo'});return edit(customer,chat,msg.message_id,'Отправь промокод одним сообщением.',[[{text:'Отмена',callback_data:'home'}]]);}
 if(d==='support_history') {
 const u=await userByTg(tgId);
 if(!u)return edit(customer,chat,msg.message_id,'Сначала зарегистрируйся в Veygram.',[[{text:'Меню',callback_data:'home'}]]);
 const r=await pool.query('SELECT id,status,subject FROM support_tickets WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 10',[String(u.id)]);
 const statusLabel={open:'Открыто',in_progress:'В обработке',closed:'Закрыто'};
 const rows=r.rows.map(x=>[{text:'#'+x.id+' · '+(statusLabel[x.status]||x.status)+' · '+String(x.subject||'').slice(0,25),callback_data:'myticket:'+x.id}]);
 rows.push([{text:'Новое обращение',callback_data:'support'}],[{text:'Меню',callback_data:'home'}]);
 return edit(customer,chat,msg.message_id,r.rowCount?'<b>Мои обращения</b>':'Обращений пока нет.',rows);
 }
 if(d.startsWith('myticket:')) {
 const u=await userByTg(tgId);if(!u)return;
 const id=Number(d.slice(9));
 const t=await pool.query('SELECT id,status,subject FROM support_tickets WHERE id=$1 AND user_id=$2',[id,String(u.id)]);
 if(!t.rowCount)return edit(customer,chat,msg.message_id,'Обращение не найдено.');
 const h=await pool.query('SELECT sender_type,message_type,text FROM support_messages WHERE ticket_id=$1 ORDER BY id DESC LIMIT 10',[id]);
 const lines=h.rows.reverse().map(x=>x.sender_type+': '+(x.text||'['+x.message_type+']'));
 const statusLabel={open:'Открыто',in_progress:'В обработке',closed:'Закрыто'};
 const rows=[[{text:'Продолжить обращение',callback_data:'support'}],[{text:'К обращениям',callback_data:'support_history'}],[{text:'Главное меню',callback_data:'home'}]];
 return edit(customer,chat,msg.message_id,'<b>Обращение #'+id+'</b>\nСтатус: '+(statusLabel[t.rows[0].status]||t.rows[0].status)+'\n\n'+esc(lines.join('\n')),rows);
 }
 if(d==='support'){customerStates.set(tgId,{type:'support'});return edit(customer,chat,msg.message_id,'Напиши сообщение в поддержку. Можно приложить фото, видео или документ.',[[{text:'Отмена',callback_data:'home'}]]);}
 return;
 }
 const text=String(m.text||m.caption||'').trim();
 if(text==='/start'||text==='/menu'){customerStates.delete(tgId);return home();}
 const state=customerStates.get(tgId);
 if(state?.type==='custom_stars'){
 customerStates.delete(tgId);
 const amount=Number(text.replace(/[\s,_]/g,''));
 if(!Number.isSafeInteger(amount)||amount<1||amount>1000000000)
 return send(customer,chat,'Укажи целое число от 1 до 1 000 000 000.',[[{text:'Назад к звёздам',callback_data:'shop_stars'}]]);
  const note=sellerContactText(amount.toLocaleString('ru-RU')+' звёзд Veygram');
 return photoCard(chat,null,artUrl('/bot-art/product/stars/STARS_'+amount+'.png'),'<b>⭐ Заказ: '+amount.toLocaleString('ru-RU')+' звёзд Veygram</b>\n\n<b>Цена:</b> уточняется у продавца. Проверь данные и отправь сообщение продавцу.',
 [[{text:'Связаться с продавцом',url:sellerUrl(note)}],[{text:'Назад к звёздам',callback_data:'shop_stars'}]]);
 }
 if(state?.type==='promo'){
 customerStates.delete(tgId);
 const u=await requireUser();if(!u)return;
 const c=await pool.connect();
 try{
 await c.query('BEGIN');
 const p=await c.query("SELECT * FROM promo_codes WHERE upper(code)=upper($1) AND active=TRUE AND (expires_at IS NULL OR expires_at>NOW()) AND (max_activations IS NULL OR activation_count<max_activations) FOR UPDATE",[text.toUpperCase()]);
 if(!p.rowCount)throw new Error('Промокод недействителен или закончился.');
 const r=await c.query("INSERT INTO promo_redemptions(promo_id,user_id,status) VALUES($1,$2,'pending') ON CONFLICT(promo_id,user_id) DO NOTHING RETURNING id",[p.rows[0].id,String(u.id)]);
 if(!r.rowCount)throw new Error('Ты уже активировал этот промокод.');
 await c.query('UPDATE promo_codes SET activation_count=activation_count+1 WHERE id=$1',[p.rows[0].id]);
 await c.query('COMMIT');
 return send(customer,chat,'Промокод принят. Награда сохранена и ожидает обработки Veygram Admin.');
 }catch(e){await c.query('ROLLBACK');return send(customer,chat,esc(e.message));}finally{c.release();}
 }
 if(state?.type==='support'||(!m.text&&(m.sticker||m.photo||m.video||m.document||m.voice||m.audio||m.animation||m.video_note))){
 const u=await requireUser();if(!u)return;
 const rate=await pool.query("INSERT INTO bot_support_rate_limits(telegram_id,last_message_at,message_count) VALUES($1,NOW(),1) ON CONFLICT(telegram_id) DO UPDATE SET message_count=CASE WHEN bot_support_rate_limits.last_message_at<NOW()-INTERVAL '1 minute' THEN 1 ELSE bot_support_rate_limits.message_count+1 END,last_message_at=NOW() RETURNING message_count",[tgId]);
 if(Number(rate.rows[0].message_count)>settings.get('support_per_minute'))return send(customer,chat,'Слишком много сообщений. Подожди минуту и попробуй снова.');
 const ticket=await createSupport(u.id,text,m);
 if(adminToken&&adminId){
 const ids=await notify('<b>Новое сообщение в поддержке #'+ticket+'</b>\nПользователь: <code>'+esc(u.id)+'</code>\n'+esc(text||'[вложение]'),[[{text:'Открыть обращение',callback_data:'ticket:'+ticket}]],['manager','support']);
 for(const id of ids)await sendFile(id,m,false).catch(e=>console.error('Support attachment:',e.message));
 }
 customerStates.set(tgId,{type:'support'});
 return send(customer,chat,'Сообщение добавлено в обращение #'+ticket+'. Ответ придёт сюда.',[[{text:'Меню',callback_data:'home'}]]);
 }
 return send(customer,chat,'Нажми /start, чтобы открыть меню.');
 }

 return {onCustomer,onAdmin};
}
module.exports={createBotHandlers,makeBotApi,withoutPremiumEmoji,veygramPremiumKeyboard,veygramPremiumText};
