import test from 'node:test';
import assert from 'node:assert/strict';
import { translateCode } from '../app/code-translator-core.mjs';

const encode = (format, value) => translateCode(format, 'encode', value);
const decode = (format, value) => translateCode(format, 'decode', value);

test('international Morse encodes and decodes letters, digits and punctuation', () => {
  assert.equal(encode('morse', 'SOS 2!'), '... --- ... / ..--- -.-.--');
  assert.equal(decode('morse', '... --- ... / ..--- -.-.--'), 'SOS 2!');
  assert.equal(decode('morse', '··· ––– ···   ..---'), 'SOS 2');
  assert.throws(() => decode('morse', '... ...---...'), /unknown morse/);
  assert.throws(() => encode('morse', 'hi ✨'), /morse does not support/);
});

test('common encodings match known values', () => {
  for (const [format, result] of Object.entries({
    base64: 'SGk=', binary: '01001000 01101001', hex: '48 69',
    url: 'Hi%20%2F', rot13: 'Uv', atbash: 'Sr'
  })) {
    const original = format === 'url' ? 'Hi /' : 'Hi';
    assert.equal(encode(format, original), result);
    assert.equal(decode(format, result), original);
  }
  assert.equal(decode('hex', '4869'), 'Hi');
  assert.equal(decode('binary', '0100100001101001'), 'Hi');
  assert.equal(decode('base64', ' S G k \n'), 'Hi');
});

test('utf-8 formats round-trip accents, emoji, newlines and a leading BOM', () => {
  const value = '\uFEFF caffè 🌙\n日本語 ';
  for (const format of ['base64', 'binary', 'hex', 'url']) {
    assert.equal(decode(format, encode(format, value)), value, format);
  }
});

test('malformed data fails rather than returning misleading text', () => {
  for (const [format, value] of [['base64', 'SGk==='], ['base64', 'SG!k'], ['base64', '/w=='],
    ['binary', '0100110'], ['binary', '0 1001000'], ['hex', '4 8'], ['hex', 'zz'], ['url', '%FF']]) {
    assert.throws(() => decode(format, value), { name: 'Error' }, format + ': ' + value);
  }
});