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

function createBotHandlers(pool, {customerToken, adminToken, adminId, adminPhone, tgApi='https://api.telegram.org', onStarsCredit=()=>{}, grantPremium=async()=>false}={}) {
 const customer = makeBotApi(customerToken, tgApi);
 const admin = makeBotApi(adminToken, tgApi);
 const customerStates = new Map();
 const sendFile = (chatId, message, toCustomer) => relay({api:tgApi, fromToken:toCustomer?adminToken:customerToken, toToken:toCustomer?customerToken:adminToken, chatId, message});
 const { onAdmin, notify } = createAdminHandler(pool, {admin, customer, sendFile, adminId, adminPhone, onStarsCredit, grantPremium});

 async function send(api, chat, text, keyboard) {
 return api('sendMessage', {chat_id:chat, text:veygramPremiumText(text), parse_mode:'HTML',
 ...(keyboard ? {reply_markup:kb(keyboard)} : {})});
 }
 async function edit(api, chat, messageId, text, keyboard) {
 return api('editMessageText', {chat_id:chat,message_id:messageId,text:veygramPremiumText(text),parse_mode:'HTML',
 reply_markup:kb(keyboard || [[{text:'Меню',callback_data:'home'}]])});
 }
 async function getCatalog() {
 const r = await pool.query(`SELECT code,title,description,price,currency,item_type,quantity_available
 FROM catalog_items WHERE active=TRUE ORDER BY id DESC LIMIT 50`);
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
 const priceText=(v,c)=>c==='RUB'?v+' ₽':c==='XTR'?v+' Telegram Stars':v+' TON';
 const linked=await userByTg(tgId);
 const menu=[
 [{text:'Магазин',callback_data:'catalog'},{text:'Мои покупки',callback_data:'purchases'}],
 [{text:'Промокод',callback_data:'promo'},{text:'История промокодов',callback_data:'promo_history'}],
 [{text:'Поддержка',callback_data:'support'},{text:'Мои обращения',callback_data:'support_history'}],
 [{text:'Профиль',callback_data:'profile'}]
 ];
 const homeText=linked
 ? '<b>VEYGRAM</b>\n'+esc(settings.get('welcome'))+'\n\nВыбери нужный раздел.'
 : '<b>VEYGRAM</b>\nМагазин цифровых товаров и сервисов.\n\nДля покупок сначала зарегистрируйся через основной бот авторизации Veygram и получи бесплатный номер +1 или +7. После регистрации вернись сюда.';
 const home=id=>id?edit(customer,chat,id,homeText,menu):send(customer,chat,homeText,menu);
 const store=id=>edit(customer,chat,id,'<b>Магазин Veygram</b>\nВыбери категорию товара:',[
 [{text:'Анонимные номера +888',callback_data:'shop_numbers'}],
 [{text:'Юзернеймы Veygram',callback_data:'shop_names'}],
 [{text:'Veygram Stars',callback_data:'shop_stars'}],
 [{text:'Главное меню',callback_data:'home'}]
 ]);
 const requireUser=async()=>{
 if(linked)return linked;
 await send(customer,chat,'Сначала зарегистрируйся через основной бот авторизации Veygram и получи бесплатный номер +1 или +7. После регистрации вернись сюда — аккаунт привяжется автоматически.',[[{text:'Главное меню',callback_data:'home'}]]);
 return null;
 };
 const products=async(type,page=0)=>{
 const r=await pool.query("SELECT code,title,description,prices,quantity_available FROM bot_products WHERE active=TRUE AND product_type=$1 AND (quantity_available IS NULL OR quantity_available>0) ORDER BY id LIMIT 8 OFFSET $2",[type,page*8]);
 const n=await pool.query("SELECT count(*)::int n FROM bot_products WHERE active=TRUE AND product_type=$1 AND (quantity_available IS NULL OR quantity_available>0)",[type]);
 const rows=[];
 if(type==='anonymous_number'){
 for(let i=0;i<r.rows.length;i+=2) rows.push(r.rows.slice(i,i+2).map(x=>({text:x.title,callback_data:'bproduct:'+x.code})));
 } else {
 for(const x of r.rows) rows.push([{text:x.title+' · '+priceText(x.prices?.RUB,'RUB'),callback_data:'bproduct:'+x.code}]);
 }
 if(page)rows.push([{text:'Назад',callback_data:'blist:'+type+':'+(page-1)}]);
 if((page+1)*8<n.rows[0].n)rows.push([{text:'Ещё ',callback_data:'blist:'+type+':'+(page+1)}]);
 rows.push([{text:'Главное меню',callback_data:'home'}]);
 const intro=type==='anonymous_number'
 ? '<b>Анонимные номера Veygram</b>\n50 уникальных внутренних номеров +888. Каждый номер отличается от остальных.\nВыбери номер:'
 : '<b>Veygram Stars</b>\nВыбери пакет. Оформление вручную через @'+esc(seller)+'.';
 return edit(customer,chat,msg.message_id,intro,rows);
 };
 const names=async(page=0)=>{
 const r=await pool.query("SELECT id,username,language,rarity FROM bot_usernames WHERE active=TRUE AND owner_user_id IS NULL AND reserved_request_id IS NULL ORDER BY CASE language WHEN 'cyrillic' THEN 0 ELSE 1 END,username LIMIT 8 OFFSET $1",[page*8]);
 const n=await pool.query("SELECT count(*)::int n FROM bot_usernames WHERE active=TRUE AND owner_user_id IS NULL AND reserved_request_id IS NULL");
 const price=settings.namePrice;
 const tiers=l=>['ordinary','beautiful','rare'].map(r=>settings.get('price_'+l+'_'+r)).join(' / ');
 const rows=r.rows.map(x=>[{text:'@'+x.username+' · '+price(x)+' ₽',callback_data:'bname:'+x.id}]);
 if(page)rows.push([{text:'Назад',callback_data:'bnames:'+(page-1)}]);
 if((page+1)*8<n.rows[0].n)rows.push([{text:'Ещё ',callback_data:'bnames:'+(page+1)}]);
 rows.push([{text:'Главное меню',callback_data:'home'}]);
 return edit(customer,chat,msg.message_id,'<b>Юзернеймы Veygram</b>\nПокупка навсегда.\nЛатиница: '+tiers('latin')+' ₽. Кириллица: '+tiers('cyrillic')+' ₽.',rows);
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
 const makeNameRequest=async(id)=>{
 const c=await pool.connect();
 try{
 await c.query('BEGIN');
 await checkLimit(c);
 const r=await c.query('SELECT * FROM bot_usernames WHERE id=$1 AND active=TRUE AND owner_user_id IS NULL AND reserved_request_id IS NULL FOR UPDATE',[id]);
 if(!r.rowCount)throw new Error('Имя уже недоступно.');
 const x=r.rows[0],price=settings.namePrice(x);
 const z=await c.query("INSERT INTO bot_purchase_requests(user_id,telegram_id,product_code,product_type,product_title,quantity,payment_method,unit_price,total,status,seller_username) VALUES($1,$2,$3,'veygram_username',$4,1,'RUB',$5,$5,'contact_pending',$6) RETURNING id",[String(linked.id),tgId,'username:'+id,'@'+x.username,price,seller]);
 await c.query('UPDATE bot_usernames SET reserved_request_id=$1 WHERE id=$2',[z.rows[0].id,id]);
 await c.query('COMMIT');return {id:z.rows[0].id,title:'@'+x.username,total:price,currency:'RUB'};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 };
 const showRequest=async r=>{
 const note='Здравствуйте! Хочу купить в Veygram.\nТовар: '+r.title+'\nСумма: '+priceText(r.total,r.currency)+'\nЗаявка: #'+r.id+'\nVeygram ID: '+linked.id+'\nTelegram: @'+(from.username||'не указан');
 if(adminToken&&adminId)await notify('<b>Новая заявка #'+r.id+'</b>\n'+esc(r.title)+' · '+esc(priceText(r.total,r.currency))+'\nVeygram ID: <code>'+esc(linked.id)+'</code>',[[{text:'Открыть заявку',callback_data:'botreq:'+r.id}]],['manager']);
 return send(customer,chat,'<b>Заявка #'+r.id+' создана.</b>\n'+esc(r.title)+'\nК оплате: <b>'+esc(priceText(r.total,r.currency))+'</b>\n\nДля завершения напиши продавцу @'+esc(seller)+'. Бот не показывает реквизиты и не принимает оплату автоматически.',
 [[{text:'Написать продавцу',url:sellerUrl(note)}],[{text:'Мои покупки',callback_data:'purchases'}],[{text:'Меню',callback_data:'home'}]]);
 };
 if(q){
 await customer('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
 const d=String(q.data||'');
 if(d==='home'){customerStates.delete(tgId);return home(msg.message_id);}
 if(d==='catalog')return store(msg.message_id);
 if(d==='shop_numbers'||d==='anon')return products('anonymous_number');
 if(d==='shop_names'||d==='usernames')return names();
 if(d==='shop_stars')return products('stars');
 if(d.startsWith('blist:')){const a=d.split(':');return products(a[1],Number(a[2])||0);}
 if(d.startsWith('bnames:'))return names(Number(d.slice(7))||0);
 if(d.startsWith('bproduct:')){
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[d.slice(9)]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар больше недоступен.');
 const p=r.rows[0],curr=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null);
 const rows=curr.map(k=>[{text:priceText(p.prices[k],k),callback_data:'bpay:'+p.code+':'+k}]);
 rows.push([{text:'Назад',callback_data:p.product_type==='anonymous_number'?'shop_numbers':p.product_type==='stars'?'shop_stars':'shop_names'}]);
 const numberInfo=p.product_type==='anonymous_number'
 ? '\n\nВнутренний номер Veygram, не является SIM-картой и не принимает SMS.'
 : '';
 return edit(customer,chat,msg.message_id,'<b>'+esc(p.title)+'</b>\n'+esc(p.description||'')+numberInfo+'\n\nВыбери способ оплаты. Покупка оформляется через продавца.',rows);
 }
 if(d.startsWith('bpay:')){
 const a=d.split(':'),u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[a[1]]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар недоступен.');
 const price=Number(r.rows[0].prices?.[a[2]]);
 if(!price)return edit(customer,chat,msg.message_id,'Способ оплаты недоступен.');
 try{return showRequest(await makeRequest(r.rows[0],a[2],price));}catch(e){return edit(customer,chat,msg.message_id,esc(e.message));}
 }
 if(d.startsWith('bname:')){
 const u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT * FROM bot_usernames WHERE id=$1 AND active=TRUE AND owner_user_id IS NULL AND reserved_request_id IS NULL',[Number(d.slice(6))]);
 if(!r.rowCount)return edit(customer,chat,msg.message_id,'Имя уже недоступно.');
 const x=r.rows[0],price=settings.namePrice(x);
 return edit(customer,chat,msg.message_id,'<b>@'+esc(x.username)+'</b>\nЦена: '+price+' ₽\nПокупка навсегда.',[[{text:'Купить за '+price+' ₽',callback_data:'bbuyname:'+x.id}],[{text:'Назад',callback_data:'usernames'}]]);
 }
 if(d.startsWith('bbuyname:')){
 const u=await requireUser();if(!u)return;
 try{return showRequest(await makeNameRequest(Number(d.slice(9))));}catch(e){return edit(customer,chat,msg.message_id,esc(e.message));}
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
 if(d==='profile'){
 const u=await requireUser();if(!u)return;
 const r=await pool.query('SELECT username FROM bot_usernames WHERE owner_user_id=$1 UNION SELECT asset_code AS username FROM shop_user_assets WHERE user_id=$1 AND asset_type=$2',[String(u.id),'veygram_username']);
 const n=await pool.query("SELECT asset_code FROM shop_user_assets WHERE user_id=$1 AND asset_type='phone_number' ORDER BY id DESC",[String(u.id)]);
 return edit(customer,chat,msg.message_id,'<b>Профиль</b>\nИмя: '+esc(u.name||'—')+'\nTelegram ID: <code>'+esc(tgId)+'</code>\nTelegram: @'+esc(from.username||'не указан')+'\nАнонимные номера: '+esc(n.rows.map(x=>x.asset_code).join(', ')||'нет')+'\nЮзернеймы: '+esc(r.rows.map(x=>'@'+String(x.username).replace(/^@/,'')).join(', ')||'нет'),[[{text:'Меню',callback_data:'home'}]]);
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
