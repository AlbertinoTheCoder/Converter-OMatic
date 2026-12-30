const morse = Object.fromEntries([...('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')].map((letter, i) => [
  letter, '.- -... -.-. -.. . ..-. --. .... .. .--- -.- .-.. -- -. --- .--. --.- .-. ... - ..- ...- .-- -..- -.-- --.. ----- .---- ..--- ...-- ....- ..... -.... --... ---.. ----.'.split(' ')[i],
]));
Object.assign(morse, {
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--',
  '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...',
  ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-',
  '"': '.-..-.', '$': '...-..-', '@': '.--.-.',
});
const letters = Object.fromEntries(Object.entries(morse).map(([letter, code]) => [code, letter]));
const asciiSpace = /[\t\n\f\r ]/g;
const utf8 = new TextEncoder();
const readUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function decodeUtf8(bytes) {
  try { return readUtf8.decode(bytes); }
  catch { throw new Error('the decoded bytes are not valid utf-8 text.'); }
}

function morseCode(text, encode) {
  if (encode) return text.trim().split(/\s+/).map(word => [...word].map(letter => {
    const code = morse[letter.toUpperCase()];
    if (!code) throw new Error('morse does not support ' + JSON.stringify(letter) + '. use a–z, digits or common punctuation.');
    return code;
  }).join(' ')).join(' / ');
  const code = text.trim().replace(/[·•]/g, '.').replace(/[−–—]/g, '-');
  return code.split(/\s*\/\s*| {2,}|\t+/).map(word => word.split(/\s+/).map(signal => {
    if (!letters[signal]) throw new Error('unknown morse symbol: ' + JSON.stringify(signal));
    return letters[signal];
  }).join('')).join(' ');
}

function base64(text, encode) {
  if (encode) {
    const bytes = utf8.encode(text);
    const parts = [];
    for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    return btoa(parts.join(''));
  }
  const compact = text.replace(asciiSpace, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1 ||
      (compact.includes('=') && compact.length % 4 !== 0)) throw new Error('enter valid base64 text.');
  let bytes;
  try { bytes = atob(compact); } catch { throw new Error('enter valid base64 text.'); }
  if (btoa(bytes).replace(/=+$/, '') !== compact.replace(/=+$/, '')) throw new Error('enter valid base64 text.');
  return decodeUtf8(Uint8Array.from(bytes, c => c.charCodeAt(0)));
}

function byteCode(text, encode, bit) {
  const size = bit ? 8 : 2;
  const radix = bit ? 2 : 16;
  if (encode) return Array.from(utf8.encode(text), n => n.toString(radix).padStart(size, '0')).join(' ');
  const pattern = bit ? /^(?:[01]{8})+$/ : /^(?:[0-9a-f]{2})+$/i;
  const words = text.trim().split(/\s+/);
  if (!words.every(word => pattern.test(word))) {
    throw new Error(bit ? 'binary needs complete 8-bit bytes.' : 'hexadecimal needs complete two-digit bytes.');
  }
  const compact = words.join('');
  const bytes = new Uint8Array(compact.length / size);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(compact.slice(i * size, i * size + size), radix);
  return decodeUtf8(bytes);
}

export function translateCode(format, direction, text) {
  if (direction !== 'encode' && direction !== 'decode') throw new Error('choose a conversion direction.');
  const encode = direction === 'encode';
  if (!text || (!encode && !text.trim() && !['rot13', 'atbash', 'url'].includes(format))) return '';
  switch (format) {
    case 'morse': return morseCode(text, encode);
    case 'base64': return base64(text, encode);
    case 'binary': return byteCode(text, encode, true);
    case 'hex': return byteCode(text, encode, false);
    case 'url':
      try { return encode ? encodeURIComponent(text) : decodeURIComponent(text); }
      catch { throw new Error(encode ? 'the input contains invalid unicode.' : 'enter valid url-encoded utf-8 text.'); }
    case 'rot13':
    case 'atbash': return text.replace(/[a-z]/gi, letter => {
      const code = letter.charCodeAt(0), start = code < 97 ? 65 : 97;
      return String.fromCharCode(start + (format === 'rot13' ? (code - start + 13) % 26 : 25 - (code - start)));
    });
    default: throw new Error('choose a code format.');
  }
}