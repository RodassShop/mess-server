'use strict';
const assert = require('node:assert/strict');
const { veygramPremiumKeyboard, veygramPremiumText } = require('../bot-system');

const sourceRows = [[
  {text:'🛍 Магазин',callback_data:'catalog'},
  {text:'Назад',callback_data:'back'},
  {text:'📦 Мои покупки',callback_data:'purchases'},
  {text:'Связаться с продавцом',url:'https://t.me/rodass9'}
]];
const buttons = veygramPremiumKeyboard(sourceRows).flat();

assert.equal(buttons.length,4);
for (const button of buttons) {
  assert.match(button.icon_custom_emoji_id,/^\\d{19}$/);
  assert.ok(button.text.length > 0);
}
assert.equal(buttons[0].icon_custom_emoji_id,'5229064374403998351');
assert.equal(buttons[0].text,'Магазин');
assert.equal(buttons[1].text,'Назад');
assert.equal(buttons[3].url,'https://t.me/rodass9');

const converted = veygramPremiumText('Покупка ✅ готова 💬');
assert.match(converted,/<tg-emoji emoji-id="5206607081334906820">✔️<\\/tg-emoji>/);
assert.match(converted,/<tg-emoji emoji-id="5443038326535759644">💬<\\/tg-emoji>/);
console.log('Premium Emoji smoke test passed: every button has a custom icon and mapped message emojis are converted.');
