// Separate customer-facing Veygram Bot and owner-only Veygram Admin.
// Existing login-code bot (BOT_TOKEN) remains untouched.
'use strict';
const crypto = require('crypto');
const shop = require('./shop');

function makeBotApi(token, api) {
  return async (method, body) => {
    if (!token) throw new Error('Bot token is not configured');
    const r = await fetch(`${api}/bot${token}/${method}`, {
      method: 'POST', headers: {'content-type':'application/json'},
      body: JSON.stringify(body)
    });
    const data = await r.json();
    if (!data.ok) throw new Error(data.description || `Telegram ${method} failed`);
    return data.result;
  };
}
const esc = s => String(s ?? '').replace(/[<>&]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));

/* VEYGRAM_PREMIUM_EMOJI_PATCH */
const VEYGRAM_PREMIUM_EMOJI = Object.freeze({"👀":"5210956306952758910","🙂":"5461117441612462242","⚡️":"5456140674028019486","☄️":"5224607267797606837","🛍":"5229064374403998351","⛔️":"5260293700088511294","🚫":"5240241223632954241","❗️":"5274099962655816924","‼️":"5440660757194744323","⁉️":"5314504236132747481","❓":"5436113877181941026","⚠️":"5447644880824181073","🌐":"5447410659077661506","💬":"5443038326535759644","💭":"5467538555158943525","📊":"5231200819986047254","🔼":"5449683594425410231","🔽":"5447183459602669338","🕯":"5451882707875276247","📈":"5244837092042750681","📉":"5246762912428603768","✔️":"5206607081334906820","❌":"5210952531676504517","🆒":"5222079954421818267","🔔":"5458603043203327669","🥸":"5391112412445288650","🤡":"5269531045165816230","🫦":"5395444514028529554","📌":"5397782960512444700","💵":"5409048419211682843","💸":"5231005931550030290","💱":"5402186569006210455","▶️":"5264919878082509254","🔴":"5411225014148014586","🟢":"5416081784641168838","➡️":"5416117059207572332","🔥":"5424972470023104089","💥":"5276032951342088188","🎙":"5294339927318739359","🎤":"5224736245665511429","📣":"5424818078833715060","🤫":"5431609822288033666","👎":"5449875686837726134","🗣️":"5460795800101594035","🔍":"5231012545799666522","🛡":"5251203410396458957","🔗":"5271604874419647061","🖥":"5282843764451195532","©":"5323442290708985472","ℹ️":"5334544901428229844","👍":"5337080053119336309","⏸":"5359543311897998264","💯":"5341498088408234504","🔄":"5375338737028841420","🔝":"5415655814079723871","🆕":"5382357040008021292","🔜":"5440621591387980068","📍":"5391032818111363540","➕":"5397916757333654639","💎":"5427168083074628963","⭐️":"5438496463044752972","✨":"5325547803936572038","👑":"5217822164362739968","🗑":"5445267414562389170","🔖":"5222444124698853913","✉️":"5253742260054409879","🔒":"5296369303661067030","😮":"5303479226882603449","📎":"5305265301917549162","⚙️":"5341715473882955310","🎮":"5361741454685256344","🔈":"5388632425314140043","⌛":"5386367538735104399","⬇️":"5406745015365943482","☀️":"5402477260982731644","🌧":"5399913388845322366","🌛":"5449569374065152798","❄️":"5449449325434266744","🌈":"5409109841538994759","💧":"5393512611968995988","🗓":"5413879192267805083","💡":"5422439311196834318","🥇":"5440539497383087970","🥈":"5447203607294265305","🥉":"5453902265922376865","🎵":"5463107823946717464","🆓":"5406756500108501710","✏️":"5395444784611480792","🚨":"5395695537687123235","💝":"5465263910414195580","🧸":"5397915559037785261","🎁":"5203996991054432397","🌹":"5440911110838425969","🎂":"5370999492914976897","💐":"5395347834314696158","🚀":"5445284980978621387","🏆":"5409008750893734809","💍":"5402100905883488232","🍾":"5370900768796711127"});
const VEYGRAM_EMOJI_ENTRIES = Object.entries(VEYGRAM_PREMIUM_EMOJI).sort((a,b)=>b[0].length-a[0].length);
function veygramPremiumText(value) {
  let text = String(value ?? '');
  for (const [emoji,id] of VEYGRAM_EMOJI_ENTRIES) {
    text = text.split(emoji).join('<tg-emoji emoji-id="' + id + '">' + emoji + '</tg-emoji>');
  }
  return text;
}
function veygramPremiumKeyboard(rows) {
  return (rows || []).map(row => row.map(button => {
    if (!button || typeof button !== 'object' || !button.text) return button;
    const label = String(button.text);
    const match = VEYGRAM_EMOJI_ENTRIES.find(([emoji]) => label.startsWith(emoji));
    if (!match) return button;
    return {
      ...button,
      text: label.slice(match[0].length).trimStart() || label,
      icon_custom_emoji_id: match[1]
    };
  }));
}

const kb = rows => ({inline_keyboard: veygramPremiumKeyboard(rows)});
const money = (v,c) => `${v} ${c || ''}`.trim();

function createBotHandlers(pool, {customerToken, adminToken, adminId, tgApi='https://api.telegram.org', seller='rodass9'}={}) {
  const customer = makeBotApi(customerToken, tgApi);
  const admin = makeBotApi(adminToken, tgApi);
  const customerStates = new Map();
  const adminStates = new Map();

  async function send(api, chat, text, keyboard) {
    return api('sendMessage', {chat_id:chat, text:veygramPremiumText(text), parse_mode:'HTML',
      ...(keyboard ? {reply_markup:kb(keyboard)} : {})});
  }
  async function edit(api, chat, messageId, text, keyboard) {
    return api('editMessageText', {chat_id:chat,message_id:messageId,text:veygramPremiumText(text),parse_mode:'HTML',
      reply_markup:kb(keyboard || [[{text:'⬅️ Меню',callback_data:'home'}]])});
  }
  async function getCatalog() {
    const r = await pool.query(`SELECT code,title,description,price,currency,item_type,quantity_available
      FROM catalog_items WHERE active=TRUE ORDER BY id DESC LIMIT 50`);
    return r.rows;
  }
  async function userByTg(tgId) {
    const r = await pool.query(`SELECT id,name,username FROM users WHERE id=$1 LIMIT 1`,[String(tgId)]);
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
        VALUES($1,'user',$2,$3,$4,$5::jsonb)`,[id,msg?.photo?'photo':msg?.video?'video':msg?.document?'document':'text',String(text||''),msg?.photo?.slice(-1)[0]?.file_id||msg?.video?.file_id||msg?.document?.file_id||null,JSON.stringify({telegram_chat_id:msg?.chat?.id})]);
      await c.query('COMMIT'); return id;
    } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }

  async function onCustomer(up) {
    const m=up.message, q=up.callback_query, msg=m||q?.message, from=m?.from||q?.from;
    if (!msg || !from) return;
    const chat=msg.chat.id, tgId=String(from.id);
    if (q) {
      await customer('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
      const data=String(q.data||'');
      if (data==='home') return edit(customer,chat,msg.message_id,'<b>VEYGRAM</b>\nВыбери действие:',[
        [{text:'🛍 Магазин',callback_data:'catalog'}],[{text:'📦 Мои заказы',callback_data:'orders'}],
        [{text:'🎟 Промокод',callback_data:'promo'}],[{text:'💬 Поддержка',callback_data:'support'}],
        [{text:'👤 Связаться с продавцом',url:`https://t.me/${seller}`}]
      ]);
      if (data==='catalog') {
        const items=await getCatalog();
        const rows=items.map(x=>[{text:`${x.title} · ${money(x.price,x.currency)}`,callback_data:`item:${x.code}`}]);
        rows.push([{text:'⬅️ Меню',callback_data:'home'}]);
        return edit(customer,chat,msg.message_id,items.length?'🛍 <b>Каталог Veygram</b>\nВыбери товар:':'Каталог пока пуст. Скоро здесь появятся товары.',rows);
      }
      if (data.startsWith('item:')) {
        const code=data.slice(5), r=await pool.query(`SELECT * FROM catalog_items WHERE code=$1 AND active=TRUE`,[code]);
        if (!r.rowCount) return edit(customer,chat,msg.message_id,'Товар больше недоступен.',[[{text:'⬅️ Каталог',callback_data:'catalog'}]]);
        const x=r.rows[0];
        return edit(customer,chat,msg.message_id,`<b>${esc(x.title)}</b>\n${esc(x.description||'')}\nЦена: <b>${esc(money(x.price,x.currency))}</b>\n\nДля оформления нажми кнопку. Оплата и выдача согласуются с продавцом.`,[
          [{text:'Оформить заказ',callback_data:`buy:${code}`}],
          [{text:'Связаться с продавцом',url:`https://t.me/${seller}`}],
          [{text:'⬅️ Каталог',callback_data:'catalog'}]
        ]);
      }
      if (data.startsWith('buy:')) {
        const u=await userByTg(tgId);
        if (!u) return edit(customer,chat,msg.message_id,'Сначала привяжи Telegram к аккаунту Veygram через приложение. После этого вернись сюда.',[[{text:'Связаться с продавцом',url:`https://t.me/${seller}`}],[{text:'Меню',callback_data:'home'}]]);
        try {
          const order=await shop.createOrder(pool,u.id,{code:data.slice(4),quantity:1,payment_method:'sbp',idempotency_key:crypto.randomBytes(18).toString('hex')});
          return edit(customer,chat,msg.message_id,`✅ Заказ создан\nНомер: <code>${order.id}</code>\nСумма: <b>${esc(money(order.total,order.currency))}</b>\n\nСвяжись с продавцом для согласования оплаты. Укажи номер заказа и свой Veygram ID: <code>${esc(u.id)}</code>.`,[
            [{text:'Написать продавцу',url:`https://t.me/${seller}`}],[{text:'Мои заказы',callback_data:'orders'}],[{text:'Меню',callback_data:'home'}]
          ]);
        } catch(e) { return edit(customer,chat,msg.message_id,`Не удалось создать заказ: ${esc(e.message)}`); }
      }
      if (data==='orders') {
        const u=await userByTg(tgId); if(!u) return edit(customer,chat,msg.message_id,'Аккаунт Veygram пока не привязан.',[[{text:'Меню',callback_data:'home'}]]);
        const r=await pool.query(`SELECT id,status,total,currency,created_at FROM orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10`,[String(u.id)]);
        const t=r.rows.map(x=>`${x.id}\n${x.status} · ${money(x.total,x.currency)}`).join('\n\n');
        return edit(customer,chat,msg.message_id,t?`📦 <b>Твои заказы</b>\n\n${esc(t)}`:'Заказов пока нет.',[[{text:'Меню',callback_data:'home'}]]);
      }
      if (data==='promo') { customerStates.set(tgId,{type:'promo'}); return edit(customer,chat,msg.message_id,'Отправь промокод одним сообщением.',[[{text:'Отмена',callback_data:'home'}]]); }
      if (data==='support') { customerStates.set(tgId,{type:'support'}); return edit(customer,chat,msg.message_id,'Напиши сообщение в поддержку. Можно приложить фото, видео или документ следующим сообщением.',[[{text:'Отмена',callback_data:'home'}]]); }
      return;
    }
    const text=String(m.text||'').trim();
    if (text==='/start') return send(customer,chat,'<b>Добро пожаловать в Veygram!</b>\nМагазин и поддержка Veygram.',[
      [{text:'🛍 Магазин',callback_data:'catalog'}],[{text:'📦 Мои заказы',callback_data:'orders'}],
      [{text:'🎟 Промокод',callback_data:'promo'}],[{text:'💬 Поддержка',callback_data:'support'}],
      [{text:'👤 Связаться с продавцом',url:`https://t.me/${seller}`}]
    ]);
    const state=customerStates.get(tgId);
    if(state?.type==='promo') {
      customerStates.delete(tgId);
      const u=await userByTg(tgId); if(!u) return send(customer,chat,'Сначала привяжи аккаунт Veygram в приложении.');
      const code=text.toUpperCase();
      const c=await pool.query(`SELECT * FROM promo_codes WHERE upper(code)=upper($1) AND active=TRUE AND (expires_at IS NULL OR expires_at>NOW()) AND (max_activations IS NULL OR activation_count<max_activations)`,[code]);
      if(!c.rowCount) return send(customer,chat,'Промокод недействителен или закончился.');
      try {
        await pool.query(`INSERT INTO promo_redemptions(promo_id,user_id,status) VALUES($1,$2,'pending')`,[c.rows[0].id,String(u.id)]);
        return send(customer,chat,'Промокод принят. Награду проверит Veygram Admin.');
      } catch { return send(customer,chat,'Ты уже активировал этот промокод.'); }
    }
    if(state?.type==='support' || (!m.text && (m.photo||m.video||m.document))) {
      customerStates.delete(tgId);
      const u=await userByTg(tgId); if(!u) return send(customer,chat,'Для обращения привяжи аккаунт Veygram в приложении.');
      const ticket=await createSupport(u.id,text,m);
      return send(customer,chat,`Обращение #${ticket} отправлено. Ответ придёт сюда после обработки поддержкой.`);
    }
    return send(customer,chat,'Нажми /start, чтобы открыть меню.');
  }

  async function onAdmin(up) {
    const m=up.message,q=up.callback_query,msg=m||q?.message,from=m?.from||q?.from;
    if(!msg||!from) return;
    const chat=msg.chat.id, adminUser=String(from.id);
    if(!adminId || adminUser!==String(adminId)) return send(admin,chat,'⛔ Доступ запрещён.');
    if(q) {
      await admin('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
      const d=String(q.data||'');
      if(d==='home') return edit(admin,chat,msg.message_id,'<b>VEYGRAM ADMIN</b>\nВыбери раздел:',[
        [{text:'📊 Статистика',callback_data:'stats'}],[{text:'📦 Заказы',callback_data:'orders'}],
        [{text:'💬 Поддержка',callback_data:'tickets'}],[{text:'🛍 Каталог',callback_data:'products'}],
        [{text:'🎟 Промокоды',callback_data:'promos'}],[{text:'👥 Пользователи',callback_data:'users'}]
      ]);
      if(d==='stats') {
        const [u,o,t,p]=await Promise.all([
          pool.query('SELECT count(*)::int n FROM users'),
          pool.query("SELECT count(*)::int n FROM orders WHERE status='pending'"),
          pool.query("SELECT count(*)::int n FROM support_tickets WHERE status IN ('open','in_progress')"),
          pool.query('SELECT count(*)::int n FROM catalog_items WHERE active=true')
        ]);
        return edit(admin,chat,msg.message_id,`📊 <b>Статистика</b>\nПользователи: ${u.rows[0].n}\nОжидают обработки заказов: ${o.rows[0].n}\nОткрытые обращения: ${t.rows[0].n}\nАктивные товары: ${p.rows[0].n}`,[[{text:'Меню',callback_data:'home'}]]);
      }
      if(d==='orders') {
        const r=await pool.query(`SELECT id,user_id,total,currency,status FROM orders ORDER BY created_at DESC LIMIT 15`);
        const rows=r.rows.map(x=>[{text:`${x.status} · ${x.total} ${x.currency} · ${x.id.slice(0,8)}`,callback_data:`order:${x.id}`}]);
        rows.push([{text:'Меню',callback_data:'home'}]);
        return edit(admin,chat,msg.message_id,r.rowCount?'📦 <b>Заказы</b>': 'Заказов пока нет.',rows);
      }
      if(d.startsWith('order:')) {
        const id=d.slice(6),r=await pool.query('SELECT * FROM orders WHERE id=$1',[id]); if(!r.rowCount) return edit(admin,chat,msg.message_id,'Заказ не найден.');
        const o=r.rows[0];
        return edit(admin,chat,msg.message_id,`<b>Заказ</b>\nID: <code>${o.id}</code>\nПользователь: <code>${esc(o.user_id)}</code>\nСумма: ${esc(o.total)} ${esc(o.currency)}\nСтатус: ${esc(o.status)}\n\nПосле проверки оплаты можно отметить заказ оплаченным и выдать товар.`,[
          [{text:'Подтвердить оплату и выдать',callback_data:`fulfill:${id}`}],[{text:'Меню',callback_data:'home'}]
        ]);
      }
      if(d.startsWith('fulfill:')) {
        const id=d.slice(8),c=await pool.connect();
        try {
          await c.query('BEGIN');
          const r=await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE',[id]);
          if(!r.rowCount) throw new Error('Заказ не найден');
          const o=r.rows[0];
          if(o.status==='completed') { await c.query('COMMIT'); return edit(admin,chat,msg.message_id,'Заказ уже выдан.'); }
          if(o.status!=='pending'&&o.status!=='paid') throw new Error('Нельзя выдать заказ со статусом '+o.status);
          await c.query("UPDATE orders SET status='paid',paid_at=COALESCE(paid_at,NOW()),updated_at=NOW() WHERE id=$1",[id]);
          await c.query(`INSERT INTO order_fulfillments(order_id,status,idempotency_key) VALUES($1,'pending',$2) ON CONFLICT(order_id) DO NOTHING`,[id,'order:'+id]);
          await c.query('COMMIT');
          const result=await shop.fulfillOrder(pool,id);
          return edit(admin,chat,msg.message_id,result.completed?'✅ Оплата отмечена, товар выдан.':'Не удалось завершить выдачу.');
        } catch(e) { await c.query('ROLLBACK').catch(()=>{}); return edit(admin,chat,msg.message_id,'Ошибка: '+esc(e.message)); }
        finally { c.release(); }
      }
      if(d==='tickets') {
        const r=await pool.query(`SELECT id,user_id,status,subject FROM support_tickets ORDER BY updated_at DESC LIMIT 15`);
        const rows=r.rows.map(x=>[{text:`#${x.id} · ${x.status} · ${String(x.subject||'').slice(0,25)}`,callback_data:`ticket:${x.id}`}]);
        rows.push([{text:'Меню',callback_data:'home'}]);
        return edit(admin,chat,msg.message_id,r.rowCount?'💬 <b>Обращения</b>':'Обращений нет.',rows);
      }
      if(d.startsWith('ticket:')) {
        const id=d.slice(7),r=await pool.query(`SELECT t.*,m.sender_type,m.text,m.message_type,m.created_at AS msg_at FROM support_tickets t LEFT JOIN LATERAL (SELECT * FROM support_messages WHERE ticket_id=t.id ORDER BY id DESC LIMIT 1) m ON TRUE WHERE t.id=$1`,[id]);
        if(!r.rowCount) return edit(admin,chat,msg.message_id,'Обращение не найдено.');
        const x=r.rows[0]; adminStates.set(String(chat),{type:'reply',ticket:id});
        return edit(admin,chat,msg.message_id,`Обращение #${id}\nПользователь: ${x.user_id}\nСтатус: ${x.status}\nПоследнее сообщение (${x.sender_type||'—'}):\n${esc(x.text||'[вложение]')}\n\nОтправь ответ отдельным сообщением.`,[[{text:'Закрыть обращение',callback_data:`close:${id}`}],[{text:'Меню',callback_data:'home'}]]);
      }
      if(d.startsWith('close:')) {
        const id=d.slice(6); await pool.query("UPDATE support_tickets SET status='closed',closed_at=NOW(),updated_at=NOW() WHERE id=$1",[id]);
        return edit(admin,chat,msg.message_id,`Обращение #${id} закрыто.`,[[{text:'Обращения',callback_data:'tickets'}]]);
      }
      if(d==='products') {
        const r=await pool.query('SELECT code,title,price,currency,active FROM catalog_items ORDER BY id DESC LIMIT 20');
        const t=r.rows.map(x=>`${x.active?'🟢':'⚪'} ${x.title} · ${x.price} ${x.currency} [${x.code}]`).join('\n');
        adminStates.set(String(chat),{type:'product'});
        return edit(admin,chat,msg.message_id,`🛍 <b>Каталог</b>\n${esc(t||'Пока пусто.')}\n\nДля добавления отправь:\n<code>code | Название | описание | цена | валюта | тип</code>\nНапример: <code>username1 | Имя Veygram | Ник | 100 | RUB | veygram_username</code>`,[[{text:'Меню',callback_data:'home'}]]);
      }
      if(d==='promos') {
        adminStates.set(String(chat),{type:'promo'});
        const r=await pool.query('SELECT code,active,activation_count,max_activations FROM promo_codes ORDER BY id DESC LIMIT 20');
        const t=r.rows.map(x=>`${x.active?'🟢':'⚪'} ${x.code} · ${x.activation_count}/${x.max_activations??'∞'}`).join('\n');
        return edit(admin,chat,msg.message_id,`🎟 <b>Промокоды</b>\n${esc(t||'Промокодов нет.')}\n\nСоздать: <code>КОД | количество активаций</code>\nНаграды настраиваются отдельно в БД на этом этапе.`,[[{text:'Меню',callback_data:'home'}]]);
      }
      if(d==='users') { adminStates.set(String(chat),{type:'usersearch'}); return edit(admin,chat,msg.message_id,'Отправь Veygram ID пользователя. Для ручной выдачи это внутренний ID аккаунта.',[[{text:'Меню',callback_data:'home'}]]); }
      if(d.startsWith('issueuser:')) {
        const userId=d.slice(10);
        const u=await pool.query('SELECT id,name FROM users WHERE id=$1',[userId]);
        if(!u.rowCount) return edit(admin,chat,msg.message_id,'Пользователь не найден.');
        adminStates.set(String(chat),{type:'issue_item',userId});
        return edit(admin,chat,msg.message_id,`Ручная выдача для ${esc(u.rows[0].name||'пользователя')} (ID ${esc(userId)}).\n\nОтправь: тип | код | название\nПримеры:\n<code>stars | 500</code>\n<code>veygram_username | крутой | @крутой</code>\n<code>phone_number | +888123456 | Номер</code>\n<code>profile_decoration | neon | Неоновая рамка</code>`,[[{text:'Меню',callback_data:'home'}]]);
      }
      return;
    }
    const text=String(m.text||'').trim();
    if(text==='/start') return send(admin,chat,'<b>VEYGRAM ADMIN</b>\nЗакрытая панель владельца.',[
      [{text:'📊 Статистика',callback_data:'stats'}],[{text:'📦 Заказы',callback_data:'orders'}],
      [{text:'💬 Поддержка',callback_data:'tickets'}],[{text:'🛍 Каталог',callback_data:'products'}],
      [{text:'🎟 Промокоды',callback_data:'promos'}],[{text:'👥 Пользователи',callback_data:'users'}]
    ]);
    const st=adminStates.get(String(chat));
    if(st?.type==='reply') {
      const t=await pool.query(`SELECT user_id FROM support_tickets WHERE id=$1`,[st.ticket]);
      if(!t.rowCount) return send(admin,chat,'Обращение не найдено.');
      await pool.query(`INSERT INTO support_messages(ticket_id,sender_type,message_type,text) VALUES($1,'admin','text',$2)`,[st.ticket,text]);
      await pool.query("UPDATE support_tickets SET status='in_progress',updated_at=NOW() WHERE id=$1",[st.ticket]);
      // Forward answer to the customer's Telegram chat only when account linkage is present.
      const u=await pool.query(`SELECT data FROM users WHERE id=$1`,[String(t.rows[0].user_id)]);
      const tg=t.rows[0].user_id;
      if(tg) await customer('sendMessage',{chat_id:tg,text:'💬 Ответ поддержки Veygram:\n'+text}).catch(()=>{});
      adminStates.delete(String(chat)); return send(admin,chat,'Ответ сохранён и отправлен, если Telegram привязан.');
    }
    if(st?.type==='product') {
      const p=text.split('|').map(x=>x.trim());
      if(p.length!==6) return send(admin,chat,'Нужно 6 полей через |.');
      const [code,title,description,price,currency,itemType]=p;
      await pool.query(`INSERT INTO catalog_items(item_type,code,title,description,price,currency,metadata,active) VALUES($1,$2,$3,$4,$5,$6,'{}',TRUE) ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,price=EXCLUDED.price,currency=EXCLUDED.currency,item_type=EXCLUDED.item_type,active=TRUE`,[itemType,code,title,description,price,currency]);
      adminStates.delete(String(chat)); return send(admin,chat,'Товар сохранён в каталоге.');
    }
    if(st?.type==='promo') {
      const p=text.split('|').map(x=>x.trim()), code=(p[0]||'').toUpperCase(), max=p[1]?Number(p[1]):null;
      if(!/^[A-Z0-9_-]{3,40}$/.test(code)|| (max!==null&&(!Number.isSafeInteger(max)||max<1))) return send(admin,chat,'Формат: КОД | лимит (лимит можно не указывать).');
      await pool.query(`INSERT INTO promo_codes(code,rewards,max_activations,active) VALUES($1,'[]',$2,TRUE) ON CONFLICT(code) DO UPDATE SET active=TRUE,max_activations=EXCLUDED.max_activations`,[code,max]);
      adminStates.delete(String(chat)); return send(admin,chat,'Промокод создан. Для назначения награды требуется настроить rewards JSON.');
    }
    if(st?.type==='usersearch') {
      const r=await pool.query('SELECT id,name,username FROM users WHERE id=$1 OR username ILIKE $2 OR name ILIKE $2 LIMIT 10',[text,'%'+text.replace(/[%_]/g,'')+'%']);
      if(!r.rowCount) { adminStates.delete(String(chat)); return send(admin,chat,'Пользователь не найден.'); }
      const rows=r.rows.map(x=>[{text:`${x.name||'Пользователь'} · ${x.id}`,callback_data:`issueuser:${x.id}`}]);
      rows.push([{text:'Меню',callback_data:'home'}]);
      return send(admin,chat,'Выбери пользователя для ручной выдачи:',rows);
    }
    if(st?.type==='issue_item') {
      const parts=text.split('|').map(x=>x.trim());
      if(parts.length<2) return send(admin,chat,'Формат: тип | код | название (название необязательно).');
      const [type,code,title=''] = parts;
      if(!['stars','veygram_username','phone_number','profile_decoration'].includes(type))
        return send(admin,chat,'Допустимые типы: stars, veygram_username, phone_number, profile_decoration.');
      const metadata = type==='stars' ? {stars:Number(code)} :
        type==='veygram_username' ? {username:code} :
        type==='phone_number' ? {number:code} : {decoration:code};
      if(type==='stars' && (!Number.isSafeInteger(metadata.stars)||metadata.stars<1))
        return send(admin,chat,'Для Stars укажи положительное целое число в поле кода.');
      const orderId=crypto.randomUUID();
      const items=[{code,title:title||code,item_type:type,metadata,quantity:1}];
      await pool.query(`INSERT INTO orders(id,user_id,status,total,currency,idempotency_key,items,paid_at,completed_at)
        VALUES($1,$2,'paid',0,'MANUAL',$3,$4::jsonb,NOW(),NULL)`,
        [orderId,st.userId,'manual:'+orderId,JSON.stringify(items)]);
      await pool.query(`INSERT INTO order_fulfillments(order_id,status,idempotency_key)
        VALUES($1,'pending',$2)`,[orderId,'manual:'+orderId]);
      const result=await shop.fulfillOrder(pool,orderId);
      adminStates.delete(String(chat));
      return send(admin,chat,result.completed?'✅ Ручная выдача выполнена.\nЗаказ: '+orderId:'Выдача не завершена.');
    }
    return send(admin,chat,'Нажми /start для открытия панели.');
  }
  return {onCustomer,onAdmin};
}
module.exports={createBotHandlers};
