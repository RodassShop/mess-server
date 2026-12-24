'use strict';
const assert = require('node:assert/strict');
const { createBotHandlers } = require('../bot-system');

async function main() {
  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    const method = String(url).split('/').pop();
    const body = JSON.parse(options.body);
    calls.push({ method, body });
    return { json: async () => ({ ok: true, result: { message_id: 100 } }) };
  };

  const pool = {
    query: async (sql) => {
      if (/SELECT id,name,username,phone FROM users/.test(sql)) {
        return { rowCount: 1, rows: [{ id: '42', name: 'Test', username: 'test', phone: '+79990000000' }] };
      }
      return { rowCount: 0, rows: [] };
    },
    connect: async () => { throw new Error('Unexpected database connection'); }
  };

  try {
    const handlers = createBotHandlers(pool, {
      customerToken: '123456:test-token',
      adminToken: null,
      adminId: null,
      authBotToken: null,
      tgApi: 'https://telegram.test'
    });

    for (const [callback, expected] of [
      ['shop_numbers_4', '+888 · 4 цифры'],
      ['shop_numbers_7', '+888 · 7 цифр']
    ]) {
      const before = calls.length;
      await handlers.onCustomer({
        callback_query: {
          id: 'callback-' + callback,
          data: callback,
          from: { id: 42, username: 'test' },
          message: { message_id: 100, chat: { id: 42 }, photo: [{ file_id: 'photo-id' }] }
        }
      });
      const action = calls.slice(before).find(x => x.method === 'editMessageMedia');
      assert.ok(action, callback + ' must edit the active shop card');
      assert.ok(action.body.media.caption.includes(expected), callback + ' must open the correct product details');
    }

    const beforeRules = calls.length;
    await handlers.onCustomer({
      callback_query: {
        id: 'callback-rules',
        data: 'rules',
        from: { id: 42, username: 'test' },
        message: { message_id: 100, chat: { id: 42 }, photo: [{ file_id: 'photo-id' }] }
      }
    });
    const rules = calls.slice(beforeRules).find(x => x.method === 'editMessageText');
    assert.ok(rules, 'rules button must open a rules page');
    assert.ok(rules.body.text.includes('ПРАВИЛА VEYGRAM'));
    assert.ok(rules.body.text.includes('После подтверждённой передачи цифрового товара возврат может быть невозможен'));
    console.log('Veygram Bot callback navigation and rules tests passed.');
  } finally {
    global.fetch = originalFetch;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
