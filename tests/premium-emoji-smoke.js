'use strict';
const assert = require('node:assert/strict');
const { makeBotApi, withoutPremiumEmoji, veygramPremiumKeyboard, veygramPremiumText } = require('../bot-system');

const sourceRows = [[
  {text:'Магазин',callback_data:'catalog'},
  {text:'Назад',callback_data:'back'},
  {text:'Мои покупки',callback_data:'purchases'},
  {text:'Связаться с продавцом',url:'https://t.me/rodass9'}
]];
const buttons = veygramPremiumKeyboard(sourceRows).flat();

assert.equal(buttons.length,4);
for (const button of buttons) {
  assert.ok(button.text.length > 0);
  assert.equal('icon_custom_emoji_id' in button,false);
}
assert.equal(buttons[0].text,'Магазин');
assert.equal(buttons[1].text,'Назад');
assert.equal(buttons[3].url,'https://t.me/rodass9');
assert.equal(veygramPremiumText('Покупка готова'),'Покупка готова');

const premiumPayload = {
  chat_id:123,
  text:'Покупка готова',
  parse_mode:'HTML',
  reply_markup:{inline_keyboard:[[{text:'Магазин',callback_data:'catalog',icon_custom_emoji_id:'5229064374403998351'}]]}
};
const fallbackPayload = withoutPremiumEmoji(premiumPayload);
assert.equal(fallbackPayload.text,'Покупка готова');
assert.equal(fallbackPayload.reply_markup.inline_keyboard[0][0].text,'Магазин');
assert.equal('icon_custom_emoji_id' in fallbackPayload.reply_markup.inline_keyboard[0][0],false);
assert.equal('icon_custom_emoji_id' in premiumPayload.reply_markup.inline_keyboard[0][0],true);

async function verifyPlainRendering() {
  const originalFetch = global.fetch;
  const sent = [];
  global.fetch = async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return {json:async()=>({ok:true,result:{message_id:7}})};
  };
  try {
    const api = makeBotApi('test-token','https://api.telegram.org');
    const result = await api('sendMessage',premiumPayload);
    assert.equal(result.message_id,7);
    assert.equal(sent.length,1);
    assert.equal(sent[0].text,'Покупка готова');
    assert.equal('icon_custom_emoji_id' in sent[0].reply_markup.inline_keyboard[0][0],false);
  } finally {
    global.fetch = originalFetch;
  }
}
verifyPlainRendering().then(() => {
  console.log('Veygram plain UI smoke test passed: no Premium Emoji dependency.');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
