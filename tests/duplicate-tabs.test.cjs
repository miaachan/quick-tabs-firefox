'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = readFileSync(path.join(__dirname, '../firefox_build/duplicate-tabs.js'), 'utf8');
const DuplicateTabs = vm.runInNewContext(`${script}\nDuplicateTabs;`);

const url = 'https://example.com/article';

function tab(id, fields = {}) {
  return Object.freeze({ id, url, incognito: false, cookieStoreId: 'firefox-default', ...fields });
}

function review(groups) {
  return Array.from(groups, ({ key, keep, copies }) => ({
    key,
    keepIds: Array.from(keep, tab => tab.id),
    copyIds: Array.from(copies, tab => tab.id),
  }));
}

test('groups only exact HTTP(S) URLs within each privacy mode and container', () => {
  const separate = [
    { url: `${url}#section` },
    { url: `${url}?tag=1&tag=2` },
    { url: `${url}?tag=2&tag=1` },
    { url: `${url}/` },
    { url: 'https://example.com/Article' },
    { url: 'https://example.com/%61rticle' },
    { url: 'http://example.com/article' },
    { incognito: true },
    { cookieStoreId: 'firefox-container-1' },
    { cookieStoreId: 'firefox-container-2' },
  ];
  const excluded = ['', undefined, 'about:newtab', 'file:///tmp/article', 'https://'];
  const tabs = [
    tab(1),
    ...separate.map((fields, index) => tab(index + 2, fields)),
    ...excluded.flatMap((url, index) => [tab(20 + index, { url }), tab(30 + index, { url })]),
    tab(11_000),
    tab(11_001, separate[7]),
    tab(11_002, separate[8]),
  ];

  const groups = review(DuplicateTabs.find(tabs));
  assert.equal(new Set(groups.map(group => group.key)).size, 3);
  assert.deepEqual(groups.map(group => [group.keepIds, group.copyIds]), [
    [[1], [11_000]],
    [[9], [11_001]],
    [[10], [11_002]],
  ]);
});

test('keeps most recent tabs when unprotected and preserves input order for ties and copies', () => {
  const secondUrl = `${url}/second`;
  const tabs = Object.freeze([
    tab(1, { lastAccessed: 3 }),
    tab(2, { url: secondUrl, lastAccessed: 0 }),
    tab(3, { lastAccessed: 4 }),
    tab(4, { url: secondUrl }),
    tab(5, { lastAccessed: 4 }),
    tab(6, { lastAccessed: 2 }),
  ]);

  const groups = DuplicateTabs.find(tabs);
  assert.equal(groups[0].keep[0], tabs[2]);
  assert.deepEqual(review(groups).map(group => [group.keepIds, group.copyIds]), [
    [[3], [1, 5, 6]],
    [[2], [4]],
  ]);
});

test('keeps every pinned, audible, or active tab across windows', () => {
  const allProtectedUrl = `${url}/protected`;
  const tabs = [
    tab(1, { lastAccessed: 999, windowId: 10 }),
    tab(2, { active: true, windowId: 20 }),
    tab(3, { pinned: true, windowId: 10 }),
    tab(4, { audible: true, windowId: 20 }),
    tab(5, { active: true, windowId: 10 }),
    tab(6, { active: true, windowId: 10, url: allProtectedUrl }),
    tab(7, { audible: true, windowId: 20, url: allProtectedUrl }),
  ];

  const groups = review(DuplicateTabs.find(tabs));
  assert.deepEqual(groups.map(group => [group.keepIds, group.copyIds]), [
    [[2, 3, 4, 5], [1]],
    [[6, 7], []],
  ]);
});

test('closes only reviewed copies whose identity and unprotected status still match', () => {
  const reviewed = review(DuplicateTabs.find([
    tab(1, { active: true, windowId: 10 }),
    ...Array.from({ length: 9 }, (_, index) => tab(index + 2)),
  ]));
  const freshTabs = [
    tab(1, { active: true, windowId: 10 }),
    tab(10),
    tab(2),
    tab(3, { url: `${url}#changed` }),
    tab(4, { cookieStoreId: 'firefox-container-1' }),
    tab(5, { incognito: true }),
    tab(6, { pinned: true }),
    tab(7, { active: true, windowId: 20 }),
    tab(8, { audible: true }),
    tab(11),
  ];

  assert.deepEqual(Array.from(DuplicateTabs.closeIds(reviewed, freshTabs)), [2, 10]);
});

test('requires at least one reviewed keeper to remain in the exact group', () => {
  const secondUrl = `${url}/second`;
  const reviewed = review(DuplicateTabs.find([
    tab(1, { active: true }),
    tab(2, { pinned: true }),
    tab(3),
    tab(4, { url: secondUrl, pinned: true }),
    tab(5, { url: secondUrl, audible: true }),
    tab(6, { url: secondUrl }),
  ]));
  const freshTabs = [
    tab(2, { pinned: true, cookieStoreId: 'firefox-container-1' }),
    tab(3, { lastAccessed: 10 }),
    tab(5, { url: secondUrl }),
    tab(6, { url: secondUrl, lastAccessed: 20 }),
    tab(7, { active: true }),
  ];

  assert.deepEqual(Array.from(DuplicateTabs.closeIds(reviewed, freshTabs)), [6]);
});

function toolbarMenu() {
  const listeners = {};
  const event = name => ({ addListener(fn) {
    listeners[name] = (info, source = { incognito: false }) => fn(info, source);
  } });
  const unused = { addListener() {} };
  const removed = [];
  let item;
  const browser = {
    runtime: { onInstalled: event('install') },
    menus: {
      onShown: event('show'), onClicked: event('click'), onHidden: event('hide'),
      create(props) { item = props; },
      async update(id, props) {
        assert.equal(id, item.id);
        listeners.updates++;
        Object.assign(item, props);
      },
      async refresh() { listeners.visible = { ...item }; }
    },
    tabs: {
      async query(filter) {
        assert.deepEqual(Object.keys(filter), []);
        return listeners.tabs;
      },
      async remove(ids) { removed.push(Array.from(ids)); }
    }
  };
  const chrome = {
    alarms: { onAlarm: unused },
    bookmarks: { onCreated: unused, onRemoved: unused, onChanged: unused, onMoved: unused, getTree() {} },
    commands: { onCommand: unused },
    runtime: { onConnect: unused, onMessage: unused },
    tabs: { onCreated: unused, onRemoved: unused, onUpdated: unused, onActivated: unused, onReplaced: unused },
    windows: { onFocusChanged: unused }
  };
  const background = readFileSync(path.join(__dirname, '../firefox_build/background.js'), 'utf8');
  vm.runInNewContext(background, {
    DuplicateTabs, browser, chrome, self: {}, setInterval() {}, Utils: { debounce() {} }
  });
  listeners.install();
  return Object.assign(listeners, { item, removed, updates: 0, info: { menuIds: [item.id] } });
}

test('only the toolbar action shows the closable count, with singular and disabled states', async () => {
  const menu = toolbarMenu();
  assert.deepEqual(Array.from(menu.item.contexts), ['action']);
  assert.equal(menu.item.title, 'Close Duplicate Tabs');
  menu.tabs = [tab(1, { active: true }), tab(2, { pinned: true }), tab(3, { audible: true })];
  await menu.show({ menuIds: [] });
  assert.equal(menu.visible, undefined);
  await menu.show(menu.info);
  assert.equal(menu.visible.title, 'Close 0 Duplicate Tabs');
  assert.equal(menu.visible.enabled, false);
  await menu.hide();

  menu.tabs.push(tab(4, { windowId: 2 }));
  await menu.show(menu.info);
  assert.equal(menu.visible.title, 'Close 1 Duplicate Tab');
  assert.equal(menu.visible.enabled, true);
  await menu.hide();
  assert.equal(menu.item.title, 'Close Duplicate Tabs');
});

test('a toolbar click revalidates only the shown copies and closes them once', async () => {
  const menu = toolbarMenu();
  const keeper = tab(1, { active: true });
  const second = { url: url + '/second' };
  menu.tabs = [keeper, tab(2), tab(3), tab(4), tab(5), tab(6), tab(7), tab(8, second), tab(9, second)];
  await menu.show(menu.info);
  assert.equal(menu.visible.title, 'Close 7 Duplicate Tabs');

  menu.tabs = [
    keeper, tab(2), tab(3, second), tab(4, { pinned: true }), tab(5, { active: true }),
    tab(6, { audible: true }), tab(7), tab(9, second), tab(10), tab(11, second)
  ];
  const click = { menuItemId: menu.item.id };
  await menu.click({ menuItemId: 'other' });
  const closing = menu.click(click);
  await menu.hide();
  await closing;
  assert.deepEqual(menu.removed, [[2, 7]]);
});

test('a late scan from a dismissed menu cannot replace the next menu review', async () => {
  const menu = toolbarMenu();
  const delayed = Promise.withResolvers();
  menu.tabs = delayed.promise;
  const oldScan = menu.show(menu.info);
  await menu.hide();
  menu.tabs = [tab(1), tab(2)];
  await menu.show(menu.info);
  delayed.resolve([tab(1), tab(3), tab(4)]);
  await oldScan;
  assert.equal(menu.visible.title, 'Close 1 Duplicate Tab');
  menu.tabs.push(tab(3), tab(4));
  await menu.click({ menuItemId: menu.item.id });
  assert.deepEqual(menu.removed, [[2]]);
});

test('toolbar limits counts and closes by privacy mode without storing private menu properties', async () => {
  const menu = toolbarMenu();
  const priv = { incognito: true };
  menu.tabs = [
    tab(1), tab(2), tab(3, priv), tab(4, priv), tab(5, priv),
    tab(6, { ...priv, cookieStoreId: 'other' })
  ];
  await menu.show(menu.info);
  assert.equal(menu.visible.title, 'Close 1 Duplicate Tab');
  await menu.click({ menuItemId: menu.item.id });
  assert.deepEqual(menu.removed, [[2]]);
  await menu.hide();
  const updates = menu.updates;
  await menu.show(menu.info, priv);
  await menu.click({ menuItemId: menu.item.id });
  assert.equal(menu.removed.length, 1);
  menu.tabs[4] = tab(5, { ...priv, pinned: true });
  await menu.click({ menuItemId: menu.item.id }, priv);
  assert.deepEqual(menu.removed, [[2], [4]]);
  await menu.hide();
  menu.tabs = [tab(1), tab(2), tab(3, priv)];
  await menu.show(menu.info, priv);
  await menu.click({ menuItemId: menu.item.id }, priv);
  assert.equal(menu.removed.length, 2);
  await menu.hide();
  assert.equal(menu.updates, updates);
});
