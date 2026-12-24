'use strict';
const sharp = require('sharp');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const cache = new Map();

function makeSvg(type, code) {
  const k = String(code || '').toUpperCase();
  const check = k === 'CHECK' || k.includes('VERIFY');
  const fake = k === 'FAKE', skam = k === 'SKAM' || k === 'SCAM';
  const number = type === 'anonymous_number', stars = type === 'stars';
  const c1 = check ? '#35D6B0' : fake ? '#FF5B75' : skam ? '#FF7AC8' : number ? '#54C8FF' : stars ? '#FFC86B' : '#8290FF';
  const c2 = check ? '#557BFF' : fake ? '#8E3BFF' : skam ? '#5B4BFF' : number ? '#6D70FF' : stars ? '#A66BFF' : '#43D7C2';
  const title = check ? 'VERIFIED' : fake ? 'FAKE' : skam ? 'SKAM' : number ? 'COLLECTIBLE NUMBER' : stars ? 'VEYGRAM STARS' : 'PROFILE EDITION';
  const sub = check ? 'A signature detail for your profile' : fake ? 'A bold profile statement' : skam ? 'A distinctive profile statement' : number ? 'Your personal Veygram identity' : stars ? 'More possibilities inside Veygram' : 'Make your profile unmistakable';
  let hero;
  if (number) {
    const digits = k.includes('7') ? '7 DIGITS' : '4 DIGITS';
    hero = '<rect x="650" y="185" width="430" height="300" rx="38" fill="#FFF" fill-opacity=".08" stroke="#FFF" stroke-opacity=".22"/><rect x="674" y="209" width="382" height="252" rx="28" fill="url(#glass)"/><text x="865" y="300" text-anchor="middle" font-size="35" letter-spacing="9" fill="#D5E8FF" font-weight="600">VEYGRAM</text><text x="865" y="390" text-anchor="middle" font-size="82" fill="#FFF" font-weight="800">+888</text><text x="865" y="430" text-anchor="middle" font-size="19" letter-spacing="5" fill="#D5E8FF">' + digits + '</text>';
  } else if (stars) {
    hero = '<circle cx="865" cy="330" r="172" fill="url(#orb)" opacity=".3"/><path d="M865 155 L910 272 L1036 281 L939 361 L969 486 L865 420 L761 486 L791 361 L694 281 L820 272 Z" fill="url(#gold)" stroke="#FFF0C5" stroke-width="5"/><circle cx="865" cy="330" r="205" fill="none" stroke="#FFF" stroke-opacity=".24" stroke-width="2"/>';
  } else if (check) {
    hero = '<circle cx="865" cy="330" r="190" fill="url(#orb)" opacity=".3"/><path d="M865 145 L1012 203 L990 375 Q960 470 865 520 Q770 470 740 375 L718 203 Z" fill="url(#glass)" stroke="#B9FFE9" stroke-width="5"/><path d="M790 329 L840 380 L947 265" fill="none" stroke="#FFF" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"/><circle cx="865" cy="330" r="222" fill="none" stroke="#FFF" stroke-opacity=".22" stroke-width="2"/>';
  } else {
    const label = fake ? 'FAKE' : skam ? 'SKAM' : 'VEYGRAM';
    hero = '<circle cx="865" cy="330" r="190" fill="url(#orb)" opacity=".3"/><g transform="rotate(' + (fake ? '-8' : '7') + ' 865 330)"><rect x="650" y="250" width="430" height="170" rx="28" fill="#10152D" stroke="#FFF" stroke-opacity=".36" stroke-width="3"/><rect x="666" y="266" width="398" height="138" rx="20" fill="url(#glass)"/><text x="865" y="365" text-anchor="middle" font-size="' + (label.length > 5 ? '54' : '78') + '" font-weight="900" letter-spacing="5" fill="#FFF">' + label + '</text></g><circle cx="865" cy="330" r="222" fill="none" stroke="#FFF" stroke-opacity=".22" stroke-width="2"/>';
  }
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675"><defs>',
    '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#080D20"/><stop offset=".58" stop-color="#151B3B"/><stop offset="1" stop-color="#090E20"/></linearGradient>',
    '<linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop stop-color="' + c1 + '" stop-opacity=".9"/><stop offset="1" stop-color="' + c2 + '" stop-opacity=".65"/></linearGradient>',
    '<linearGradient id="gold"><stop stop-color="#FFF1B6"/><stop offset=".5" stop-color="#FFC65D"/><stop offset="1" stop-color="#E68B32"/></linearGradient>',
    '<radialGradient id="orb"><stop stop-color="' + c1 + '"/><stop offset="1" stop-color="' + c2 + '" stop-opacity="0"/></radialGradient>',
    '<filter id="blur"><feGaussianBlur stdDeviation="28"/></filter></defs>',
    '<rect width="1200" height="675" fill="url(#bg)"/><circle cx="920" cy="315" r="320" fill="url(#orb)" opacity=".4" filter="url(#blur)"/>',
    '<g stroke="#FFF" stroke-opacity=".045"><path d="M0 110H1200M0 220H1200M0 330H1200M0 440H1200M0 550H1200"/><path d="M120 0V675M240 0V675M360 0V675M480 0V675M600 0V675M720 0V675M840 0V675M960 0V675M1080 0V675"/></g>',
    '<rect x="64" y="62" width="6" height="550" rx="3" fill="' + c1 + '"/><text x="100" y="106" fill="#FFF" font-size="27" font-weight="800" letter-spacing="5">VEYGRAM</text>',
    '<text x="100" y="207" fill="' + c1 + '" font-size="17" font-weight="700" letter-spacing="5">' + title + '</text>',
    '<text x="96" y="292" fill="#FFF" font-size="49" font-weight="800">' + (number ? '+888' : check ? 'BLUE CHECK' : fake ? 'FAKE MARK' : skam ? 'SKAM MARK' : stars ? 'STAR POWER' : 'PROFILE') + '</text>',
    '<text x="100" y="340" fill="#C0C9E2" font-size="21">' + esc(sub) + '</text><path d="M100 400H490" stroke="#FFF" stroke-opacity=".2"/>',
    '<text x="100" y="443" fill="#8996B8" font-size="15" font-weight="600" letter-spacing="3">A VEYGRAM ORIGINAL</text><text x="100" y="575" fill="#7D89A9" font-size="14" letter-spacing="3">PRIVATE / PERSONAL / YOURS</text>',
    hero, '<circle cx="1090" cy="118" r="5" fill="' + c1 + '"/><circle cx="1110" cy="118" r="5" fill="' + c2 + '"/></svg>'
  ].join('');
}
async function getProductArt(type, code) {
  if (!['anonymous_number','profile_decoration','stars'].includes(type)) throw new Error('Unknown Veygram product artwork');
  const key = type + ':' + String(code);
  if (!cache.has(key)) cache.set(key, sharp(Buffer.from(makeSvg(type, code))).png({compressionLevel:9}).toBuffer());
  return cache.get(key);
}
module.exports = { getProductArt };
