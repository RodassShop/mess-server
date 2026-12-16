// Сервер входа через Telegram-бота. Node 18+, без зависимостей.
const http = require('http'), crypto = require('crypto'), fs = require('fs');
const { BOT_TOKEN, TG_API = 'https://api.telegram.org', PORT = 8080,
  DATA_FILE = './data.json', WEBHOOK_SECRET = crypto.randomBytes(12).toString('hex') } = process.env;
const PUBLIC_URL = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;

// ---- хранилище (файл; на бесплатных хостингах может сбрасываться при перезапуске)
let db = { users: {}, phones: {}, sessions: {} };
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch {}
const save = () => { try { fs.writeFileSync(DATA_FILE, JSON.stringify(db)); } catch (e) { console.error('save', e.message); } };
const codes = new Map(), hits = new Map();
const digits = s => String(s || '').replace(/\D/g, '');
const fmt = p => `+${p[0]} ${p.slice(1, 4)} ${p.slice(4, 7)} ${p.slice(7)}`;

const tg = (method, body) => fetch(`${TG_API}/bot${BOT_TOKEN}/${method}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

function newPhone(prefix) { // '1' или '7' + 10 цифр, первая из них 2-9
  for (;;) {
    const p = prefix + crypto.randomInt(2, 10) + String(crypto.randomInt(0, 1e9)).padStart(9, '0');
    if (!db.phones[p]) return p;
  }
}
function ensureUser(from) {
  let u = db.users[from.id];
  if (!u) u = db.users[from.id] = { id: from.id, name: from.first_name || 'Пользователь', phone: null, stars: 0 };
  if (u.phone && !/^[17]\d{10}$/.test(u.phone)) { delete db.phones[u.phone]; u.phone = null; } // старый формат
  save();
  return u;
}
const shown = u => `Ваш номер: ${fmt(u.phone)}\n\nВведите его в приложении. Код входа придёт сюда, в этот чат.`;
async function onUpdate(up) {
  const cq = up.callback_query;
  if (cq && cq.from && /^p:[17]$/.test(cq.data || '')) {
    const u = ensureUser(cq.from);
    if (!u.phone) { u.phone = newPhone(cq.data[2]); db.phones[u.phone] = u.id; save(); }
    await tg('answerCallbackQuery', { callback_query_id: cq.id });
    return tg('sendMessage', { chat_id: cq.from.id, text: shown(u) });
  }
  const m = up.message; if (!m || !m.from || !m.text) return;
  const u = ensureUser(m.from);
  if (!/^\/(start|number)/.test(m.text)) return tg('sendMessage', { chat_id: m.chat.id, text: 'Нажмите /start, чтобы получить номер.' });
  if (u.phone) return tg('sendMessage', { chat_id: m.chat.id, text: shown(u) });
  return tg('sendMessage', { chat_id: m.chat.id, text: 'Выберите код страны для вашего номера:',
    reply_markup: { inline_keyboard: [[{ text: '+1', callback_data: 'p:1' }, { text: '+7', callback_data: 'p:7' }]] } });
}

// ---- HTTP
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization' }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > 10000) { req.destroy(); no(); } }); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
const limited = ip => { const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 60000); h.push(now); hits.set(ip, h); return h.length > 30; };

http.createServer(async (req, res) => {
  const url = req.url.split('?')[0], ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  try {
    if (req.method === 'OPTIONS') return json(res, 204, {});
    if (url === '/health') return json(res, 200, { ok: true });
    if (req.method === 'GET' && url === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }

    if (req.method === 'POST' && url === '/tg/' + WEBHOOK_SECRET) {
      if (req.headers['x-telegram-bot-api-secret-token'] !== WEBHOOK_SECRET) return json(res, 403, {});
      const up = await readBody(req); json(res, 200, { ok: true });
      return onUpdate(up).catch(e => console.error('update', e.message));
    }
    if (limited(ip)) return json(res, 429, { error: 'Слишком много запросов, подождите минуту.' });

    if (req.method === 'POST' && url === '/api/code') {
      const p = digits((await readBody(req)).phone), tgId = db.phones[p];
      if (!tgId) return json(res, 404, { error: 'Номер не найден. Получите его у бота командой /start.' });
      const old = codes.get(p);
      if (old && Date.now() - old.sent < 60000) return json(res, 429, { error: 'Код уже отправлен. Подождите минуту.' });
      const code = String(crypto.randomInt(0, 100000)).padStart(5, '0');
      const r = await tg('sendMessage', { chat_id: tgId, text: `Код входа: ${code}\nНикому его не сообщайте.` });
      if (!r.ok) return json(res, 502, { error: 'Не удалось отправить код в бота. Напишите боту /start.' });
      codes.set(p, { code, exp: Date.now() + 300000, tries: 0, sent: Date.now() });
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url === '/api/login') {
      const b = await readBody(req), p = digits(b.phone), c = codes.get(p);
      if (!c || Date.now() > c.exp) return json(res, 400, { error: 'Код не запрошен или истёк.' });
      if (++c.tries > 5) { codes.delete(p); return json(res, 429, { error: 'Слишком много попыток. Запросите новый код.' }); }
      const a = Buffer.from(String(b.code || '').padEnd(5)), z = Buffer.from(c.code.padEnd(5));
      if (a.length !== z.length || !crypto.timingSafeEqual(a, z)) return json(res, 401, { error: 'Неверный код.' });
      codes.delete(p);
      const token = crypto.randomBytes(24).toString('hex'); db.sessions[token] = db.phones[p]; save();
      const u = db.users[db.phones[p]];
      return json(res, 200, { token, user: { phone: u.phone, name: u.name, stars: u.stars } });
    }
    if (req.method === 'GET' && url === '/api/me') {
      const id = db.sessions[(req.headers.authorization || '').replace('Bearer ', '')], u = id && db.users[id];
      return u ? json(res, 200, { phone: u.phone, name: u.name, stars: u.stars }) : json(res, 401, { error: 'Нужен вход.' });
    }
    json(res, 404, { error: 'Не найдено' });
  } catch (e) { console.error(e); json(res, 500, { error: 'Ошибка сервера' }); }
}).listen(PORT, async () => {
  console.log('listening', PORT);
  if (BOT_TOKEN && PUBLIC_URL) {
    const r = await tg('setWebhook', { url: `${PUBLIC_URL}/tg/${WEBHOOK_SECRET}`, secret_token: WEBHOOK_SECRET, allowed_updates: ['message', 'callback_query'] }).catch(e => ({ error: e.message }));
    console.log('webhook', JSON.stringify(r));
  } else console.log('BOT_TOKEN или PUBLIC_URL не заданы: бот не подключён');
});

const PAGE = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Вход</title>
<style>body{font:16px system-ui;background:#0e1621;color:#fff;max-width:380px;margin:12vh auto;padding:0 18px}
input,button{width:100%;padding:14px;margin:8px 0;border-radius:12px;border:1px solid #2b3a4d;background:#17212b;color:#fff;font:inherit;box-sizing:border-box}
button{background:#2f9bf0;border:0;font-weight:600}#m{color:#9fb3c8;min-height:1.5em}</style>
<h2>Вход</h2><input id=p inputmode=numeric placeholder="Номер из бота, например +7 912 345 6789"><button onclick=a()>Получить код</button>
<input id=c inputmode=numeric placeholder="Код из бота" maxlength=5><button onclick=b()>Войти</button><p id=m></p>
<script>const m=t=>document.getElementById('m').textContent=t,v=i=>document.getElementById(i).value;
async function q(u,d){const r=await fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});return[r.ok,await r.json()]}
async function a(){const[o,j]=await q('/api/code',{phone:v('p')});m(o?'Код отправлен в бота.':j.error)}
async function b(){const[o,j]=await q('/api/login',{phone:v('p'),code:v('c')});if(o){localStorage.token=j.token;m('Вы вошли: '+j.user.name)}else m(j.error)}</script>`;
