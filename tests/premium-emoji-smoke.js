'use strict';
const assert = require('node:assert/strict');
const { makeBotApi, withoutPremiumEmoji, veygramPremiumKeyboard, veygramPremiumText } = require('../bot-system');

const sourceRows = [[
  {text:'🛍 Магазин',callback_data:'catalog'},
  {text:'Назад',callback_data:'back'},
  {text:'📦 Мои покупки',callback_data:'purchases'},
  {text:'Связаться с продавцом',url:'https://t.me/rodass9'}
]];
const buttons = veygramPremiumKeyboard(sourceRows).flat();

assert.equal(buttons.length,4);
for (const button of buttons) {
  assert.equal(typeof button.icon_custom_emoji_id,'string');
  assert.equal(button.icon_custom_emoji_id.length,19);
  assert.ok(button.text.length > 0);
}
assert.equal(buttons[0].icon_custom_emoji_id,'5229064374403998351');
assert.equal(buttons[0].text,'Магазин');
assert.equal(buttons[1].text,'Назад');
assert.equal(buttons[3].url,'https://t.me/rodass9');

const converted = veygramPremiumText('Покупка ✔️ готова 💬');
assert.ok(converted.includes('<tg-emoji emoji-id="5206607081334906820">✔️</tg-emoji>'));
assert.ok(converted.includes('<tg-emoji emoji-id="5443038326535759644">💬</tg-emoji>'));

const premiumPayload = {
  chat_id:123,
  text:'Покупка <tg-emoji emoji-id="5206607081334906820">✔️</tg-emoji>',
  parse_mode:'HTML',
  reply_markup:{inline_keyboard:[[{text:'Магазин',callback_data:'catalog',icon_custom_emoji_id:'5229064374403998351'}]]}
};
const fallbackPayload = withoutPremiumEmoji(premiumPayload);
assert.equal(fallbackPayload.text,'Покупка ✔️');
assert.equal(fallbackPayload.reply_markup.inline_keyboard[0][0].text,'Магазин');
assert.equal('icon_custom_emoji_id' in fallbackPayload.reply_markup.inline_keyboard[0][0],false);
assert.equal('icon_custom_emoji_id' in premiumPayload.reply_markup.inline_keyboard[0][0],true);

async function verifyAutomaticFallback() {
  const originalFetch = global.fetch;
  const sent = [];
  global.fetch = async (_url, options) => {
    const payload = JSON.parse(options.body);
    sent.push(payload);
    return {json:async()=>sent.length===1
      ? {ok:false,description:'Premium emoji unavailable'}
      : {ok:true,result:{message_id:7}}};
  };
  try {
    const api = makeBotApi('test-token','https://api.telegram.org');
    const result = await api('sendMessage',premiumPayload);
    assert.equal(result.message_id,7);
    assert.equal(sent.length,2);
    assert.ok(sent[0].text.includes('<tg-emoji'));
    assert.ok(sent[0].reply_markup.inline_keyboard[0][0].icon_custom_emoji_id);
    assert.equal(sent[1].text,'Покупка ✔️');
    assert.equal('icon_custom_emoji_id' in sent[1].reply_markup.inline_keyboard[0][0],false);
  } finally {
    global.fetch = originalFetch;
  }
}
verifyAutomaticFallback().then(() => {
  console.log('Premium Emoji smoke test passed: premium rendering works with automatic plain-emoji fallback.');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
