'use strict';
const sharp = require('sharp');
const cache = new Map();
const esc = value => String(value ?? '').replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));

function makeSvg(type, code) {
  const k = String(code || '').toUpperCase();
  const isCheck = k === 'CHECK' || k.includes('VERIFY');
  const isFake = k === 'FAKE';
  const isScam = k === 'SCAM' || k === 'SKAM';
  const isNumber = type === 'anonymous_number';
  const isStars = type === 'stars';
  const isWelcome = k === 'WELCOME';
  const isCatalog = k === 'CATALOG';
  const isRules = k === 'RULES';
  const isVerifyCategory = k === 'VERIFY_CATEGORY';
  const isPromo = k === 'PROMO';
  const accent = isCheck ? '#56E5C5' : isFake ? '#B99AFF' : isScam ? '#FF916D' : isNumber ? '#79C8FF' : isStars ? '#FFD36D' : isRules || isVerifyCategory ? '#75B8FF' : isPromo ? '#FFB86B' : '#9D91FF';
  const accent2 = isCheck ? '#268FBE' : isFake ? '#7554D9' : isScam ? '#D94E62' : isNumber ? '#39BDB7' : isStars ? '#E99B3E' : isRules || isVerifyCategory ? '#355F9E' : isPromo ? '#C65E42' : '#5267C9';
  const numberMatch = k.match(/^ANON_(888\d{4}|888\d{7})$/);
  const numberValue = numberMatch ? '+' + numberMatch[1] : '+888';
  const digitCount = numberMatch ? numberMatch[1].length - 3 : (k === 'NUMBER_7' || k === '7' ? 7 : 4);
  const starAmount = (k.match(/STARS_(\d+)/) || [])[1];
  const starLabel = starAmount ? esc(Number(starAmount).toLocaleString('ru-RU')) : 'VEYGRAM STARS';
  let hero = '';
  if (isNumber) {
    const fs = numberValue.length > 9 ? 65 : 94;
    hero = '<ellipse cx="600" cy="570" rx="270" ry="32" fill="#020713" opacity=".65" filter="url(#shadow)"/><g filter="url(#shadow)"><rect x="245" y="205" width="710" height="340" rx="46" fill="#081426" stroke="#D8F3FF" stroke-opacity=".55" stroke-width="3"/><rect x="264" y="224" width="672" height="302" rx="34" fill="url(#metal)" stroke="#FFFFFF" stroke-opacity=".5" stroke-width="2"/><path d="M292 260H908" stroke="#FFFFFF" stroke-opacity=".55" stroke-width="3"/><text x="600" y="310" text-anchor="middle" fill="#F4FBFF" font-size="24" font-weight="800" letter-spacing="10">VEYGRAM</text><text x="600" y="430" text-anchor="middle" fill="#FFFFFF" font-size="' + fs + '" font-weight="900" letter-spacing="-3">' + numberValue + '</text><text x="600" y="480" text-anchor="middle" fill="#E8F7FF" font-size="19" font-weight="800" letter-spacing="6">' + digitCount + ' ЦИФР</text><path d="M310 500H890" stroke="#FFFFFF" stroke-opacity=".25" stroke-width="2"/></g><circle cx="205" cy="265" r="7" fill="' + accent + '"/><circle cx="1000" cy="470" r="6" fill="' + accent2 + '"/>';
  } else if (isStars) {
    hero = '<ellipse cx="600" cy="570" rx="220" ry="30" fill="#020713" opacity=".65" filter="url(#shadow)"/><circle cx="600" cy="350" r="250" fill="url(#halo)" opacity=".8"/><circle cx="600" cy="350" r="190" fill="#30243A" stroke="#FFE9B6" stroke-opacity=".65" stroke-width="3"/><circle cx="600" cy="350" r="160" fill="url(#gold)" stroke="#FFF8DF" stroke-width="5"/><path d="M600 215L640 308L741 316L664 383L688 485L600 430L512 485L536 383L459 316L560 308Z" fill="#FFF9E8" stroke="#FFFFFF" stroke-width="5" stroke-linejoin="round" filter="url(#shadow)"/><text x="600" y="570" text-anchor="middle" fill="#FFF1C7" font-size="30" font-weight="900" letter-spacing="3">' + starLabel + '</text><path d="M930 190l13 32 32 13-32 13-13 32-13-32-32-13 32-13zM260 450l9 22 22 9-22 9-9 22-9-22-22-9 22-9z" fill="#FFF0C5"/>';
  } else if (isCheck) {
    hero = '<circle cx="600" cy="350" r="260" fill="url(#halo)" opacity=".8"/><circle cx="600" cy="350" r="205" fill="#102B38" stroke="#9BFFE8" stroke-opacity=".8" stroke-width="4"/><circle cx="600" cy="350" r="165" fill="url(#teal)" stroke="#E1FFF7" stroke-opacity=".9" stroke-width="5"/><path d="M600 205L642 230L690 225L714 268L756 292L748 340L760 385L722 420L706 468L656 476L600 510L544 476L494 468L478 420L440 385L452 340L444 292L486 268L510 225L558 230Z" fill="none" stroke="#E7FFF8" stroke-opacity=".8" stroke-width="5"/><path d="M505 355L570 418L706 276" fill="none" stroke="#FFFFFF" stroke-width="34" stroke-linecap="round" stroke-linejoin="round" filter="url(#shadow)"/>';
  } else if (isFake || isScam) {
    const word = isFake ? 'FAKE' : 'SCAM';
    hero = '<ellipse cx="600" cy="570" rx="245" ry="28" fill="#020713" opacity=".6" filter="url(#shadow)"/><circle cx="600" cy="350" r="250" fill="url(#halo)" opacity=".72"/><g transform="rotate(-7 600 350)" filter="url(#shadow)"><rect x="260" y="230" width="680" height="240" rx="38" fill="#090F20" stroke="#FFFFFF" stroke-opacity=".45" stroke-width="3"/><rect x="278" y="248" width="644" height="204" rx="28" fill="url(#plate)" stroke="' + accent + '" stroke-width="4"/><path d="M310 278H890M310 422H890" stroke="#FFFFFF" stroke-opacity=".35" stroke-width="3"/><text x="600" y="375" text-anchor="middle" fill="#FFFFFF" font-size="112" font-weight="900" letter-spacing="8">' + word + '</text></g>';
  } else if (isWelcome) {
    hero = '<circle cx="600" cy="350" r="260" fill="url(#halo)" opacity=".8"/><circle cx="600" cy="350" r="205" fill="#111A35" stroke="#B8ACFF" stroke-opacity=".7" stroke-width="3"/><circle cx="600" cy="350" r="170" fill="url(#violet)" stroke="#FFFFFF" stroke-opacity=".3" stroke-width="3"/><path d="M495 245L600 465L705 245" fill="none" stroke="#FFFFFF" stroke-width="48" stroke-linecap="round" stroke-linejoin="round"/><circle cx="600" cy="350" r="235" fill="none" stroke="#C9C0FF" stroke-opacity=".35" stroke-width="3" stroke-dasharray="4 18"/>';
  } else if (isCatalog) {
    hero = '<circle cx="600" cy="350" r="260" fill="url(#halo)" opacity=".7"/><g filter="url(#shadow)" transform="translate(300 190) rotate(-10 150 170)"><rect width="300" height="360" rx="38" fill="#14213E" stroke="#79C8FF" stroke-width="4"/><rect x="22" y="22" width="256" height="316" rx="28" fill="#1B3452"/><text x="150" y="185" text-anchor="middle" fill="#FFFFFF" font-size="74" font-weight="900">+888</text><text x="150" y="245" text-anchor="middle" fill="#BDE7FF" font-size="20" font-weight="800" letter-spacing="4">VEYGRAM</text></g><g filter="url(#shadow)" transform="translate(600 165) rotate(8 150 170)"><rect width="300" height="360" rx="38" fill="#28203A" stroke="#FFD36D" stroke-width="4"/><circle cx="150" cy="150" r="85" fill="url(#gold)"/><path d="M150 80L171 130L225 134L184 170L197 224L150 194L103 224L116 170L75 134L129 130Z" fill="#FFF9E8"/><text x="150" y="285" text-anchor="middle" fill="#FFFFFF" font-size="24" font-weight="800">STARS</text></g>';
  } else if (isVerifyCategory) {
    hero = '<circle cx="600" cy="350" r="245" fill="url(#halo)" opacity=".8"/><g filter="url(#shadow)"><circle cx="420" cy="350" r="108" fill="url(#teal)" stroke="#E1FFF7" stroke-width="4"/><path d="M365 352L410 397L485 305" fill="none" stroke="#FFF" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/><rect x="530" y="242" width="270" height="92" rx="28" fill="#25213F" stroke="#B99AFF" stroke-width="4"/><text x="665" y="303" text-anchor="middle" fill="#FFF" font-size="54" font-weight="900">FAKE</text><rect x="530" y="366" width="270" height="92" rx="28" fill="#3B1D2D" stroke="#FF916D" stroke-width="4"/><text x="665" y="427" text-anchor="middle" fill="#FFF" font-size="54" font-weight="900">SCAM</text></g>';
  } else if (isRules) {
    hero = '<g filter="url(#shadow)" transform="rotate(-7 600 350)"><rect x="365" y="150" width="470" height="420" rx="38" fill="#152744" stroke="#9CCBFF" stroke-width="4"/><rect x="395" y="180" width="410" height="360" rx="24" fill="#F0F6FF"/><path d="M445 250H745M445 300H710M445 350H745M445 400H690" stroke="#55759C" stroke-width="13" stroke-linecap="round" opacity=".55"/><circle cx="465" cy="465" r="24" fill="#48BDA9"/><path d="M452 465l9 9 18-21" fill="none" stroke="#FFF" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></g><circle cx="900" cy="210" r="24" fill="#8CCBFF"/>';
  } else if (isPromo) {
    hero = '<g filter="url(#shadow)" transform="rotate(8 600 350)"><path d="M360 225H840L900 350L840 475H360L300 350Z" fill="url(#plate)" stroke="#FFE0B4" stroke-width="5"/><path d="M390 260H810M390 440H810" stroke="#FFFFFF" stroke-opacity=".35" stroke-width="4" stroke-dasharray="12 14"/><circle cx="390" cy="350" r="28" fill="#101A30"/><circle cx="810" cy="350" r="28" fill="#101A30"/><path d="M520 350H680M640 310L680 350L640 390" fill="none" stroke="#FFF" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"/></g><circle cx="300" cy="190" r="12" fill="#FFD4A0"/><circle cx="910" cy="500" r="9" fill="#FFD4A0"/>';
  } else {
    hero = '<circle cx="600" cy="350" r="230" fill="url(#halo)"/><circle cx="600" cy="350" r="170" fill="url(#violet)"/><path d="M510 260L600 440L690 260" stroke="#FFF" stroke-width="42" fill="none" stroke-linecap="round"/>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1200 675"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#070B17"/><stop offset=".52" stop-color="#111B32"/><stop offset="1" stop-color="#080D1C"/></linearGradient><linearGradient id="metal" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#F5FBFF"/><stop offset=".2" stop-color="#A8C4DA"/><stop offset=".52" stop-color="#496780"/><stop offset=".8" stop-color="#B9D2E5"/><stop offset="1" stop-color="#607D96"/></linearGradient><linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#FFF8D9"/><stop offset=".42" stop-color="#FFD56C"/><stop offset=".78" stop-color="#D98A31"/><stop offset="1" stop-color="#FFF0B7"/></linearGradient><linearGradient id="violet" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#B6A8FF"/><stop offset=".5" stop-color="#6958C8"/><stop offset="1" stop-color="#293A78"/></linearGradient><linearGradient id="teal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#B7FFED"/><stop offset=".45" stop-color="#43BFAE"/><stop offset="1" stop-color="#285F88"/></linearGradient><linearGradient id="plate" x1="0" y1="0" x2="1" y2="1"><stop stop-color="' + accent + '" stop-opacity=".98"/><stop offset=".52" stop-color="#26365B"/><stop offset="1" stop-color="' + accent2 + '" stop-opacity=".98"/></linearGradient><radialGradient id="halo"><stop stop-color="' + accent + '" stop-opacity=".72"/><stop offset="1" stop-color="' + accent2 + '" stop-opacity="0"/></radialGradient><filter id="shadow" x="-35%" y="-35%" width="170%" height="190%"><feDropShadow dx="0" dy="24" stdDeviation="20" flood-color="#020615" flood-opacity=".68"/></filter><pattern id="grid" width="64" height="64" patternUnits="userSpaceOnUse"><path d="M64 0H0V64" fill="none" stroke="#DCE6FF" stroke-opacity=".035" stroke-width="1"/></pattern></defs><rect width="1200" height="675" fill="url(#bg)"/><rect width="1200" height="675" fill="url(#grid)"/><rect x="22" y="22" width="1156" height="631" rx="34" fill="none" stroke="#FFFFFF" stroke-opacity=".10" stroke-width="2"/><circle cx="600" cy="340" r="360" fill="url(#halo)" opacity=".2"/><text x="600" y="92" text-anchor="middle" fill="#F7F8FF" font-size="25" font-weight="800" letter-spacing="9">VEYGRAM</text><path d="M505 116H695" stroke="' + accent + '" stroke-width="3" stroke-linecap="round" opacity=".7"/>' + hero + '<circle cx="92" cy="100" r="4" fill="' + accent + '"/><circle cx="1108" cy="575" r="4" fill="' + accent2 + '"/></svg>';
}

async function getProductArt(type, code) {
  if (!['anonymous_number','profile_decoration','stars'].includes(type)) throw new Error('Unknown Veygram product artwork');
  const key = type + ':' + String(code);
  if (!cache.has(key)) cache.set(key, sharp(Buffer.from(makeSvg(type, code))).png({compressionLevel:9}).toBuffer());
  return cache.get(key);
}
async function getCoverArt(name) {
  const map = {welcome:['profile_decoration','WELCOME'],catalog:['profile_decoration','CATALOG'],numbers:['anonymous_number','NUMBERS'],stars:['stars','STARS'],verify:['profile_decoration','VERIFY_CATEGORY'],rules:['profile_decoration','RULES'],promo:['profile_decoration','PROMO']};
  const item = map[name];
  if (!item) throw new Error('Unknown Veygram cover artwork');
  return getProductArt(item[0],item[1]);
}
module.exports = { getProductArt, getCoverArt };
