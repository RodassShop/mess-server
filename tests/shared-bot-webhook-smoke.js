const fs = require('fs');
const server = fs.readFileSync(require.resolve('../server.js'), 'utf8');

assert(server.includes('const BOT_TOKEN = process.env.BOT_TOKEN || process.env.VEYGRAM_BOT_TOKEN;'),
  'login must fall back to the existing Veygram Bot token');
assert(server.includes('const VEYGRAM_BOT_TOKEN = BOT_TOKEN;'),
  'shop and login must share one canonical token');
assert(server.includes('customerToken: VEYGRAM_BOT_TOKEN') && server.includes('authBotToken: BOT_TOKEN'),
  'both handlers must receive the same canonical token');
assert(server.includes("url === '/tg/' + WEBHOOK_SECRET") &&
  server.includes("processTelegramUpdate('veygram-shared', up, dispatchVeygramUpdate)"),
  'one shared webhook route must dispatch Veygram updates');
assert(!server.includes("url === '/tg-veygram/'") && !server.includes('VEYGRAM_BOT_WEBHOOK_SECRET'),
  'the duplicate customer webhook must be removed');
assert(server.includes("if (/^p:(?:1|7|380)$/.test(callback.data || '')) return onUpdate(up);"),
  'free-number country selection must stay in the login handler');
assert(server.includes('return veygramBots.onCustomer(up);'),
  'shop callbacks and registered users must be handled by the customer handler');
const startup = server.slice(server.indexOf('async function startServer()'));
assert((startup.match(/setWebhook/g) || []).length === 2,
  'startup should configure only the admin webhook and one shared Veygram webhook');
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
console.log('Shared Veygram login/shop webhook smoke test passed.');
