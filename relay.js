// Пересылка вложения из одного бота в другой (file_id действует только в своём боте).
'use strict';
const KINDS = { photo: 'sendPhoto', video: 'sendVideo', animation: 'sendAnimation', voice: 'sendVoice',
  audio: 'sendAudio', video_note: 'sendVideoNote', document: 'sendDocument', sticker: 'sendSticker' };

const kindOf = m => Object.keys(KINDS).find(k => m && m[k]) || null;

async function relay({ api, fromToken, toToken, chatId, message }) {
  const kind = kindOf(message);
  if (!kind) return false;
  const media = kind === 'photo' ? message.photo.slice(-1)[0] : message[kind];
  const info = await (await fetch(`${api}/bot${fromToken}/getFile`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file_id: media.file_id })
  })).json();
  if (!info.ok) throw new Error(info.description || 'файл недоступен (боты принимают до 20 МБ)');
  const file = await fetch(`${api}/file/bot${fromToken}/${info.result.file_path}`);
  if (!file.ok) throw new Error('не удалось скачать файл');
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set(kind, new Blob([await file.arrayBuffer()]), media.file_name || info.result.file_path.split('/').pop());
  const sent = await (await fetch(`${api}/bot${toToken}/${KINDS[kind]}`, { method: 'POST', body: form })).json();
  if (!sent.ok) throw new Error(sent.description || 'не удалось отправить файл');
  return true;
}

module.exports = { relay, kindOf };
