'use strict';
const sharp = require('sharp');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const cache = new Map();

function makeSvg(type, code) {
  const k = String(code || '').toUpperCase();
  const isCheck = k === 'CHECK' || k.includes('VERIFY');
  const isFake = k === 'FAKE';
  const isScam = k === 'SCAM' || k === 'SKAM';
  const isNumber = type === 'anonymous_number';
  const isStars = type === 'stars';
  const isWelcome = k === 'WELCOME';
  const isCatalog = k === 'CATALOG';
  const accent = isCheck ? '#66E0C2' : isFake ? '#FF647D' : isScam ? '#FF8A58' : isNumber ? '#8EA9FF' : isStars ? '#FFD77A' : '#9AABFF';
  const accent2 = isCheck ? '#477BFF' : isFake ? '#A14EFF' : isScam ? '#E23D66' : isNumber ? '#43D5D0' : isStars ? '#F29A38' : '#4C63D8';
  const eyebrow = isWelcome ? 'YOUR MESSENGER' : isCatalog ? 'THE VEYGRAM STORE' : isNumber ? 'PRIVATE IDENTITY' : isStars ? 'DIGITAL CURRENCY' : 'PROFILE COLLECTION';
  const heading = isWelcome ? 'YOUR SPACE' : isCatalog ? 'THE STORE' : isNumber ? 'ANONYMOUS NUMBER' : isStars ? 'VEYGRAM STARS' : isCheck ? 'VERIFICATION' : isFake ? 'FAKE' : isScam ? 'SCAM' : 'PROFILE EDITION';
  const sub = isWelcome ? 'One account. Your own world.' : isCatalog ? 'Find something that feels like yours' : isNumber ? 'A collectible identity for your profile' : isStars ? 'A brighter way to enjoy Veygram' : isCheck ? 'Verified profile edition' : isFake ? 'A bold statement for your profile' : isScam ? 'A distinctive profile label' : 'Make your profile unmistakable';
  let hero = '';
  if (isWelcome || isCatalog) {
    hero = isWelcome ? `<circle cx="870" cy="326" r="205" fill="url(#halo)" opacity=".55"/><circle cx="870" cy="326" r="154" fill="#111A34" stroke="${accent}" stroke-opacity=".7" stroke-width="3"/><circle cx="870" cy="326" r="132" fill="url(#plate)" stroke="#FFFFFF" stroke-opacity=".45" stroke-width="2"/><path d="M790 255 L870 402 L950 255" fill="none" stroke="#FFFFFF" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>` : `<circle cx="870" cy="326" r="205" fill="url(#halo)" opacity=".5"/><g transform="translate(670 155)"><rect x="0" y="0" width="170" height="170" rx="32" fill="url(#gold)" stroke="#FFFFFF" stroke-opacity=".45" stroke-width="3"/><path d="M85 34 L105 78 L153 82 L116 113 L128 160 L85 133 L42 160 L54 113 L17 82 L65 78Z" fill="#FFF8DE"/><rect x="190" y="100" width="170" height="170" rx="32" fill="#13213C" stroke="${accent}" stroke-width="3"/><path d="M220 130 H330 V240 H220Z" fill="none" stroke="#FFFFFF" stroke-width="8"/><path d="M244 186 L268 210 L310 160" fill="none" stroke="${accent}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/><rect x="-18" y="195" width="170" height="170" rx="32" fill="#14203B" stroke="${accent2}" stroke-width="3"/><text x="67" y="300" text-anchor="middle" fill="#FFFFFF" font-size="54" font-weight="800">+888</text></g>`;
  } else if (isNumber) {
    const digits = k.includes('7') ? '7 DIGITS' : '4 DIGITS';
    hero = `
      <ellipse cx="872" cy="514" rx="245" ry="34" fill="#020615" opacity=".58" filter="url(#shadow)"/>
      <g transform="translate(650 178)">
        <path d="M28 34 Q28 8 56 8 H394 Q422 8 422 36 V292 Q422 320 394 320 H56 Q28 320 28 292Z" fill="#050A18" stroke="#C9D8FF" stroke-opacity=".58" stroke-width="2"/>
        <path d="M42 42 Q42 24 62 24 H388 Q408 24 408 44 V280 Q408 302 386 302 H64 Q42 302 42 280Z" fill="url(#metal)"/>
        <path d="M56 52 H394" stroke="#FFF" stroke-opacity=".65" stroke-width="2"/>
        <text x="225" y="106" text-anchor="middle" fill="#E8F0FF" font-size="21" font-weight="700" letter-spacing="8">VEYGRAM</text>
        <text x="225" y="211" text-anchor="middle" fill="#FFFFFF" font-size="92" font-weight="800" letter-spacing="-3">+888</text>
        <text x="225" y="256" text-anchor="middle" fill="#D9E5FF" font-size="17" font-weight="700" letter-spacing="7">${digits}</text>
        <path d="M78 278 H372" stroke="#FFF" stroke-opacity=".18"/>
      </g>
      <g fill="#DDE8FF" opacity=".75"><circle cx="684" cy="198" r="3"/><circle cx="1038" cy="198" r="3"/><circle cx="684" cy="478" r="3"/><circle cx="1038" cy="478" r="3"/></g>`;
  } else if (isStars) {
    hero = `
      <ellipse cx="870" cy="520" rx="220" ry="32" fill="#020615" opacity=".55" filter="url(#shadow)"/>
      <circle cx="870" cy="325" r="190" fill="url(#halo)" opacity=".55"/>
      <circle cx="870" cy="325" r="154" fill="#24172D" stroke="#FFE5A5" stroke-opacity=".55" stroke-width="2"/>
      <circle cx="870" cy="325" r="137" fill="url(#gold)" stroke="#FFF4D1" stroke-width="3"/>
      <path d="M870 190 L904 278 L999 282 L925 342 L949 438 L870 385 L791 438 L815 342 L741 282 L836 278Z" fill="#FFF5D5" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round"/>
      <path d="M870 190 L870 385 L791 438 L815 342 L741 282 L836 278Z" fill="#FFF" opacity=".16"/>
      <circle cx="870" cy="325" r="174" fill="none" stroke="#FFF2C8" stroke-opacity=".55" stroke-width="2" stroke-dasharray="2 12"/>
      <g fill="#FFF1C7"><path d="M1090 220l8 20 20 8-20 8-8 20-8-20-20-8 20-8z"/><path d="M690 430l6 15 15 6-15 6-6 15-6-15-15-6 15-6z"/></g>`;
  } else {
    const word = isCheck ? '✓' : isFake ? 'FAKE' : isScam ? 'SCAM' : 'VEYGRAM';
    const stamp = isCheck ? 'VERIFIED PROFILE' : isFake ? 'PROFILE LABEL' : 'PROFILE LABEL';
    hero = `
      <ellipse cx="870" cy="520" rx="225" ry="32" fill="#020615" opacity=".58" filter="url(#shadow)"/>
      <circle cx="870" cy="326" r="190" fill="url(#halo)" opacity=".58"/>
      <g transform="rotate(-8 870 326)">
        <path d="M710 224 Q710 196 740 196 H1000 Q1030 196 1030 226 V425 Q1030 455 1000 455 H740 Q710 455 710 425Z" fill="#080D20" stroke="#FFF" stroke-opacity=".45" stroke-width="2"/>
        <path d="M724 238 Q724 212 750 212 H990 Q1016 212 1016 238 V411 Q1016 439 988 439 H752 Q724 439 724 411Z" fill="url(#plate)" stroke="${accent}" stroke-width="3"/>
        <path d="M744 258 H996" stroke="#FFF" stroke-opacity=".28" stroke-width="2"/>
        <text x="870" y="${isCheck ? 355 : 354}" text-anchor="middle" fill="#FFF" font-size="${isCheck ? 142 : 76}" font-weight="900" letter-spacing="${isCheck ? 0 : 7}" font-family="Arial,sans-serif">${word}</text>
        <text x="870" y="398" text-anchor="middle" fill="#F5F7FF" opacity=".75" font-size="14" font-weight="700" letter-spacing="5">${stamp}</text>
        <path d="M754 420 H986" stroke="#FFF" stroke-opacity=".18"/>
      </g>
      <circle cx="870" cy="326" r="218" fill="none" stroke="#FFF" stroke-opacity=".18" stroke-width="2" stroke-dasharray="3 12"/>
      <g fill="${accent}"><circle cx="680" cy="190" r="4"/><circle cx="1060" cy="470" r="5"/><circle cx="1040" cy="180" r="3"/></g>`;
  }
  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#070B18"/><stop offset=".52" stop-color="#111A34"/><stop offset="1" stop-color="#080D1C"/></linearGradient>
      <linearGradient id="plate" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${accent}" stop-opacity=".96"/><stop offset=".48" stop-color="#26365B"/><stop offset="1" stop-color="${accent2}" stop-opacity=".96"/></linearGradient>
      <linearGradient id="metal" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#EFF4FF"/><stop offset=".16" stop-color="#8798B9"/><stop offset=".48" stop-color="#354664"/><stop offset=".78" stop-color="#A8B9D7"/><stop offset="1" stop-color="#53627D"/></linearGradient>
      <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#FFF8D9"/><stop offset=".38" stop-color="#FFD56C"/><stop offset=".72" stop-color="#D98A31"/><stop offset="1" stop-color="#FFF0B7"/></linearGradient>
      <radialGradient id="halo"><stop stop-color="${accent}" stop-opacity=".8"/><stop offset="1" stop-color="${accent2}" stop-opacity="0"/></radialGradient>
      <filter id="blur"><feGaussianBlur stdDeviation="42"/></filter>
      <filter id="shadow" x="-30%" y="-50%" width="160%" height="200%"><feGaussianBlur stdDeviation="18"/></filter>
      <pattern id="grid" width="56" height="56" patternUnits="userSpaceOnUse"><path d="M56 0H0V56" fill="none" stroke="#DCE6FF" stroke-opacity=".045" stroke-width="1"/></pattern>
    </defs>
    <rect width="1200" height="675" fill="url(#bg)"/>
    <rect width="1200" height="675" fill="url(#grid)"/>
    <circle cx="900" cy="325" r="350" fill="url(#halo)" opacity=".38" filter="url(#blur)"/>
    <path d="M0 560 C240 500 350 640 600 570 S980 500 1200 570" fill="none" stroke="${accent}" stroke-opacity=".12" stroke-width="2"/>
    <path d="M0 580 C260 520 360 660 620 590 S990 520 1200 590" fill="none" stroke="#FFF" stroke-opacity=".06" stroke-width="1"/>
    <rect x="64" y="62" width="5" height="548" rx="2.5" fill="${accent}"/>
    <text x="100" y="102" fill="#F6F8FF" font-size="25" font-weight="800" letter-spacing="7">VEYGRAM</text>
    <text x="100" y="205" fill="${accent}" font-size="16" font-weight="800" letter-spacing="5">${eyebrow}</text>
    <text x="96" y="285" fill="#FFFFFF" font-size="${isNumber ? 43 : 48}" font-weight="800" letter-spacing="1">${heading}</text>
    <text x="100" y="330" fill="#B8C3DA" font-size="20">${esc(sub)}</text>
    <path d="M100 385 H450" stroke="#FFF" stroke-opacity=".2"/>
    <text x="100" y="426" fill="#8998B7" font-size="13" font-weight="700" letter-spacing="4">THE VEYGRAM COLLECTION</text>
    <text x="100" y="570" fill="#657493" font-size="12" font-weight="700" letter-spacing="3">EXCLUSIVE DIGITAL GOODS</text>
    <circle cx="1110" cy="96" r="4" fill="${accent}"/><circle cx="1128" cy="96" r="4" fill="${accent2}"/>
    ${hero}
  </svg>`;
}

async function getProductArt(type, code) {
  if (!['anonymous_number','profile_decoration','stars'].includes(type)) throw new Error('Unknown Veygram product artwork');
  const key = type + ':' + String(code);
  if (!cache.has(key)) cache.set(key, sharp(Buffer.from(makeSvg(type, code))).png({compressionLevel:9}).toBuffer());
  return cache.get(key);
}
async function getCoverArt(name) {
  const map = {welcome:['profile_decoration','WELCOME'],catalog:['profile_decoration','CATALOG'],numbers:['anonymous_number','4'],stars:['stars','STARS'],verify:['profile_decoration','CHECK']};
  const item = map[name];
  if (!item) throw new Error('Unknown Veygram cover artwork');
  return getProductArt(item[0],item[1]);
}
module.exports = { getProductArt, getCoverArt };
