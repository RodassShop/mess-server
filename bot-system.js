// Separate customer-facing Veygram Bot and owner-only Veygram Admin.
// Existing login-code bot (BOT_TOKEN) remains untouched.
'use strict';
const crypto = require('crypto');
const shop = require('./shop');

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
function veygramButtonEmoji(label) {
  const value = String(label || '').toLowerCase();
  const rules = [
    [/магазин|каталог|товар|store|shop/, '🛍'],
    [/анон|номер|phone/, '🥸'],
    [/имя|имена|username|ник/, '🔖'],
    [/покуп|заказ|выдан|истори/, '🎁'],
    [/промо|скидк|активац/, '💎'],
    [/поддерж|обращ|ответ|сообщен/, '💬'],
    [/профил|аккаунт|пользоват|user/, '🙂'],
    [/купить|оплат|продав|заявк|связат/, '💵'],
    [/подтверд|выполн|одобрит|готово|сохран/, '✔️'],
    [/отмен|отклон|удал|закрыть/, '❌'],
    [/назад|меню|ещё|далее|продолж/, '➡️'],
    [/статист|числ|аналит/, '📊'],
    [/настрой|параметр/, '⚙️'],
    [/поиск|найти|найден/, '🔍'],
    [/ссылка|перейти|открыть/, '🔗'],
    [/безопас|защит/, '🛡']
  ];
  for (const [pattern, emoji] of rules) if (pattern.test(value)) return VEYGRAM_PREMIUM_EMOJI[emoji];
  return VEYGRAM_PREMIUM_EMOJI['ℹ️'];
}
function veygramPremiumKeyboard(rows) {
  return (rows || []).map(row => row.map(button => {
    if (!button || typeof button !== 'object' || !button.text) return button;
    const label = String(button.text);
    const match = VEYGRAM_EMOJI_ENTRIES.find(([emoji]) => label.startsWith(emoji));
    const cleanLabel = match
      ? (label.slice(match[0].length).trimStart() || label)
      : (label.replace(/^\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?\s*/u, '') || label);
    return {
      ...button,
      text: cleanLabel,
      icon_custom_emoji_id: button.icon_custom_emoji_id || match?.[1] || veygramButtonEmoji(cleanLabel)
    };
  }));
}

const kb = rows => ({inline_keyboard: veygramPremiumKeyboard(rows)});
const money = (v,c) => `${v} ${c || ''}`.trim();

function createBotHandlers(pool, {customerToken, adminToken, adminId, adminPhone, tgApi='https://api.telegram.org', seller='rodass9', onStarsCredit=()=>{}}={}) {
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
    const sellerUrl = text => 'https://t.me/'+seller+'?text='+encodeURIComponent(text);
    const priceText=(v,c)=>c==='RUB'?v+' ₽':c==='XTR'?v+' Telegram Stars':v+' TON';
    const linked=await userByTg(tgId);
    const menu=[
      [{text:'🛍 Магазин',callback_data:'catalog'},{text:'🥸 Анонимные номера',callback_data:'anon'}],
      [{text:'🔖 Имена Veygram',callback_data:'usernames'},{text:'📦 Мои покупки',callback_data:'purchases'}],
      [{text:'🎟 Промокод',callback_data:'promo'},{text:'🧾 История промокодов',callback_data:'promo_history'}],
      [{text:'💬 Поддержка',callback_data:'support'},{text:'📨 Мои обращения',callback_data:'support_history'}],
      [{text:'👤 Профиль',callback_data:'profile'}]
    ];
    const homeText=linked
      ? '<b>Добро пожаловать в Veygram! 👋</b>\\nТвой магазин цифровых товаров, анонимных номеров и уникальных имён.\\n\\nВыбери нужный раздел ниже.'
      : '<b>Добро пожаловать в Veygram! 👋</b>\\nЗдесь можно приобрести анонимный номер +888, имя Veygram и другие товары.\\n\\n<b>Новый пользователь?</b> Сначала открой основной бот авторизации Veygram, нажми /start и получи бесплатный начальный номер <b>+1 или +7</b>. Затем вернись сюда — аккаунт подключится автоматически.';
    const home=id=>id?edit(customer,chat,id,homeText,menu):send(customer,chat,homeText,menu);
    const requireUser=async()=>{
      if(linked)return linked;
      await send(customer,chat,'Сначала зарегистрируйся через основной бот авторизации Veygram и получи бесплатный номер +1 или +7. После регистрации вернись сюда — аккаунт привяжется автоматически.',[[{text:'⬅️ Главное меню',callback_data:'home'}]]);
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
      if(page)rows.push([{text:'⬅️ Назад',callback_data:'blist:'+type+':'+(page-1)}]);
      if((page+1)*8<n.rows[0].n)rows.push([{text:'Ещё ➡️',callback_data:'blist:'+type+':'+(page+1)}]);
      rows.push([{text:'⬅️ Главное меню',callback_data:'home'}]);
      const intro=type==='anonymous_number'
        ? '<b>🥸 Анонимные номера Veygram</b>\\n50 уникальных внутренних номеров +888. Каждый номер отличается от остальных.\\n\\n<b>100 ₽ · 100 Telegram Stars · 0.8 TON</b>\\nВыбери номер:'
        : '<b>🛍 Магазин Veygram</b>\\nВыбери товар. Оформление вручную через @'+esc(seller)+'.';
      return edit(customer,chat,msg.message_id,intro,rows);
    };
    const names=async(page=0)=>{
      const r=await pool.query("SELECT id,username,language,rarity FROM bot_usernames WHERE active=TRUE AND owner_user_id IS NULL AND reserved_request_id IS NULL ORDER BY CASE language WHEN 'cyrillic' THEN 0 ELSE 1 END,username LIMIT 8 OFFSET $1",[page*8]);
      const n=await pool.query("SELECT count(*)::int n FROM bot_usernames WHERE active=TRUE AND owner_user_id IS NULL AND reserved_request_id IS NULL");
      const price=x=>x.language==='cyrillic'?({ordinary:50,beautiful:90,rare:150}[x.rarity]):({ordinary:20,beautiful:40,rare:70}[x.rarity]);
      const rows=r.rows.map(x=>[{text:'@'+x.username+' · '+price(x)+' ₽',callback_data:'bname:'+x.id}]);
      if(page)rows.push([{text:'⬅️ Назад',callback_data:'bnames:'+(page-1)}]);
      if((page+1)*8<n.rows[0].n)rows.push([{text:'Ещё ➡️',callback_data:'bnames:'+(page+1)}]);
      rows.push([{text:'⬅️ Главное меню',callback_data:'home'}]);
      return edit(customer,chat,msg.message_id,'<b>🔖 Имена Veygram</b>\\nПокупка навсегда.\\nЛатиница: 20 / 40 / 70 ₽. Кириллица: 50 / 90 / 150 ₽.',rows);
    };
    const makeRequest=async(p,currency,price)=>{
      const c=await pool.connect();
      try{
        await c.query('BEGIN');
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
        const r=await c.query('SELECT * FROM bot_usernames WHERE id=$1 AND active=TRUE AND owner_user_id IS NULL AND reserved_request_id IS NULL FOR UPDATE',[id]);
        if(!r.rowCount)throw new Error('Имя уже недоступно.');
        const x=r.rows[0],price=x.language==='cyrillic'?({ordinary:50,beautiful:90,rare:150}[x.rarity]):({ordinary:20,beautiful:40,rare:70}[x.rarity]);
        const z=await c.query("INSERT INTO bot_purchase_requests(user_id,telegram_id,product_code,product_type,product_title,quantity,payment_method,unit_price,total,status,seller_username) VALUES($1,$2,$3,'veygram_username',$4,1,'RUB',$5,$5,'contact_pending',$6) RETURNING id",[String(linked.id),tgId,'username:'+id,'@'+x.username,price,seller]);
        await c.query('UPDATE bot_usernames SET reserved_request_id=$1 WHERE id=$2',[z.rows[0].id,id]);
        await c.query('COMMIT');return {id:z.rows[0].id,title:'@'+x.username,total:price,currency:'RUB'};
      }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    };
    const showRequest=async r=>{
      const note='Здравствуйте! Хочу купить в Veygram.\nТовар: '+r.title+'\nСумма: '+priceText(r.total,r.currency)+'\nЗаявка: #'+r.id+'\nVeygram ID: '+linked.id+'\nTelegram: @'+(from.username||'не указан');
      if(adminToken&&adminId)await send(admin,adminId,'🧾 <b>Новая заявка #'+r.id+'</b>\n'+esc(r.title)+' · '+esc(priceText(r.total,r.currency))+'\nVeygram ID: <code>'+esc(linked.id)+'</code>',[[{text:'Открыть заявку',callback_data:'botreq:'+r.id}]]).catch(()=>{});
      return send(customer,chat,'✅ <b>Заявка #'+r.id+' создана.</b>\n'+esc(r.title)+'\nК оплате: <b>'+esc(priceText(r.total,r.currency))+'</b>\n\nДля завершения напиши продавцу @'+esc(seller)+'. Бот не показывает реквизиты и не принимает оплату автоматически.',
        [[{text:'✉️ Написать продавцу',url:sellerUrl(note)}],[{text:'📦 Мои покупки',callback_data:'purchases'}],[{text:'Меню',callback_data:'home'}]]);
    };
    if(q){
      await customer('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
      const d=String(q.data||'');
      if(d==='home'){customerStates.delete(tgId);return home(msg.message_id);}
      if(d==='catalog')return products('stars');
      if(d==='anon')return products('anonymous_number');
      if(d==='usernames')return names();
      if(d.startsWith('blist:')){const a=d.split(':');return products(a[1],Number(a[2])||0);}
      if(d.startsWith('bnames:'))return names(Number(d.slice(7))||0);
      if(d.startsWith('bproduct:')){
        const r=await pool.query('SELECT * FROM bot_products WHERE code=$1 AND active=TRUE',[d.slice(9)]);
        if(!r.rowCount)return edit(customer,chat,msg.message_id,'Товар больше недоступен.');
        const p=r.rows[0],curr=['RUB','XTR','TON'].filter(k=>p.prices&&p.prices[k]!=null);
        const rows=curr.map(k=>[{text:priceText(p.prices[k],k),callback_data:'bpay:'+p.code+':'+k}]);
        rows.push([{text:'Назад',callback_data:p.product_type==='anonymous_number'?'anon':'catalog'}]);
        const numberInfo=p.product_type==='anonymous_number'
          ? '\\n\\n<b>Стоимость:</b> 100 ₽ / 100 Telegram Stars / 0.8 TON\\nВнутренний номер Veygram, не является SIM-картой и не принимает SMS.'
          : '';
        return edit(customer,chat,msg.message_id,'<b>'+esc(p.title)+'</b>\\n'+esc(p.description||'')+numberInfo+'\\n\\nВыбери способ оплаты. Покупка оформляется через продавца.',rows);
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
        const x=r.rows[0],price=x.language==='cyrillic'?({ordinary:50,beautiful:90,rare:150}[x.rarity]):({ordinary:20,beautiful:40,rare:70}[x.rarity]);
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
        const lines=r.rows.map(x=>'#'+x.id+' · '+x.product_title+' · '+priceText(x.total,x.payment_method)+' · '+x.status);
        return edit(customer,chat,msg.message_id,'<b>📦 Мои покупки</b>\n\nЗаявки:\n'+esc(lines.join('\n')||'Пока нет заявок.')+'\n\nВыдано:\n'+esc(assets.rows.map(x=>x.asset_code).join('\n')||'Пока ничего не выдано.'),
          [[{text:'Связаться с продавцом',url:sellerUrl('Мои заявки Veygram. ID '+u.id)}],[{text:'Меню',callback_data:'home'}]]);
      }
      if(d==='profile'){
        const u=await requireUser();if(!u)return;
        const r=await pool.query('SELECT username FROM bot_usernames WHERE owner_user_id=$1 UNION SELECT asset_code AS username FROM shop_user_assets WHERE user_id=$1 AND asset_type=$2',[String(u.id),'veygram_username']);
        const n=await pool.query("SELECT asset_code FROM shop_user_assets WHERE user_id=$1 AND asset_type='phone_number' ORDER BY id DESC",[String(u.id)]);
        return edit(customer,chat,msg.message_id,'<b>👤 Профиль</b>\nИмя: '+esc(u.name||'—')+'\nVeygram ID: <code>'+esc(u.id)+'</code>\nТелефон для входа: <code>'+esc(u.phone||'—')+'</code>\nАнонимные номера: '+esc(n.rows.map(x=>x.asset_code).join(', ')||'нет')+'\nTelegram: @'+esc(from.username||'не указан')+'\nИмена: '+esc(r.rows.map(x=>'@'+String(x.username).replace(/^@/,'')).join(', ')||'нет'),[[{text:'Меню',callback_data:'home'}]]);
      }
      if(d==='promo_history') { const u=await requireUser();if(!u)return; const r=await pool.query('SELECT pc.code,pr.status,pr.created_at FROM promo_redemptions pr JOIN promo_codes pc ON pc.id=pr.promo_id WHERE pr.user_id=$1 ORDER BY pr.id DESC LIMIT 20',[String(u.id)]); const lines=r.rows.map(x=>x.code+' · '+x.status+' · '+new Date(x.created_at).toLocaleString('ru-RU')); return edit(customer,chat,msg.message_id,'<b>🧾 История промокодов</b>\n'+esc(lines.join('\n')||'Пока пусто.'),[[{text:'Меню',callback_data:'home'}]]); }
      if(d==='promo'){customerStates.set(tgId,{type:'promo'});return edit(customer,chat,msg.message_id,'Отправь промокод одним сообщением.',[[{text:'Отмена',callback_data:'home'}]]);}
      if(d==='support_history') {
        const u=await userByTg(tgId);
        if(!u)return edit(customer,chat,msg.message_id,'Сначала зарегистрируйся в Veygram.',[[{text:'Меню',callback_data:'home'}]]);
        const r=await pool.query('SELECT id,status,subject FROM support_tickets WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 10',[String(u.id)]);
        const rows=r.rows.map(x=>[{text:'#'+x.id+' · '+x.status+' · '+String(x.subject||'').slice(0,25),callback_data:'myticket:'+x.id}]);
        rows.push([{text:'Новое обращение',callback_data:'support'}],[{text:'Меню',callback_data:'home'}]);
        return edit(customer,chat,msg.message_id,r.rowCount?'📨 <b>Мои обращения</b>':'Обращений пока нет.',rows);
      }
      if(d.startsWith('myticket:')) {
        const u=await userByTg(tgId);if(!u)return;
        const id=Number(d.slice(9));
        const t=await pool.query('SELECT id,status,subject FROM support_tickets WHERE id=$1 AND user_id=$2',[id,String(u.id)]);
        if(!t.rowCount)return edit(customer,chat,msg.message_id,'Обращение не найдено.');
        const h=await pool.query('SELECT sender_type,message_type,text FROM support_messages WHERE ticket_id=$1 ORDER BY id DESC LIMIT 10',[id]);
        const lines=h.rows.reverse().map(x=>x.sender_type+': '+(x.text||'['+x.message_type+']'));
        const rows=[[{text:'Продолжить обращение',callback_data:'support'}],[{text:'К обращениям',callback_data:'support_history'}],[{text:'Меню',callback_data:'home'}]];
        return edit(customer,chat,msg.message_id,'<b>Обращение #'+id+'</b>\nСтатус: '+t.rows[0].status+'\n\n'+esc(lines.join('\n')),rows);
      }
      if(d==='support'){customerStates.set(tgId,{type:'support'});return edit(customer,chat,msg.message_id,'Напиши сообщение в поддержку. Можно приложить фото, видео или документ.',[[{text:'Отмена',callback_data:'home'}]]);}
      return;
    }
    const text=String(m.text||'').trim();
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
    if(state?.type==='support'||(!m.text&&(m.photo||m.video||m.document||m.voice||m.audio||m.animation||m.video_note))){
      const u=await requireUser();if(!u)return;
      const rate=await pool.query("INSERT INTO bot_support_rate_limits(telegram_id,last_message_at,message_count) VALUES($1,NOW(),1) ON CONFLICT(telegram_id) DO UPDATE SET message_count=CASE WHEN bot_support_rate_limits.last_message_at<NOW()-INTERVAL '1 minute' THEN 1 ELSE bot_support_rate_limits.message_count+1 END,last_message_at=NOW() RETURNING message_count",[tgId]);
      if(Number(rate.rows[0].message_count)>8)return send(customer,chat,'Слишком много сообщений. Подожди минуту и попробуй снова.');
      const ticket=await createSupport(u.id,text,m);
      if(adminToken&&adminId){
        await send(admin,adminId,'💬 <b>Новое сообщение в поддержке #'+ticket+'</b>\nПользователь: <code>'+esc(u.id)+'</code>\n'+esc(text||'[вложение]'),[[{text:'Открыть обращение',callback_data:'ticket:'+ticket}]]).catch(()=>{});
        await admin('copyMessage',{chat_id:adminId,from_chat_id:chat,message_id:m.message_id}).catch(()=>{});
      }
      customerStates.set(tgId,{type:'support'});
      return send(customer,chat,'Сообщение добавлено в обращение #'+ticket+'. Ответ придёт сюда.',[[{text:'Меню',callback_data:'home'}]]);
    }
    return send(customer,chat,'Нажми /start, чтобы открыть меню.');
  }

  async function onAdmin(up) {
    const m=up.message,q=up.callback_query,msg=m||q?.message,from=m?.from||q?.from;
    if(!msg||!from) return;
    const chat=msg.chat.id, adminUser=String(from.id);
    if(!adminId || adminUser!==String(adminId)) return send(admin,chat,'⛔ Доступ запрещён.');
    if(adminPhone){const owner=await pool.query('SELECT 1 FROM users WHERE id=$1 AND phone=$2 LIMIT 1',[adminUser,String(adminPhone)]);if(!owner.rowCount)return send(admin,chat,'⛔ Не пройдена проверка владельца по привязанному номеру.');}
    if(q) {
      await admin('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
      const d=String(q.data||'');
      if(d==='home') { adminStates.delete(String(chat)); return edit(admin,chat,msg.message_id,'<b>VEYGRAM ADMIN</b>\nВыбери раздел:',[
        [{text:'📊 Статистика',callback_data:'stats'}],[{text:'📦 Заказы',callback_data:'orders'}],[{text:'🧾 Заявки бота',callback_data:'botrequests'}],
        [{text:'💬 Поддержка',callback_data:'tickets'}],[{text:'🛍 Каталог',callback_data:'products'}],
        [{text:'🛍 Каталог бота',callback_data:'botproducts'}],[{text:'🔖 Имена Veygram',callback_data:'botnames'}],
        [{text:'🎟 Промокоды',callback_data:'promos'}],[{text:'👥 Пользователи',callback_data:'users'}]
      ]); }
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
        adminStates.delete(String(chat));
        const r=await pool.query(`SELECT id,user_id,status,subject FROM support_tickets ORDER BY updated_at DESC LIMIT 15`);
        const rows=r.rows.map(x=>[{text:`#${x.id} · ${x.status} · ${String(x.subject||'').slice(0,25)}`,callback_data:`ticket:${x.id}`}]);
        rows.push([{text:'Меню',callback_data:'home'}]);
        return edit(admin,chat,msg.message_id,r.rowCount?'💬 <b>Обращения</b>':'Обращений нет.',rows);
      }
      if(d.startsWith('ticket:')) {
        const id=d.slice(7),r=await pool.query(`SELECT t.*,m.sender_type,m.text,m.message_type,m.created_at AS msg_at FROM support_tickets t LEFT JOIN LATERAL (SELECT * FROM support_messages WHERE ticket_id=t.id ORDER BY id DESC LIMIT 1) m ON TRUE WHERE t.id=$1`,[id]);
        if(!r.rowCount) return edit(admin,chat,msg.message_id,'Обращение не найдено.');
        const x=r.rows[0]; adminStates.set(String(chat),{type:'reply',ticket:id});
        return edit(admin,chat,msg.message_id,`Обращение #${id}\nПользователь: ${x.user_id}\nСтатус: ${x.status}\nПоследнее сообщение (${x.sender_type||'—'}):\n${esc(x.text||'[вложение]')}\n\nОтправь ответ отдельным сообщением.`,[[{text:'Ответить',callback_data:`reply:${id}`}],[{text:x.status==='closed'?'Открыть обращение':'Закрыть обращение',callback_data:`toggle-ticket:${id}`}],[{text:'Меню',callback_data:'home'}]]);
      }
      if(d.startsWith('reply:')) { const id=d.slice(6); adminStates.set(String(chat),{type:'reply',ticket:id}); return edit(admin,chat,msg.message_id,'Отправь ответ текстом или вложением для обращения #'+id+'.',[[{text:'Меню',callback_data:'home'}]]); }
      if(d.startsWith('toggle-ticket:')) {
        const id=d.slice(14),r=await pool.query("UPDATE support_tickets SET status=CASE WHEN status='closed' THEN 'open' ELSE 'closed' END,closed_at=CASE WHEN status='closed' THEN NULL ELSE NOW() END,updated_at=NOW() WHERE id=$1 RETURNING status",[id]);
        adminStates.delete(String(chat));
        return edit(admin,chat,msg.message_id,'Обращение #'+id+': '+(r.rows[0]?.status||'не найдено'),[[{text:'К обращениям',callback_data:'tickets'}]]);
      }
      if(d.startsWith('close:')) {
        const id=d.slice(6); await pool.query("UPDATE support_tickets SET status='closed',closed_at=NOW(),updated_at=NOW() WHERE id=$1",[id]);
        return edit(admin,chat,msg.message_id,`Обращение #${id} закрыто.`,[[{text:'Обращения',callback_data:'tickets'}]]);
      }
      if(d==='botrequests') {
        adminStates.delete(String(chat));
        const r=await pool.query("SELECT id,product_title,total,payment_method,status FROM bot_purchase_requests ORDER BY id DESC LIMIT 20");
        const rows=r.rows.map(x=>[{text:'#'+x.id+' · '+x.product_title+' · '+x.total+' '+x.payment_method+' · '+x.status,callback_data:'botreq:'+x.id}]);
        rows.push([{text:'Меню',callback_data:'home'}]);
        return edit(admin,chat,msg.message_id,r.rowCount?'🧾 <b>Заявки Veygram Bot</b>':'Заявок пока нет.',rows);
      }
      if(d.startsWith('botreq:')) {
        const r=await pool.query('SELECT * FROM bot_purchase_requests WHERE id=$1',[Number(d.slice(6))]);
        if(!r.rowCount)return edit(admin,chat,msg.message_id,'Заявка не найдена.');
        const x=r.rows[0];
        return edit(admin,chat,msg.message_id,'<b>Заявка #'+x.id+'</b>\nПользователь: <code>'+esc(x.user_id)+'</code>\nTelegram ID: <code>'+esc(x.telegram_id)+'</code>\nТовар: '+esc(x.product_title)+' · '+x.quantity+'\nСумма: '+esc(x.total)+' '+esc(x.payment_method)+'\nСтатус: '+esc(x.status),
          [[{text:'Отметить выполненной',callback_data:'botdone:'+x.id}],[{text:'Отменить и вернуть в продажу',callback_data:'botcancel:'+x.id}],[{text:'Написать покупателю',url:'tg://user?id='+x.telegram_id}],[{text:'Назад',callback_data:'botrequests'}]]);
      }
      if(d.startsWith('botdone:')) {
        const id=Number(d.slice(7));
        const r=await pool.query("SELECT * FROM bot_purchase_requests WHERE id=$1 AND status IN ('contact_pending','processing')",[id]);
        if(!r.rowCount)return edit(admin,chat,msg.message_id,'Заявка уже закрыта или не найдена.');
        const request=r.rows[0],orderId=crypto.randomUUID();
        let itemType=request.product_type,metadata={};
        if(itemType==='anonymous_number'){itemType='phone_number';metadata.number=request.product_title;}
        else if(itemType==='veygram_username'){metadata.username=request.product_title;}
        else if(itemType==='stars'){metadata.stars=Number(String(request.product_code).split('_')[1]);}
        const items=[{code:request.product_code,title:request.product_title,item_type:itemType,metadata,quantity:request.quantity}];
        const existing=await pool.query('SELECT id FROM orders WHERE idempotency_key=$1',['bot-request:'+id]);
        let actualOrderId=existing.rows[0]?.id;
        if(!actualOrderId){
          const created=await pool.query("INSERT INTO orders(id,user_id,status,total,currency,idempotency_key,items,paid_at) VALUES($1,$2,'paid',0,'MANUAL',$3,$4::jsonb,NOW()) RETURNING id",
            [orderId,String(request.user_id),'bot-request:'+id,JSON.stringify(items)]);
          actualOrderId=created.rows[0].id;
        }
        await pool.query("INSERT INTO order_fulfillments(order_id,status,idempotency_key) VALUES($1,'pending',$2) ON CONFLICT(order_id) DO NOTHING",[actualOrderId,'bot-request:'+id]);
        const delivered=await shop.fulfillOrder(pool,actualOrderId,onStarsCredit);
        if(!delivered.completed)return edit(admin,chat,msg.message_id,'Не удалось завершить выдачу. Заявка осталась открытой.');
        await pool.query("UPDATE bot_purchase_requests SET status='completed',updated_at=NOW() WHERE id=$1",[id]);
        if(request.product_type==='veygram_username'){
          const usernameId=Number(String(request.product_code).replace('username:',''));
          await pool.query('UPDATE bot_usernames SET owner_user_id=$1,active=FALSE,purchased_at=NOW(),reserved_request_id=NULL WHERE id=$2',[String(request.user_id),usernameId]);
        }
        await customer('sendMessage',{chat_id:String(request.telegram_id),text:'✅ Заявка Veygram #'+id+' выполнена. Товар добавлен в твой аккаунт.'}).catch(()=>{});
        return edit(admin,chat,msg.message_id,'✅ Оплата подтверждена владельцем, товар выдан и записан в активы аккаунта.',[[{text:'Заявки',callback_data:'botrequests'}],[{text:'Меню',callback_data:'home'}]]);
      }
      if(d.startsWith('botcancel:')) {
        const id=Number(d.slice(9)),c=await pool.connect();
        try {
          await c.query('BEGIN');
          const r=await c.query('SELECT * FROM bot_purchase_requests WHERE id=$1 FOR UPDATE',[id]);
          if(!r.rowCount)throw new Error('Заявка не найдена.');
          const x=r.rows[0];
          if(x.status==='completed'||x.status==='cancelled')throw new Error('Заявка уже закрыта.');
          if(x.product_type==='anonymous_number')await c.query('UPDATE bot_products SET quantity_available=LEAST(quantity_total,quantity_available+$1),updated_at=NOW() WHERE code=$2',[x.quantity,x.product_code]);
          if(x.product_type==='veygram_username')await c.query('UPDATE bot_usernames SET reserved_request_id=NULL WHERE id=$1 AND reserved_request_id=$2',[Number(String(x.product_code).replace('username:','')),id]);
          await c.query("UPDATE bot_purchase_requests SET status='cancelled',updated_at=NOW() WHERE id=$1",[id]);
          await c.query('COMMIT');
          await customer('sendMessage',{chat_id:String(x.telegram_id),text:'Заявка Veygram #'+id+' отменена. Товар возвращён в каталог.'}).catch(()=>{});
          return edit(admin,chat,msg.message_id,'Заявка отменена, товар снова доступен.',[[{text:'Заявки',callback_data:'botrequests'}]]);
        } catch(e) { await c.query('ROLLBACK'); return edit(admin,chat,msg.message_id,esc(e.message)); }
        finally { c.release(); }
      }
      if(d==='botproducts') {
        adminStates.set(String(chat),{type:'botproduct'});
        const r=await pool.query('SELECT code,title,product_type,quantity_available FROM bot_products ORDER BY id DESC LIMIT 30');
        const t=r.rows.map(x=>x.code+' · '+x.title+' · '+(x.quantity_available===null?'∞':x.quantity_available)).join('\n');
        return edit(admin,chat,msg.message_id,'🛍 <b>Каталог Veygram Bot</b>\n'+esc(t||'Пока пусто.')+'\n\nДобавить/обновить:\n<code>type | code | title | description | RUB | XTR | TON | stock</code>\nПример: <code>stars | stars_500 | 500 Stars | Внутренние Stars | 25 | - | - | ∞</code>',[[{text:'Меню',callback_data:'home'}]]);
      }
      if(d==='botnames') {
        adminStates.set(String(chat),{type:'botname'});
        const r=await pool.query('SELECT id,username,language,rarity FROM bot_usernames WHERE owner_user_id IS NULL ORDER BY id DESC LIMIT 30');
        const t=r.rows.map(x=>'#'+x.id+' @'+x.username+' · '+x.language+'/'+x.rarity).join('\n');
        return edit(admin,chat,msg.message_id,'🔖 <b>Имена Veygram</b>\n'+esc(t||'Свободных имён нет.')+'\n\nДобавить:\n<code>username | latin/cyrillic | ordinary/beautiful/rare</code>',[[{text:'Меню',callback_data:'home'}]]);
      }
      if(d==='products') {
        const r=await pool.query('SELECT code,title,price,currency,active FROM catalog_items ORDER BY id DESC LIMIT 20');
        const t=r.rows.map(x=>`${x.active?'🟢':'⚪'} ${x.title} · ${x.price} ${x.currency} [${x.code}]`).join('\n');
        adminStates.set(String(chat),{type:'product'});
        return edit(admin,chat,msg.message_id,`🛍 <b>Каталог</b>\n${esc(t||'Пока пусто.')}\n\nДля добавления отправь:\n<code>code | Название | описание | цена | валюта | тип</code>\nНапример: <code>username1 | Имя Veygram | Ник | 100 | RUB | veygram_username</code>`,[[{text:'Меню',callback_data:'home'}]]);
      }
      if(d==='promos') {
        adminStates.set(String(chat),{type:'promo'});
        const r=await pool.query('SELECT code,active,activation_count,max_activations,expires_at FROM promo_codes ORDER BY id DESC LIMIT 20');
        const t=r.rows.map(x=>(x.active?'🟢':'⚪')+' '+x.code+' · '+x.activation_count+'/'+(x.max_activations??'∞')).join('\n');
        return edit(admin,chat,msg.message_id,'🎟 <b>Промокоды</b>\n'+esc(t||'Промокодов нет.')+'\n\nСоздать: <code>КОД | лимит | срок_дней | JSON наград</code>',[[{text:'Активации',callback_data:'claims'}],[{text:'Меню',callback_data:'home'}]]);
      }
      if(d==='claims') {
        const r=await pool.query("SELECT pr.id,pr.user_id,pr.status,pc.code FROM promo_redemptions pr JOIN promo_codes pc ON pc.id=pr.promo_id ORDER BY pr.id DESC LIMIT 20");
        const rows=r.rows.map(x=>[{text:'#'+x.id+' · '+x.code+' · '+x.user_id+' · '+x.status,callback_data:'claim:'+x.id}]);
        rows.push([{text:'Промокоды',callback_data:'promos'}]);
        return edit(admin,chat,msg.message_id,r.rowCount?'🎟 <b>Активации промокодов</b>':'Активаций пока нет.',rows);
      }
      if(d.startsWith('claim:')) {
        const r=await pool.query("SELECT pr.*,pc.code,pc.rewards FROM promo_redemptions pr JOIN promo_codes pc ON pc.id=pr.promo_id WHERE pr.id=$1",[Number(d.slice(6))]);
        if(!r.rowCount)return edit(admin,chat,msg.message_id,'Активация не найдена.');
        const x=r.rows[0];
        return edit(admin,chat,msg.message_id,'<b>Активация #'+x.id+'</b>\nКод: '+esc(x.code)+'\nПользователь: <code>'+esc(x.user_id)+'</code>\nСтатус: '+esc(x.status)+'\nНаграды: <code>'+esc(JSON.stringify(x.rewards))+'</code>\n\nПроверь и выдай награду вручную, если она предусмотрена.',[[{text:'Одобрить',callback_data:'claimok:'+x.id}],[{text:'Отклонить',callback_data:'claimno:'+x.id}],[{text:'Назад',callback_data:'claims'}]]);
      }
      if(d.startsWith('claimok:')||d.startsWith('claimno:')) {
        const id=Number(d.split(':')[1]),status=d.startsWith('claimok:')?'approved':'rejected';
        const r=await pool.query('UPDATE promo_redemptions SET status=$1 WHERE id=$2 AND status=$3 RETURNING id,user_id',[status,id,'pending']);
        if(r.rowCount)await customer('sendMessage',{chat_id:String(r.rows[0].user_id),text:status==='approved'?'Промокод обработан Veygram Admin.':'Активация промокода отклонена.'}).catch(()=>{});
        return edit(admin,chat,msg.message_id,r.rowCount?'Активация '+id+': '+status+'.':'Активация уже обработана.',[[{text:'Активации',callback_data:'claims'}]]);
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
    if(text==='/start') { adminStates.delete(String(chat)); return send(admin,chat,'<b>VEYGRAM ADMIN</b>\nЗакрытая панель владельца.',[
      [{text:'📊 Статистика',callback_data:'stats'}],[{text:'📦 Заказы',callback_data:'orders'}],[{text:'🧾 Заявки бота',callback_data:'botrequests'}],
      [{text:'💬 Поддержка',callback_data:'tickets'}],[{text:'🛍 Каталог',callback_data:'products'}],
      [{text:'🛍 Каталог бота',callback_data:'botproducts'}],[{text:'🔖 Имена Veygram',callback_data:'botnames'}],
      [{text:'🎟 Промокоды',callback_data:'promos'}],[{text:'👥 Пользователи',callback_data:'users'}]
    ]); }
    const st=adminStates.get(String(chat));
    if(st?.type==='reply') {
      const t=await pool.query('SELECT user_id FROM support_tickets WHERE id=$1',[st.ticket]);
      if(!t.rowCount)return send(admin,chat,'Обращение не найдено.');
      const kind=m.photo?'photo':m.video?'video':m.document?'document':m.voice?'voice':m.audio?'audio':m.animation?'animation':'text';
      const file=m.photo?.slice(-1)[0]?.file_id||m.video?.file_id||m.document?.file_id||m.voice?.file_id||m.audio?.file_id||m.animation?.file_id||null;
      await pool.query("INSERT INTO support_messages(ticket_id,sender_type,message_type,text,file_id) VALUES($1,'admin',$2,$3,$4)",[st.ticket,kind,text,file]);
      await pool.query("UPDATE support_tickets SET status='in_progress',closed_at=NULL,updated_at=NOW() WHERE id=$1",[st.ticket]);
      const tg=String(t.rows[0].user_id);
      await send(customer,tg,'💬 Ответ поддержки Veygram:').catch(()=>{});
      await customer('copyMessage',{chat_id:tg,from_chat_id:chat,message_id:m.message_id}).catch(async()=>{
        if(text)await customer('sendMessage',{chat_id:tg,text:'💬 Ответ поддержки Veygram:\n'+text}).catch(()=>{});
      });
      adminStates.delete(String(chat));return send(admin,chat,'Ответ сохранён и отправлен пользователю.');
    }
    if(st?.type==='botproduct') {
      const p=text.split('|').map(x=>x.trim());
      if(p.length!==8)return send(admin,chat,'Нужно 8 полей через |.');
      const [type,code,title,description,rub,xtr,ton,stock]=p;
      if(!['anonymous_number','veygram_username','stars'].includes(type)||!/^[a-zA-Z0-9_-]{2,80}$/.test(code)||!title)return send(admin,chat,'Проверь тип, код и название.');
      if(type==='stars'&&(!/^stars_\d+$/.test(code)||!Number.isSafeInteger(Number(code.slice(6)))||Number(code.slice(6))<500))return send(admin,chat,'Для Stars используй код stars_ЧИСЛО, минимум stars_500.');
      const prices={};
      for(const [currency,value] of [['RUB',rub],['XTR',xtr],['TON',ton]])if(value&&value!=='-'){const n=Number(value);if(!Number.isFinite(n)||n<=0)return send(admin,chat,'Цена должна быть положительным числом.');prices[currency]=n;}
      const quantity=stock==='∞'||stock==='-'?null:Number(stock);
      if(quantity!==null&&(!Number.isSafeInteger(quantity)||quantity<0))return send(admin,chat,'Остаток должен быть целым числом или ∞.');
      await pool.query("INSERT INTO bot_products(product_type,code,title,description,prices,quantity_total,quantity_available,active) VALUES($1,$2,$3,$4,$5::jsonb,$6,$6,TRUE) ON CONFLICT(code) DO UPDATE SET product_type=EXCLUDED.product_type,title=EXCLUDED.title,description=EXCLUDED.description,prices=EXCLUDED.prices,quantity_total=EXCLUDED.quantity_total,quantity_available=EXCLUDED.quantity_available,active=TRUE,updated_at=NOW()",
        [type,code,title,description,JSON.stringify(prices),quantity]);
      adminStates.delete(String(chat));return send(admin,chat,'Товар сохранён в каталоге бота.');
    }
    if(st?.type==='botname') {
      const p=text.split('|').map(x=>x.trim());
      if(p.length!==3)return send(admin,chat,'Формат: username | latin/cyrillic | ordinary/beautiful/rare');
      const username=p[0].replace(/^@/,'');
      const isCyr=/[а-яё]/i.test(username);
      if((! /^[a-z0-9_]{5,32}$/i.test(username)&&! /^[а-яё0-9_]{3,32}$/i.test(username))||
        p[1] !== (isCyr?'cyrillic':'latin')||!['ordinary','beautiful','rare'].includes(p[2]))
        return send(admin,chat,'Проверь имя, язык и редкость.');
      const reserved=await pool.query('SELECT owner_user_id,reserved_request_id FROM bot_usernames WHERE normalized_username=$1',[username.toLowerCase()]);
      if(reserved.rowCount&&(reserved.rows[0].owner_user_id||reserved.rows[0].reserved_request_id))return send(admin,chat,'Это имя уже куплено или зарезервировано заявкой.');
      const taken=await pool.query('SELECT user_id FROM usernames WHERE normalized_username=$1 AND user_id IS NOT NULL',[username.toLowerCase()]);
      if(taken.rowCount)return send(admin,chat,'Это имя уже занято в основном Veygram.');
      await pool.query("INSERT INTO bot_usernames(username,normalized_username,language,rarity) VALUES($1,$2,$3,$4) ON CONFLICT(normalized_username) DO UPDATE SET active=TRUE,owner_user_id=NULL,reserved_request_id=NULL,rarity=EXCLUDED.rarity",
        [username,username.toLowerCase(),p[1],p[2]]);
      adminStates.delete(String(chat));return send(admin,chat,'Имя добавлено в маркетплейс.');
    }
    if(st?.type==='product') {
      const p=text.split('|').map(x=>x.trim());
      if(p.length!==6) return send(admin,chat,'Нужно 6 полей через |.');
      const [code,title,description,price,currency,itemType]=p;
      await pool.query(`INSERT INTO catalog_items(item_type,code,title,description,price,currency,metadata,active) VALUES($1,$2,$3,$4,$5,$6,'{}',TRUE) ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,price=EXCLUDED.price,currency=EXCLUDED.currency,item_type=EXCLUDED.item_type,active=TRUE`,[itemType,code,title,description,price,currency]);
      adminStates.delete(String(chat)); return send(admin,chat,'Товар сохранён в каталоге.');
    }
    if(st?.type==='promo') {
      const p=text.split('|').map(x=>x.trim()),code=(p[0]||'').toUpperCase();
      const max=p[1]?Number(p[1]):null,days=p[2]?Number(p[2]):null;
      let rewards=[];
      try { rewards=p[3]?JSON.parse(p.slice(3).join('|')):[]; } catch { return send(admin,chat,'JSON наград содержит ошибку.'); }
      if(!/^[A-Z0-9_-]{3,40}$/.test(code)||(max!==null&&(!Number.isSafeInteger(max)||max<1))||
        (days!==null&&(!Number.isSafeInteger(days)||days<1))||!Array.isArray(rewards))
        return send(admin,chat,'Формат: КОД | лимит | срок_дней | JSON-массив наград.');
      await pool.query("INSERT INTO promo_codes(code,rewards,max_activations,expires_at,active) VALUES($1,$2::jsonb,$3,CASE WHEN $4::int IS NULL THEN NULL ELSE NOW()+($4::text||' days')::interval END,TRUE) ON CONFLICT(code) DO UPDATE SET rewards=EXCLUDED.rewards,max_activations=EXCLUDED.max_activations,expires_at=EXCLUDED.expires_at,active=TRUE",
        [code,JSON.stringify(rewards),max,days]);
      adminStates.delete(String(chat));return send(admin,chat,'Промокод создан. Активации будут доступны в разделе «Активации» для проверки и ручной выдачи награды.');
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
      const result=await shop.fulfillOrder(pool,orderId,onStarsCredit);
      adminStates.delete(String(chat));
      return send(admin,chat,result.completed?'✅ Ручная выдача выполнена.\nЗаказ: '+orderId:'Выдача не завершена.');
    }
    return send(admin,chat,'Нажми /start для открытия панели.');
  }
  return {onCustomer,onAdmin};
}
module.exports={createBotHandlers,makeBotApi,withoutPremiumEmoji,veygramPremiumKeyboard,veygramPremiumText};
