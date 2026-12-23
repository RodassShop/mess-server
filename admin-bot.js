// Veygram Admin: всё управление кнопками, ввод по одному вопросу за раз.
'use strict';
const crypto = require('crypto');
const shop = require('./shop');
const settings = require('./settings');
const { kindOf } = require('./relay');

const PAGE = 8;
const STATUS = { contact_pending: 'Ждёт оплаты', processing: 'В работе', completed: 'Выполнена', cancelled: 'Отменена',
  open: 'Открыто', in_progress: 'В обработке', closed: 'Закрыто', pending: 'Ждёт', paid: 'Оплачен', expired: 'Истёк',
  approved: 'Одобрен', rejected: 'Отклонён' };
const RARITY = { ordinary: 'обычный', beautiful: 'красивый', rare: 'редкий' };
const ROLE = { owner: 'Владелец', manager: 'Менеджер', support: 'Поддержка' };
const st = s => STATUS[s] || s;
const esc = s => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
const btn = (text, data) => ({ text, callback_data: data });
const cut = s => String(s).slice(0, 55);

function createAdminHandler(pool, { admin, customer, sendFile, adminId, adminPhone, onStarsCredit, grantPremium }) {
  const dialogs = new Map();
  const q = async (sql, params) => (await pool.query(sql, params)).rows;
  const one = async (sql, params) => (await q(sql, params))[0];
  const count = async (sql, params) => Number((await one('SELECT count(*)::int n FROM ' + sql, params)).n);
  const audit = (who, action, type, id, details = {}) => pool.query(
    'INSERT INTO bot_admin_audit(admin_telegram_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5::jsonb)',
    [who, action, type, String(id), JSON.stringify(details)]);

  async function roleOf(tgId) {
    if (adminId && tgId === String(adminId)) {
      if (adminPhone && !(await one('SELECT 1 x FROM users WHERE id=$1 AND phone=$2', [tgId, String(adminPhone)]))) return 'unverified';
      return 'owner';
    }
    return (await one('SELECT role FROM bot_admins WHERE telegram_id=$1', [tgId]))?.role || null;
  }

  // Всем, кому положено знать о событии
  async function notify(text, keyboard, roles) {
    const extra = await q('SELECT telegram_id, role FROM bot_admins');
    const ids = [String(adminId), ...extra.filter(a => roles.includes(a.role)).map(a => a.telegram_id)];
    for (const id of ids)
      await admin('sendMessage', { chat_id: id, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: keyboard } }).catch(() => {});
    return ids;
  }

  const homeText = role => '<b>VEYGRAM ADMIN</b>\nВаша роль: ' + ROLE[role] + '\n\n' + (role === 'support'
    ? 'Поддержка: ответы пользователям.'
    : 'Заявки: подтвердить или отменить покупку\nПользователи: найти, выдать товар или Premium\nТовары: номера, юзернеймы, Stars, промокоды\nНастройки: цены, лимиты, бонусы');

  async function homeKeyboard(role) {
    const tickets = await count("support_tickets WHERE status='open'");
    const support = btn('Поддержка' + (tickets ? ' (' + tickets + ')' : ''), 'tickets');
    if (role === 'support') return [[support]];
    const open = await count("bot_purchase_requests WHERE status IN ('contact_pending','processing')");
    const rows = [
      [btn('Заявки' + (open ? ' (' + open + ')' : ''), 'botrequests'), support],
      [btn('Пользователи', 'users'), btn('Статистика', 'stats')],
      [btn('Анонимные номера', 'numbers:0'), btn('Юзернеймы', 'botnames')],
      [btn('Veygram Stars', 'stars'), btn('Промокоды', 'promos')],
      [btn('Магазин приложения', 'appshop'), btn('Настройки', 'settings')]
    ];
    if (role === 'owner') rows.push([btn('Администраторы', 'admins')]);
    return rows;
  }

  async function handle(up, role, chat, tgId, send, show) {
    const cq = up.callback_query;
    const back = (to = 'home', label = 'Главное меню') => [btn(label, to)];
    const ask = (dialog, text, cancel = 'home') => { dialogs.set(tgId, dialog); return show(text, [back(cancel, 'Отмена')]); };
    const home = async () => show(homeText(role), await homeKeyboard(role));
    const manager = role !== 'support';

    // ---------- экраны ----------
    const requests = async (filter = 'open') => {
      const where = filter === 'open' ? "status IN ('contact_pending','processing')" : filter === 'completed' ? "status='completed'" : "status='cancelled'";
      const rows = await q('SELECT id,product_title,total,payment_method FROM bot_purchase_requests WHERE ' + where + ' ORDER BY id DESC LIMIT 15');
      const label = { open: 'Открытые', completed: 'Выполненные', cancelled: 'Отменённые' }[filter];
      return show('<b>Заявки: ' + label.toLowerCase() + '</b>' + (rows.length ? '' : '\nЗдесь пока пусто.'), [
        ...rows.map(x => [btn(cut('#' + x.id + ' · ' + x.product_title + ' · ' + Number(x.total) + ' ' + x.payment_method), 'botreq:' + x.id)]),
        [btn('Открытые', 'botrequests'), btn('Выполненные', 'reqs:completed'), btn('Отменённые', 'reqs:cancelled')], back()]);
    };
    const request = async id => {
      const x = await one('SELECT r.*, u.name FROM bot_purchase_requests r LEFT JOIN users u ON u.id=r.user_id WHERE r.id=$1', [id]);
      if (!x) return show('Заявка не найдена.', [back('botrequests', 'К заявкам')]);
      const open = ['contact_pending', 'processing'].includes(x.status);
      return show('<b>Заявка #' + x.id + '</b>\nСтатус: ' + st(x.status) + '\nТовар: ' + esc(x.product_title) + '\nСумма: ' + Number(x.total) + ' ' + x.payment_method +
        '\nПокупатель: ' + esc(x.name || x.user_id) + '\nДата: ' + new Date(x.created_at).toLocaleString('ru-RU') +
        (open ? '\n\nПроверьте, что деньги пришли, и только потом подтверждайте.' : ''), [
        ...(open ? [[btn('Оплата получена, выдать', 'botdone:' + x.id)], [btn('Отменить заявку', 'botcancel:' + x.id)]] : []),
        [btn('Карточка покупателя', 'user:' + x.user_id)], [{ text: 'Написать покупателю', url: 'tg://user?id=' + x.telegram_id }],
        back('botrequests', 'К заявкам')]);
    };
    const userCard = async id => {
      const u = await one('SELECT * FROM users WHERE id=$1', [id]);
      if (!u) return show('Пользователь не найден.', [back('users', 'К пользователям')]);
      const assets = await q('SELECT asset_code FROM shop_user_assets WHERE user_id=$1 ORDER BY id DESC LIMIT 10', [id]);
      const buys = await q('SELECT product_title,status FROM bot_purchase_requests WHERE user_id=$1 ORDER BY id DESC LIMIT 5', [id]);
      const until = Number(u.premium_until);
      return show('<b>' + esc(u.name || 'Пользователь') + '</b>\nTelegram ID: <code>' + esc(u.id) + '</code>\nUsername: ' + esc(u.username ? '@' + u.username : 'нет') +
        '\nНомер входа: ' + esc(u.phone ? '+' + u.phone : 'нет') + '\nStars: ' + u.stars + '\nPremium: ' + (until > Date.now() ? 'до ' + new Date(until).toLocaleDateString('ru-RU') : 'нет') +
        '\n\nКуплено: ' + esc(assets.map(a => a.asset_code).join(', ') || 'ничего') +
        '\nПоследние заявки: ' + esc(buys.map(b => b.product_title + ' (' + st(b.status).toLowerCase() + ')').join(', ') || 'нет'), [
        [btn('Выдать Stars', 'give:stars:' + id), btn('Дать Premium', 'give:premium:' + id)],
        [btn('Выдать номер', 'give:phone_number:' + id), btn('Выдать юзернейм', 'give:veygram_username:' + id)],
        [btn('Выдать украшение', 'give:profile_decoration:' + id)], back('users', 'Другой пользователь'), back()]);
    };
    const numbers = async page => {
      const all = await q("SELECT id,title,active,quantity_available a,code FROM bot_products WHERE product_type='anonymous_number' ORDER BY id");
      const reserved = new Set((await q("SELECT product_code FROM bot_purchase_requests WHERE status IN ('contact_pending','processing')")).map(x => x.product_code));
      const state = x => !x.active ? 'скрыт' : reserved.has(x.code) ? 'в заявке' : x.a > 0 ? 'свободен' : 'продан';
      const totals = ['свободен', 'в заявке', 'продан', 'скрыт'].map(s => s + ': ' + all.filter(x => state(x) === s).length).join(', ');
      const nav = [];
      if (page > 0) nav.push(btn('Назад', 'numbers:' + (page - 1)));
      if ((page + 1) * PAGE < all.length) nav.push(btn('Дальше', 'numbers:' + (page + 1)));
      return show('<b>Анонимные номера</b>\n' + totals, [
        ...all.slice(page * PAGE, (page + 1) * PAGE).map(x => [btn(x.title + ' · ' + state(x), 'item:' + x.id)]),
        ...(nav.length ? [nav] : []), [btn('Добавить номер', 'addnumber')], back()]);
    };
    const stars = async () => {
      const all = await q("SELECT id,title,active,prices FROM bot_products WHERE product_type='stars' ORDER BY id");
      return show('<b>Пакеты Stars</b>\nНажмите на пакет, чтобы изменить цену или скрыть его.', [
        ...all.map(x => [btn(x.title + ' · ' + (x.prices.RUB ?? '-') + ' ₽' + (x.active ? '' : ' · скрыт'), 'item:' + x.id)]),
        [btn('Добавить пакет', 'addstars')], back()]);
    };
    const item = async id => {
      const x = await one('SELECT * FROM bot_products WHERE id=$1', [id]);
      if (!x) return home();
      const number = x.product_type === 'anonymous_number';
      return show('<b>' + esc(x.title) + '</b>\nПоказывается в магазине: ' + (x.active ? 'да' : 'нет') +
        (number ? '\nНаличие: ' + (x.quantity_available > 0 ? 'свободен' : 'занят') : '') +
        '\n\nЦены:\n' + x.prices.RUB + ' ₽' + (x.prices.XTR ? '\n' + x.prices.XTR + ' Telegram Stars' : '') + (x.prices.TON ? '\n' + x.prices.TON + ' TON' : ''), [
        [btn('Цена в рублях', 'price:RUB:' + id)],
        ...(number ? [[btn('Цена в Stars', 'price:XTR:' + id), btn('Цена в TON', 'price:TON:' + id)]] : []),
        [btn(x.active ? 'Скрыть из магазина' : 'Вернуть в магазин', 'toggle:' + id)],
        back(number ? 'numbers:0' : 'stars', 'Назад к списку'), back()]);
    };
    const names = async () => {
      const all = await q('SELECT id,username,rarity,language,active FROM bot_usernames WHERE owner_user_id IS NULL ORDER BY id DESC LIMIT 20');
      return show('<b>Юзернеймы в продаже</b>' + (all.length ? '' : '\nПока пусто. Добавьте первое имя.') + '\nЦены по категориям меняются в настройках.', [
        ...all.map(x => [btn('@' + x.username + ' · ' + RARITY[x.rarity] + ' · ' + settings.namePrice(x) + ' ₽' + (x.active ? '' : ' · скрыт'), 'name:' + x.id)]),
        [btn('Добавить юзернейм', 'addname')], back()]);
    };
    const name = async id => {
      const x = await one('SELECT * FROM bot_usernames WHERE id=$1', [id]);
      if (!x) return names();
      return show('<b>@' + esc(x.username) + '</b>\nКатегория: ' + RARITY[x.rarity] + '\nЦена: ' + settings.namePrice(x) + ' ₽\nПоказывается: ' + (x.active ? 'да' : 'нет') +
        (x.owner_user_id ? '\nВладелец: <code>' + esc(x.owner_user_id) + '</code>' : ''), [
        Object.keys(RARITY).map(r => btn(RARITY[r], 'rarity:' + r + ':' + id)),
        [btn(x.active ? 'Скрыть' : 'Показать', 'togglename:' + id)], back('botnames', 'К списку'), back()]);
    };
    const promos = async () => {
      const all = await q('SELECT id,code,active,activation_count n,max_activations m FROM promo_codes ORDER BY id DESC LIMIT 15');
      return show('<b>Промокоды</b>' + (all.length ? '' : '\nПока нет ни одного.'), [
        ...all.map(x => [btn(cut(x.code + ' · ' + x.n + '/' + (x.m ?? 'без лимита') + (x.active ? '' : ' · выключен')), 'promo:' + x.id)]),
        [btn('Создать промокод', 'addpromo'), btn('Активации', 'claims')], back()]);
    };
    const promo = async id => {
      const x = await one('SELECT * FROM promo_codes WHERE id=$1', [id]);
      if (!x) return promos();
      return show('<b>' + esc(x.code) + '</b>\nРаботает: ' + (x.active ? 'да' : 'нет') + '\nАктиваций: ' + x.activation_count + ' из ' + (x.max_activations ?? 'без лимита') +
        '\nДействует до: ' + (x.expires_at ? new Date(x.expires_at).toLocaleDateString('ru-RU') : 'бессрочно') +
        '\nНаграда: ' + esc((x.rewards || []).map(r => typeof r === 'string' ? r : JSON.stringify(r)).join(', ')),
        [[btn(x.active ? 'Выключить' : 'Включить', 'togglepromo:' + id)], back('promos', 'К промокодам'), back()]);
    };
    const tickets = async (closed = false) => {
      const all = await q('SELECT id,status,subject FROM support_tickets WHERE ' + (closed ? "status='closed'" : "status<>'closed'") + ' ORDER BY updated_at DESC LIMIT 15');
      return show('<b>' + (closed ? 'Закрытые обращения' : 'Обращения') + '</b>' + (all.length ? '' : '\nЗдесь пусто.'), [
        ...all.map(x => [btn(cut('#' + x.id + ' · ' + st(x.status) + ' · ' + (x.subject || '')), 'ticket:' + x.id)]),
        [closed ? btn('Открытые', 'tickets') : btn('Закрытые', 'closedtickets')], back()]);
    };
    const ticket = async id => {
      const t = await one('SELECT * FROM support_tickets WHERE id=$1', [id]);
      if (!t) return tickets();
      const h = (await q('SELECT sender_type,message_type,text FROM support_messages WHERE ticket_id=$1 ORDER BY id DESC LIMIT 8', [id])).reverse();
      return show('<b>Обращение #' + t.id + '</b>\nСтатус: ' + st(t.status) + '\n\n' +
        h.map(x => (x.sender_type === 'admin' ? 'Поддержка: ' : 'Пользователь: ') + esc(String(x.text || '[вложение]').slice(0, 300))).join('\n'), [
        [btn('Ответить', 'reply:' + t.id)], [btn(t.status === 'closed' ? 'Открыть снова' : 'Закрыть', 'toggleticket:' + t.id)],
        back('tickets', 'К обращениям'), back()]);
    };
    const settingsMenu = () => show('<b>Настройки</b>\nНажмите на строку, чтобы изменить значение.',
      [...Object.entries(settings.DEFS).map(([k, d]) => [btn(cut(d.title + ': ' + settings.get(k)), 'set:' + k)]), back()]);
    const admins = async () => {
      const all = await q('SELECT telegram_id,role FROM bot_admins ORDER BY created_at');
      return show('<b>Администраторы</b>\nМенеджер видит всё, кроме этого раздела. Поддержка только отвечает на обращения.\n\nНажмите на администратора, чтобы удалить.', [
        ...all.map(a => [btn('Удалить: ' + a.telegram_id + ' · ' + ROLE[a.role], 'deladmin:' + a.telegram_id)]),
        [btn('Добавить менеджера', 'addadmin:manager')], [btn('Добавить поддержку', 'addadmin:support')], back()]);
    };

    // ---------- нажатия ----------
    if (cq) {
      await admin('answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});
      const data = String(cq.data || '');
      const [cmd, a, b] = data.split(':');
      dialogs.delete(tgId);
      const allowedForSupport = ['home', 'tickets', 'closedtickets', 'ticket', 'reply', 'toggleticket'];
      if (!manager && !allowedForSupport.includes(cmd)) return show('Этот раздел вам недоступен.', [back()]);
      if (role !== 'owner' && ['admins', 'addadmin', 'deladmin'].includes(cmd)) return show('Это может только владелец.', [back()]);

      switch (cmd) {
        case 'home': return home();
        case 'botrequests': return requests();
        case 'reqs': return requests(a);
        case 'botreq': return request(Number(a));
        case 'botdone': {
          const id = Number(a);
          let x;
          try {
            x = await shop.inTransaction(pool, onStarsCredit, async (c, credit) => {
              // Строка заблокирована до конца выдачи: отмена не может вклиниться
              const r = (await c.query('SELECT * FROM bot_purchase_requests WHERE id=$1 FOR UPDATE', [id])).rows[0];
              if (!r || !['contact_pending', 'processing'].includes(r.status)) return null;
              let type = r.product_type;
              const metadata = {};
              if (type === 'anonymous_number') { type = 'phone_number'; metadata.number = r.product_title; }
              else if (type === 'veygram_username') metadata.username = r.product_title;
              else if (type === 'stars') metadata.stars = Number(String(r.product_code).split('_')[1]);
              const items = [{ code: r.product_code, title: r.product_title, item_type: type, metadata, quantity: r.quantity }];
              const key = 'bot-request:' + id;
              await c.query("INSERT INTO orders(id,user_id,status,total,currency,idempotency_key,items,paid_at) VALUES($1,$2,'paid',0,'MANUAL',$3,$4::jsonb,NOW()) ON CONFLICT(idempotency_key) DO NOTHING",
                [crypto.randomUUID(), String(r.user_id), key, JSON.stringify(items)]);
              const orderId = (await c.query('SELECT id FROM orders WHERE idempotency_key=$1', [key])).rows[0].id;
              await c.query("INSERT INTO order_fulfillments(order_id,status,idempotency_key) VALUES($1,'pending',$2) ON CONFLICT(order_id) DO NOTHING", [orderId, key]);
              await shop.fulfillWithClient(c, orderId, credit);
              await c.query("UPDATE bot_purchase_requests SET status='completed',updated_at=NOW() WHERE id=$1", [id]);
              return r;
            });
          } catch (e) {
            return show('Не удалось выдать: ' + esc(e.message) + '\nЗаявка осталась открытой.', [back('botrequests', 'К заявкам')]);
          }
          if (!x) return show('Эта заявка уже закрыта.', [back('botrequests', 'К заявкам')]);
          await audit(tgId, 'request_completed', 'request', id);
          await customer('sendMessage', { chat_id: String(x.telegram_id), text: 'Заявка Veygram #' + id + ' выполнена. Товар добавлен в ваш аккаунт.' }).catch(() => {});
          return show('Готово: товар выдан, покупатель получил сообщение.', [back('botrequests', 'К заявкам'), back()]);
        }
        case 'botcancel':
          return show('<b>Отмена заявки #' + Number(a) + '</b>\nВыберите причину. Покупатель её увидит.', [
            [btn('Нет оплаты', 'cancelok:' + a + ':0')], [btn('Покупатель передумал', 'cancelok:' + a + ':1')], [btn('Другая причина', 'cancelok:' + a + ':2')], back('botreq:' + a, 'Не отменять')]);
        case 'cancelok': {
          const id = Number(a), reason = ['нет оплаты', 'вы отказались от покупки', 'другая причина'][Number(b)] || 'другая причина';
          const x = await shop.inTransaction(pool, () => {}, async c => {
            const r = (await c.query('SELECT * FROM bot_purchase_requests WHERE id=$1 FOR UPDATE', [id])).rows[0];
            if (!r || r.status === 'completed' || r.status === 'cancelled') return null;
            if (r.product_type === 'anonymous_number') await c.query('UPDATE bot_products SET quantity_available=LEAST(quantity_total,quantity_available+$1),updated_at=NOW() WHERE code=$2', [r.quantity, r.product_code]);
            if (r.product_type === 'veygram_username') await c.query('UPDATE bot_usernames SET reserved_request_id=NULL WHERE reserved_request_id=$1', [id]);
            await c.query("UPDATE bot_purchase_requests SET status='cancelled',updated_at=NOW() WHERE id=$1", [id]);
            return r;
          });
          if (!x) return show('Эта заявка уже закрыта.', [back('botrequests', 'К заявкам')]);
          await audit(tgId, 'request_cancelled', 'request', id, { reason });
          await customer('sendMessage', { chat_id: String(x.telegram_id), text: 'Заявка Veygram #' + id + ' отменена: ' + reason + '.' }).catch(() => {});
          return show('Заявка отменена, товар снова в продаже.', [back('botrequests', 'К заявкам'), back()]);
        }
        case 'stats': {
          const [users, fresh, all, done, cancelled, open, free, sold, free_names] = await Promise.all([
            count('users'), count("users WHERE created_at > NOW() - INTERVAL '1 day'"), count('bot_purchase_requests'),
            count("bot_purchase_requests WHERE status='completed'"), count("bot_purchase_requests WHERE status='cancelled'"),
            count("support_tickets WHERE status<>'closed'"), count("bot_products WHERE product_type='anonymous_number' AND active AND quantity_available>0"),
            count("shop_user_assets WHERE asset_type='phone_number'"), count('bot_usernames WHERE active AND owner_user_id IS NULL AND reserved_request_id IS NULL')]);
          return show('<b>Статистика</b>\nПользователей: ' + users + '\nНовых за сутки: ' + fresh + '\n\nЗаявок всего: ' + all + '\nВыполнено: ' + done + '\nОтменено: ' + cancelled +
            '\n\nОткрытых обращений: ' + open + '\nСвободных номеров: ' + free + '\nПродано номеров: ' + sold + '\nСвободных юзернеймов: ' + free_names, [back()]);
        }
        case 'users': return ask({ type: 'search' }, '<b>Поиск пользователя</b>\nОтправьте имя, username, номер или Telegram ID.');
        case 'user': return userCard(a);
        case 'give': {
          const prompt = { stars: 'Сколько Stars выдать? Отправьте число.', premium: 'На сколько дней дать Premium? Отправьте число (0 отключит Premium).',
            phone_number: 'Отправьте номер, например +88848271639.', veygram_username: 'Отправьте юзернейм, например @monk.', profile_decoration: 'Отправьте название украшения латиницей, например neon.' }[a];
          return ask({ type: 'give', what: a, userId: b }, prompt, 'user:' + b);
        }
        case 'numbers': return numbers(Number(a) || 0);
        case 'stars': return stars();
        case 'item': return item(Number(a));
        case 'price': return ask({ type: 'price', currency: a, id: Number(b) }, 'Отправьте новую цену числом.', 'item:' + b);
        case 'toggle':
          await pool.query('UPDATE bot_products SET active=NOT active,updated_at=NOW() WHERE id=$1', [Number(a)]);
          await audit(tgId, 'product_toggled', 'product', a);
          return item(Number(a));
        case 'addnumber': return ask({ type: 'addnumber' }, 'Отправьте новый номер: +888 и ещё 8 цифр.', 'numbers:0');
        case 'addstars': return ask({ type: 'addstars' }, 'Сколько Stars в пакете? Число от 500.', 'stars');
        case 'botnames': return names();
        case 'name': return name(Number(a));
        case 'addname': return ask({ type: 'addname' }, 'Отправьте юзернейм. Латиница от 5 символов, кириллица от 3.', 'botnames');
        case 'newname': {
          const d = { username: b };
          const language = /[а-яё]/i.test(d.username) ? 'cyrillic' : 'latin';
          await pool.query('INSERT INTO bot_usernames(username,normalized_username,language,rarity) VALUES($1,$2,$3,$4) ON CONFLICT(normalized_username) DO NOTHING',
            [d.username, d.username.toLowerCase(), language, a]);
          await audit(tgId, 'username_added', 'username', d.username);
          return names();
        }
        case 'rarity':
          await pool.query('UPDATE bot_usernames SET rarity=$1 WHERE id=$2 AND owner_user_id IS NULL AND reserved_request_id IS NULL', [a, Number(b)]);
          return name(Number(b));
        case 'togglename':
          await pool.query('UPDATE bot_usernames SET active=NOT active WHERE id=$1 AND owner_user_id IS NULL', [Number(a)]);
          return name(Number(a));
        case 'promos': return promos();
        case 'promo': return promo(Number(a));
        case 'togglepromo':
          await pool.query('UPDATE promo_codes SET active=NOT active WHERE id=$1', [Number(a)]);
          return promo(Number(a));
        case 'addpromo': return ask({ type: 'promocode' }, '<b>Новый промокод, шаг 1 из 4</b>\nОтправьте сам код: латиница или цифры, от 3 символов.', 'promos');
        case 'claims': {
          const all = await q("SELECT pr.id,pr.user_id,pr.status,pc.code FROM promo_redemptions pr JOIN promo_codes pc ON pc.id=pr.promo_id ORDER BY (pr.status='pending') DESC, pr.id DESC LIMIT 15");
          return show('<b>Активации промокодов</b>' + (all.length ? '' : '\nПока никто не активировал.'), [
            ...all.map(x => [btn(cut(x.code + ' · ' + x.user_id + ' · ' + st(x.status)), 'claim:' + x.id)]), back('promos', 'К промокодам')]);
        }
        case 'claim': {
          const x = await one('SELECT pr.*,pc.code,pc.rewards FROM promo_redemptions pr JOIN promo_codes pc ON pc.id=pr.promo_id WHERE pr.id=$1', [Number(a)]);
          if (!x) return promos();
          return show('<b>Активация ' + esc(x.code) + '</b>\nСтатус: ' + st(x.status) + '\nНаграда: ' + esc((x.rewards || []).map(r => typeof r === 'string' ? r : JSON.stringify(r)).join(', ')) +
            '\n\nНаграда не выдаётся сама: выдайте её в карточке пользователя, затем нажмите «Одобрить».', [
            [btn('Карточка пользователя', 'user:' + x.user_id)],
            ...(x.status === 'pending' ? [[btn('Одобрить', 'claimok:' + a), btn('Отклонить', 'claimno:' + a)]] : []), back('claims', 'К активациям')]);
        }
        case 'claimok':
        case 'claimno': {
          const status = cmd === 'claimok' ? 'approved' : 'rejected';
          const x = await one("UPDATE promo_redemptions SET status=$1 WHERE id=$2 AND status='pending' RETURNING user_id", [status, Number(a)]);
          if (x) await customer('sendMessage', { chat_id: String(x.user_id), text: status === 'approved' ? 'Ваш промокод обработан.' : 'Активация промокода отклонена.' }).catch(() => {});
          return show(x ? 'Готово.' : 'Уже обработано.', [back('claims', 'К активациям')]);
        }
        case 'tickets': return tickets();
        case 'closedtickets': return tickets(true);
        case 'ticket': return ticket(Number(a));
        case 'reply': return ask({ type: 'reply', ticket: Number(a) }, 'Напишите ответ: текст, фото, файл или голосовое.', 'ticket:' + a);
        case 'toggleticket':
          await pool.query("UPDATE support_tickets SET status=CASE WHEN status='closed' THEN 'open' ELSE 'closed' END,closed_at=CASE WHEN status='closed' THEN NULL ELSE NOW() END,updated_at=NOW() WHERE id=$1", [Number(a)]);
          return ticket(Number(a));
        case 'settings': return settingsMenu();
        case 'set': return settings.DEFS[a] ? ask({ type: 'set', key: a }, '<b>' + settings.DEFS[a].title + '</b>\nСейчас: ' + esc(settings.get(a)) + '\n\nОтправьте новое значение.', 'settings') : settingsMenu();
        case 'admins': return admins();
        case 'addadmin': return ask({ type: 'addadmin', role: a }, 'Отправьте Telegram ID нового администратора (цифры). Он виден в разделе «Пользователи».\nПотом этот человек должен нажать Start в админ-боте.', 'admins');
        case 'deladmin':
          await pool.query('DELETE FROM bot_admins WHERE telegram_id=$1', [a]);
          await audit(tgId, 'admin_removed', 'admin', a);
          return admins();
        case 'appshop': {
          const orders = await q("SELECT id,total,currency,status FROM orders WHERE currency<>'MANUAL' ORDER BY created_at DESC LIMIT 10");
          const items = await q('SELECT id,title,price,currency,active FROM catalog_items ORDER BY id DESC LIMIT 10');
          return show('<b>Магазин приложения</b>\nТовары и заказы, созданные из самого приложения.' + (orders.length || items.length ? '' : '\nПока пусто.'), [
            ...orders.map(o => [btn(cut('Заказ: ' + Number(o.total) + ' ' + o.currency + ' · ' + st(o.status)), 'order:' + o.id)]),
            ...items.map(i => [btn(cut('Товар: ' + i.title + ' · ' + Number(i.price) + ' ' + i.currency + (i.active ? '' : ' · скрыт')), 'togglecat:' + i.id)]),
            [btn('Добавить товар', 'addcat')], back()]);
        }
        case 'togglecat':
          await pool.query('UPDATE catalog_items SET active=NOT active WHERE id=$1', [Number(a)]);
          return show('Видимость товара изменена.', [back('appshop', 'Назад')]);
        case 'addcat': return ask({ type: 'catcode' }, '<b>Новый товар, шаг 1 из 4</b>\nОтправьте короткий код латиницей, например neon_frame.', 'appshop');
        case 'order': {
          const o = await one('SELECT * FROM orders WHERE id=$1', [a]);
          if (!o) return show('Заказ не найден.', [back('appshop', 'Назад')]);
          return show('<b>Заказ</b>\nПокупатель: <code>' + esc(o.user_id) + '</code>\nСумма: ' + Number(o.total) + ' ' + esc(o.currency) + '\nСтатус: ' + st(o.status), [
            ...(['pending', 'paid'].includes(o.status) ? [[btn('Оплата получена, выдать', 'fulfill:' + a)]] : []), back('appshop', 'Назад')]);
        }
        case 'fulfill': {
          try {
            await shop.inTransaction(pool, onStarsCredit, async (c, credit) => {
              await c.query("UPDATE orders SET status='paid',paid_at=COALESCE(paid_at,NOW()) WHERE id=$1 AND status='pending'", [a]);
              await c.query("INSERT INTO order_fulfillments(order_id,status,idempotency_key) VALUES($1,'pending',$2) ON CONFLICT(order_id) DO NOTHING", [a, 'order:' + a]);
              await shop.fulfillWithClient(c, a, credit);
            });
          } catch (e) { return show('Не удалось выдать: ' + esc(e.message), [back('appshop', 'Назад')]); }
          await audit(tgId, 'order_fulfilled', 'order', a);
          return show('Товар выдан.', [back('appshop', 'Назад')]);
        }
        default: return home();
      }
    }

    // ---------- ответы текстом ----------
    const m = up.message;
    const text = String(m.text || '').trim();
    if (/^\/(start|menu)/.test(text)) { dialogs.delete(tgId); return send(homeText(role), await homeKeyboard(role)); }
    const d = dialogs.get(tgId);
    if (!d) return send('Откройте нужный раздел кнопками.', await homeKeyboard(role));
    if (!manager && d.type !== 'reply') return home();
    const done = async (msg, to, label = 'Назад') => { dialogs.delete(tgId); return send(msg, [back(to, label), back()]); };

    if (d.type === 'reply') {
      const t = await one('SELECT user_id FROM support_tickets WHERE id=$1', [d.ticket]);
      if (!t) return done('Обращение не найдено.', 'tickets');
      const kind = kindOf(m) || 'text';
      const file = kind === 'text' ? null : (kind === 'photo' ? m.photo.slice(-1)[0] : m[kind]).file_id;
      const body = text || m.caption || '';
      if (kind === 'text' && !body) return send('Отправьте текст или файл.');
      try {
        await customer('sendMessage', { chat_id: String(t.user_id), text: 'Ответ поддержки Veygram:' + (body ? '\n' + body : '') });
        if (kind !== 'text') await sendFile(String(t.user_id), m, true);
      } catch (e) {
        return done('Ответ не доставлен полностью: ' + esc(e.message), 'ticket:' + d.ticket, 'К обращению');
      }
      await pool.query("INSERT INTO support_messages(ticket_id,sender_type,message_type,text,file_id) VALUES($1,'admin',$2,$3,$4)", [d.ticket, kind, body, file]);
      await pool.query("UPDATE support_tickets SET status='in_progress',closed_at=NULL,updated_at=NOW() WHERE id=$1", [d.ticket]);
      return done('Ответ отправлен.', 'ticket:' + d.ticket, 'К обращению');
    }
    if (!text) return send('Отправьте значение текстом.');

    if (d.type === 'search') {
      const term = text.replace(/^[@+]/, '').replace(/[%_\\]/g, '');
      const found = await q('SELECT id,name,username FROM users WHERE id=$1 OR username ILIKE $2 OR name ILIKE $2 OR phone=$3 LIMIT 10',
        [term, '%' + term + '%', text.replace(/\D/g, '') || '-']);
      if (!found.length) return send('Никого не нашлось. Отправьте другой запрос.', [back()]);
      dialogs.delete(tgId);
      return send('Нашлось: ' + found.length, [...found.map(u => [btn(cut((u.name || 'Пользователь') + (u.username ? ' @' + u.username : '') + ' · ' + u.id), 'user:' + u.id)]), back()]);
    }
    if (d.type === 'set') {
      try { await settings.set(pool, d.key, text); } catch (e) { return send(esc(e.message)); }
      await audit(tgId, 'setting_changed', 'setting', d.key, { value: String(settings.get(d.key)) });
      return done('Сохранено: ' + settings.DEFS[d.key].title + ' = ' + esc(settings.get(d.key)), 'settings', 'К настройкам');
    }
    if (d.type === 'price') {
      const value = Number(text.replace(',', '.'));
      if (!Number.isFinite(value) || value <= 0 || value > 1e7 || (d.currency === 'XTR' && !Number.isInteger(value))) return send('Нужно положительное число.');
      await pool.query('UPDATE bot_products SET prices=jsonb_set(prices,ARRAY[$1::text],to_jsonb($2::numeric)),updated_at=NOW() WHERE id=$3', [d.currency, value, d.id]);
      await audit(tgId, 'price_changed', 'product', d.id, { [d.currency]: value });
      return done('Цена сохранена.', 'item:' + d.id, 'К товару');
    }
    if (d.type === 'addnumber') {
      const phone = '+' + text.replace(/\D/g, '');
      if (!/^\+888\d{8}$/.test(phone)) return send('Нужен номер +888 и ещё 8 цифр.');
      if (await one('SELECT 1 x FROM bot_products WHERE title=$1 UNION ALL SELECT 1 FROM user_phones WHERE phone=$1', [phone])) return send('Такой номер уже есть.');
      await pool.query("INSERT INTO bot_products(product_type,code,title,description,prices,quantity_total,quantity_available) VALUES('anonymous_number',$1,$2,'Внутренний анонимный номер Veygram. Покупка навсегда.','{\"RUB\":100,\"XTR\":100,\"TON\":0.8}',1,1)",
        ['anon_' + phone.slice(1), phone]);
      await audit(tgId, 'number_added', 'product', phone);
      return done('Номер ' + phone + ' добавлен.', 'numbers:0', 'К номерам');
    }
    if (d.type === 'addstars') {
      const n = Number(text.replace(/\s/g, ''));
      if (!Number.isSafeInteger(n) || n < 500 || n > 100000000) return send('Нужно целое число от 500.');
      dialogs.set(tgId, { type: 'starsprice', n });
      return send('Цена пакета в рублях?');
    }
    if (d.type === 'starsprice') {
      const price = Number(text);
      if (!Number.isFinite(price) || price <= 0 || price > 1e7) return send('Нужно положительное число.');
      const r = await one("INSERT INTO bot_products(product_type,code,title,description,prices) VALUES('stars',$1,$2,'Внутренние Veygram Stars.',$3::jsonb) ON CONFLICT(code) DO NOTHING RETURNING id",
        ['stars_' + d.n, d.n + ' Stars', JSON.stringify({ RUB: price })]);
      return done(r ? 'Пакет добавлен.' : 'Такой пакет уже есть, измените его цену в списке.', 'stars', 'К пакетам');
    }
    if (d.type === 'addname') {
      const username = text.replace(/^@/, '');
      if (!/^[a-z0-9_]{5,32}$/i.test(username) && !/^[а-яё0-9_]{3,20}$/i.test(username)) return send('Латиница от 5 символов или кириллица от 3, без пробелов.');
      const low = username.toLowerCase();
      if (await one('SELECT 1 x FROM bot_usernames WHERE normalized_username=$1 UNION ALL SELECT 1 FROM usernames WHERE normalized_username=$1', [low]))
        return send('Это имя уже есть или занято.');
      dialogs.delete(tgId);
      return send('Категория для @' + esc(username) + ':', [...Object.keys(RARITY).map(r => [btn(RARITY[r], 'newname:' + r + ':' + username)]), back('botnames', 'Отмена')]);
    }
    if (d.type === 'promocode') {
      const code = text.toUpperCase();
      if (!/^[A-Z0-9_-]{3,40}$/.test(code)) return send('Латиница или цифры, от 3 символов.');
      if (await one('SELECT 1 x FROM promo_codes WHERE code=$1', [code])) return send('Такой код уже есть.');
      dialogs.set(tgId, { type: 'promolimit', code });
      return send('Шаг 2 из 4. Сколько раз можно активировать? 0 = без лимита.');
    }
    if (d.type === 'promolimit' || d.type === 'promodays') {
      if (!/^\d{1,6}$/.test(text)) return send('Отправьте целое число.');
      if (d.type === 'promolimit') { dialogs.set(tgId, { ...d, type: 'promodays', max: Number(text) || null }); return send('Шаг 3 из 4. Сколько дней действует? 0 = бессрочно.'); }
      dialogs.set(tgId, { ...d, type: 'promoreward', days: Number(text) || null });
      return send('Шаг 4 из 4. Опишите награду словами, например: 500 Stars.');
    }
    if (d.type === 'promoreward') {
      await pool.query("INSERT INTO promo_codes(code,rewards,max_activations,expires_at) VALUES($1,$2::jsonb,$3,CASE WHEN $4::int IS NULL THEN NULL ELSE NOW() + make_interval(days => $4::int) END)",
        [d.code, JSON.stringify([text.slice(0, 200)]), d.max, d.days]);
      await audit(tgId, 'promo_created', 'promo', d.code);
      return done('Промокод ' + d.code + ' создан.', 'promos', 'К промокодам');
    }
    if (d.type === 'give') {
      const to = 'user:' + d.userId;
      if (d.what === 'premium') {
        if (!/^\d{1,4}$/.test(text)) return send('Отправьте число дней.');
        if (!await grantPremium(d.userId, Number(text))) return done('Пользователь не найден.', 'users');
        await audit(tgId, 'premium_granted', 'user', d.userId, { days: Number(text) });
        return done(Number(text) ? 'Premium выдан на ' + Number(text) + ' дн.' : 'Premium отключён.', to, 'К пользователю');
      }
      let code = text;
      const metadata = {};
      if (d.what === 'stars') { metadata.stars = Number(text); if (!Number.isSafeInteger(metadata.stars) || metadata.stars < 1 || metadata.stars > 100000000) return send('Нужно целое положительное число.'); }
      else if (d.what === 'phone_number') { code = '+' + text.replace(/\D/g, ''); if (!/^\+888\d{8}$/.test(code)) return send('Нужен номер +888 и ещё 8 цифр.'); metadata.number = code; }
      else if (d.what === 'veygram_username') { code = '@' + text.replace(/^@/, ''); if (!/^@([a-z0-9_]{3,32}|[а-яё0-9_]{3,20})$/i.test(code)) return send('Некорректный юзернейм.'); metadata.username = code; }
      else { if (!/^[a-z0-9_-]{2,40}$/i.test(code)) return send('Латиница, цифры, _ и -.'); metadata.decoration = code; }
      const id = crypto.randomUUID(), key = 'manual:' + id;
      try {
        await shop.inTransaction(pool, onStarsCredit, async (c, credit) => {
          await c.query("INSERT INTO orders(id,user_id,status,total,currency,idempotency_key,items,paid_at) VALUES($1,$2,'paid',0,'MANUAL',$3,$4::jsonb,NOW())",
            [id, d.userId, key, JSON.stringify([{ code, title: code, item_type: d.what, metadata, quantity: 1 }])]);
          await c.query("INSERT INTO order_fulfillments(order_id,status,idempotency_key) VALUES($1,'pending',$2)", [id, key]);
          await shop.fulfillWithClient(c, id, credit);
        });
      } catch (e) { return done('Не выдано: ' + esc(e.message), to, 'К пользователю'); }
      await audit(tgId, 'manual_issue', 'user', d.userId, { type: d.what, code });
      return done('Выдано.', to, 'К пользователю');
    }
    if (d.type === 'addadmin') {
      if (!/^\d{5,15}$/.test(text)) return send('Telegram ID состоит только из цифр.');
      if (role !== 'owner' || text === String(adminId)) return done('Этого добавить нельзя.', 'admins');
      await pool.query('INSERT INTO bot_admins(telegram_id,role) VALUES($1,$2) ON CONFLICT(telegram_id) DO UPDATE SET role=EXCLUDED.role', [text, d.role]);
      await audit(tgId, 'admin_added', 'admin', text, { role: d.role });
      return done('Добавлен: ' + text + ' · ' + ROLE[d.role], 'admins', 'К администраторам');
    }
    if (d.type === 'catcode') {
      if (!/^[a-zA-Z0-9_-]{2,80}$/.test(text)) return send('Латиница, цифры, _ и -.');
      dialogs.set(tgId, { type: 'cattitle', code: text });
      return send('Шаг 2 из 4. Название товара?');
    }
    if (d.type === 'cattitle') { dialogs.set(tgId, { ...d, type: 'catprice', title: text.slice(0, 100) }); return send('Шаг 3 из 4. Цена в рублях?'); }
    if (d.type === 'catprice') {
      const price = Number(text);
      if (!Number.isFinite(price) || price <= 0 || price > 1e7) return send('Нужно положительное число.');
      dialogs.delete(tgId);
      dialogs.set(tgId, { ...d, type: 'cattype', price });
      return send('Шаг 4 из 4. Что это? Отправьте цифру:\n1 - украшение профиля\n2 - юзернейм\n3 - номер');
    }
    if (d.type === 'cattype') {
      const type = { 1: 'profile_decoration', 2: 'veygram_username', 3: 'phone_number' }[text];
      if (!type) return send('Отправьте 1, 2 или 3.');
      await pool.query("INSERT INTO catalog_items(item_type,code,title,price,currency) VALUES($1,$2,$3,$4,'RUB') ON CONFLICT(code) DO UPDATE SET item_type=EXCLUDED.item_type,title=EXCLUDED.title,price=EXCLUDED.price,active=TRUE",
        [type, d.code, d.title, d.price]);
      return done('Товар сохранён.', 'appshop', 'К магазину');
    }
    dialogs.delete(tgId);
    return home();
  }

  async function onAdmin(up) {
    const cq = up.callback_query, msg = up.message || cq?.message, from = up.message?.from || cq?.from;
    if (!msg || !from) return;
    const chat = msg.chat.id, tgId = String(from.id);
    const markup = rows => rows ? { reply_markup: { inline_keyboard: rows } } : {};
    const send = (text, rows) => admin('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', ...markup(rows) });
    const show = (text, rows) => cq
      ? admin('editMessageText', { chat_id: chat, message_id: msg.message_id, text, parse_mode: 'HTML', ...markup(rows) })
        .catch(e => /not modified/.test(e.message) ? null : send(text, rows))
      : send(text, rows);
    const role = await roleOf(tgId);
    if (role === 'unverified') return send('Не пройдена проверка владельца: в боте выдачи номера к вашему аккаунту не привязан номер из ADMIN_PHONE.');
    if (!role) return send('Доступ запрещён.\nВаш Telegram ID: <code>' + esc(tgId) + '</code>');
    try { return await handle(up, role, chat, tgId, send, show); }
    catch (e) {
      console.error('Admin bot error:', e.message);
      return send('Что-то пошло не так. Откройте меню и попробуйте ещё раз.', [[btn('Главное меню', 'home')]]).catch(() => {});
    }
  }

  return { onAdmin, notify };
}

module.exports = { createAdminHandler };
