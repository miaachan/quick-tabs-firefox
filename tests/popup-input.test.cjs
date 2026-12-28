'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const source = name => readFileSync(join(__dirname, '../firefox_build', name + '.js'), 'utf8');
const ctx = vm.createContext({ URL });
vm.runInContext(source('config'), ctx);

test('explicit HTTP(S) addresses open without forwarding unmatched search text', () => {
  for (const text of ['https://recipes.example/a?sort=asc&view=list', 'http://localhost:8080/a#b']) {
    assert.equal(ctx.typedAddress(' ' + text + ' '), text);
  }
  for (const text of ['tabs', 'two words', 'recipes.example', '/dupes github.com', 'https://',
    'https://host/hello world', 'javascript:void(0)', 'https://user@host/', 'https://[invalid']) {
    assert.equal(ctx.typedAddress(text), undefined);
  }
});

test('popup shortcuts match legacy settings and keyboard event names', () => {
  for (const [key, pattern] of Object.entries({
    ArrowUp: 'up', ArrowDown: 'down', Escape: 'esc', Enter: 'return', Tab: 'tab',
    Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', Delete: 'del'
  })) assert.equal(ctx.shortcutPattern({ key }), pattern);
  assert.equal(ctx.shortcutPattern({ key: 'Tab', shiftKey: true }), 'shift_tab');
  assert.equal(ctx.shortcutPattern({ key: 'Enter', ctrlKey: true }), 'ctrl_return');
  const saved = new ctx.ShortcutKey({ key: 'D', alt: true, shift: true, meta: true });
  assert.equal(ctx.shortcutPattern({ key: 'D', shiftKey: true, altKey: true, metaKey: true }), saved.pattern());
});

test('untrusted titles stay text, including markup and character references', () => {
  const node = () => ({ parts: [], append(value) { this.parts.push(value); } });
  const view = vm.createContext({ document: { createElement(tag) { assert.equal(tag, 'b'); return node(); } } });
  vm.runInContext(source('popup-view'), view);
  const title = node();
  const untrusted = '" <img src="https://invalid.example/"> &amp; ';
  view.appendMatches(title, untrusted + '\vselected\b end');
  assert.equal(title.parts[0], untrusted);
  assert.deepEqual(title.parts[1].parts, ['selected']);
  assert.equal(title.parts[2], ' end');
});
