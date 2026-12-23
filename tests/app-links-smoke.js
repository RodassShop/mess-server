'use strict';
const assert = require('node:assert/strict');
const settings = require('../settings');

async function run() {
  const writes = [];
  const pool = {
    query: async (sql, params) => {
      writes.push({ sql, params });
      return { rowCount: 1, rows: [] };
    }
  };

  await settings.set(pool, 'veygram_bot_url', 'https://t.me/veygram_shop_bot');
  await settings.set(pool, 'veygram_news_url', 'https://t.me/veygram_news');
  await settings.set(pool, 'veygram_support_url', 'https://t.me/veygram_support');
  await settings.set(pool, 'rubup_mini_app_url', 'https://t.me/rubup_bot/app?startapp=home');
  assert.equal(settings.get('veygram_bot_url'), 'https://t.me/veygram_shop_bot');
  assert.equal(settings.get('veygram_news_url'), 'https://t.me/veygram_news');
  assert.equal(settings.get('veygram_support_url'), 'https://t.me/veygram_support');
  assert.equal(settings.get('rubup_mini_app_url'), 'https://t.me/rubup_bot/app?startapp=home');
  assert.equal(writes.length, 4);

  await assert.rejects(
    () => settings.set(pool, 'rubup_mini_app_url', 'javascript:alert(1)'),
    /Нужна ссылка Telegram/
  );
  console.log('Veygram app service link settings smoke test passed.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
