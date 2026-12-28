'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');

const source = name => readFileSync(join(__dirname, '../firefox_build', name + '.js'), 'utf8');

test('private activity stays outside normal MRU, alarm, closed list, badge and search storage', async () => {
  const events = {};
  const event = name => ({ addListener(fn) { events[name] = fn; } });
  const ignored = { addListener() {} };
  const timers = new Map();
  const writes = [];
  const local = {
    installed_at: 1, last_searched_str: 'regular query', closed_tabs: '[]',
    tabs_order: ['https://regular.example/'], new_tab_popup: { shift: true, key: 'return' }
  };
  const saved = [];
  const badges = [];
  const switches = [];
  const browser = {
    storage: {
      local: {
        async get(key) {
          if (!key) return { ...local };
          const names = Array.isArray(key) ? key : [key];
          return Object.fromEntries(names.map(k => [k, local[k]]));
        },
        async set(values) { writes.push(values); Object.assign(local, values); }
      },
      session: { set(values) { saved.push(values); } }
    },
    tabs: {
      onCreated: event('create'), onRemoved: event('remove'), onUpdated: event('update'),
      onActivated: event('activate'), onReplaced: ignored, get(id) { switches.push(id); }
    },
    action: { setBadgeText(item) { badges.push(item); }, setBadgeBackgroundColor() {} },
    alarms: { onAlarm: ignored, clear() {}, create() {} },
    windows: { onFocusChanged: ignored },
    commands: { onCommand: event('command') },
    bookmarks: { onCreated: ignored, onRemoved: ignored, onChanged: ignored, onMoved: ignored, getTree() {} },
    menus: { onShown: ignored, onClicked: ignored, onHidden: ignored },
    runtime: { onInstalled: ignored, onConnect: ignored, onMessage: ignored }
  };
  const ctx = vm.createContext({
    browser, chrome: browser, self: {}, setInterval() {},
    setTimeout(fn, delay) { timers.set(fn, delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  });
  for (const file of ['config', 'utils', 'background']) vm.runInContext(source(file), ctx);
  await ctx.Config.init();
  const regular = { id: 10, incognito: false, windowId: 1, title: 'regular', url: local.tabs_order[0] };
  const priv = { id: 40, incognito: true, windowId: 2, title: 'secret', url: 'https://secret.example/' };
  ctx.recordTab(regular);
  ctx.recordTab(priv);
  events.create({ ...regular, id: 11 });
  events.create({ ...priv, id: 41 });
  events.update(41, {}, { ...priv, id: 41, favIconUrl: 'https://secret.example/icon' });
  events.activate({ tabId: 41 });
  events.activate({ tabId: 49 }); // before the tab has been classified
  assert.equal(writes.length, 0);
  assert.deepEqual(Array.from(ctx.getTabs(), t => t.id), [10, 11]);
  assert.equal(badges.findLast(b => !b.windowId).text, '2');
  assert.equal(badges.findLast(b => b.windowId === 2).text, '2');
  events.command('quick-prev-tab', regular);
  events.command('quick-prev-tab', priv);
  assert.deepEqual(switches, [11, 41]);
  events.remove(40);
  events.remove(41);
  assert.equal(ctx.getClosedTabs().length, 0);
  events.activate({ tabId: 11 });
  await Promise.resolve();
  assert.equal(local.pendingTabOrderUpdateId, 11);
  ctx.executeTabOrderUpdate(11);
  events.remove(10);
  events.create({ ...priv, url: regular.url });
  for (const [fn, delay] of timers) if (delay >= 10000) fn();
  assert.equal(JSON.parse(local.closed_tabs)[0].title, 'regular');
  assert.deepEqual(Array.from(local.tabs_order), [regular.url]);
  assert.doesNotMatch(JSON.stringify([writes, saved]), /secret|\b4[019]\b/);
  await ctx.Config.init(true);
  assert.equal(ctx.Config.get('last_searched_str'), undefined);
  assert.equal(ctx.Config.get('tabs_order'), undefined);
  assert.equal(ctx.Config.get('closed_tabs'), undefined);
  assert.equal(ctx.Config.get('new_tab_popup').shift, true);
});
