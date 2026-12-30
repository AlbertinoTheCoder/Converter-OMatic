import { translateCode } from './code-translator-core.mjs';

const $ = id => document.getElementById('code-' + id);
const format = $('format'), direction = $('direction'), input = $('input'), output = $('output');
const status = $('status'), copy = $('copy'), swap = $('swap');
const examples = {
  morse: 'space between letters, / between words. decoded letters are uppercase.',
  base64: 'encodes utf-8 text, including accents and emoji.',
  binary: 'uses 8 bits per byte of utf-8 text.',
  hex: 'uses two hexadecimal digits per byte of utf-8 text.',
  url: 'percent-encodes text for use inside a url.',
  rot13: 'rotates a–z by 13 letters. use the same operation to decode.',
  atbash: 'mirrors a–z: a becomes z, b becomes y. use the same operation to decode.',
};

function update() {
  const label = format.selectedOptions[0].textContent;
  const encoding = direction.value === 'encode';
  $('input-label').textContent = encoding ? 'plain text' : label;
  $('output-label').textContent = encoding ? label : 'plain text';
  $('hint').textContent = examples[format.value];
  input.removeAttribute('aria-invalid');
  status.textContent = '';
  try { output.value = translateCode(format.value, direction.value, input.value); }
  catch (error) {
    output.value = '';
    input.setAttribute('aria-invalid', 'true');
    status.textContent = error.message;
  }
  copy.disabled = output.value === '';
}
format.addEventListener('change', update);
direction.addEventListener('change', update);
input.addEventListener('input', update);
swap.addEventListener('click', () => {
  const converted = output.value;
  direction.value = direction.value === 'encode' ? 'decode' : 'encode';
  if (converted || input.getAttribute('aria-invalid') !== 'true') input.value = converted;
  update();
  input.focus();
});
$('clear').addEventListener('click', () => { input.value = ''; update(); input.focus(); });
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(output.value);
    status.textContent = 'copied.';
  } catch {
    output.focus();
    output.select();
    status.textContent = 'selected. press ctrl+c or command+c to copy.';
  }
});
update();