'use strict';

const AUTO_SEARCH_BOOKMARKS = 'auto_search_bookmarks';
const CLOSE_TAB_POPUP = 'close_tab_popup';
const CLOSED_TABS_SIZE = 'closed_tabs_size';
const CLOSED_TABS = 'closed_tabs';
const CLOSED_TABS_LIST_SAVE = 'closed_tabs_list_save';
const CUSTOM_CSS = 'custom_css';
const DEBOUNCE_DELAY = 'debounce_delay';
const DEBUG = 'debug';
const HISTORY_FILTER = 'history_filter';
const INCLUDE_DEV_TOOLS = 'include_dev_tools';
const INSTALLED_AT = 'installed_at';
const JUMP_TO_LATEST_TAB_ON_CLOSE = 'jumpTo_latestTab_onClose';
const NEW_TAB_POPUP = 'new_tab_popup';
const LAST_SEARCHED_STR = 'last_searched_str';
const MOVE_LEFT_ON_SWITCH = 'move_left_on_switch';
const MOVE_ON_POPUP_SWITCH_ONLY = 'move_on_popup_switch_only'; // fix for #296
const MOVE_ON_SWITCH = 'move_on_switch'; // IMPORTANT: "move_on_switch" is a legacy name, do not change
const ORDER_TABS_BY_URL = 'order_tabs_by_url';
const ORDER_TABS_IN_WINDOW_ORDER = 'order_tabs_in_window_order';
const PAGEUP_PAGEDOWN_SKIP_SIZE = 'pageup_pagedown_skip_size';
const RESTORE_LAST_SEARCHED_STR = 'restore_last_searched_str';
const SEARCH_FUZZY = 'search_fuzzy';
const SEARCH_TYPE = 'search_type';
const SEARCH_URLS = 'search_urls';
const SHOW_FAVICONS = 'show_favicons';
const SHOW_PINNED_TABS = 'show_pinned_tabs';
const SHOW_TAB_COUNT = 'show_tab_count';
const SHOW_TOOLTIPS = 'show_tooltips';
const SHOW_URLS = 'show_urls';
const TAB_ORDER_UPDATE_DELAY = 'tab_order_update_delay';
const TABS_ORDER = 'tabs_order';

var Config = (function () {
  let data = {};

  return {
    init: async function (privateWindow = false) {
      let opt = await chrome.storage.local.get(INSTALLED_AT);
      if (!privateWindow && !opt[INSTALLED_AT] && typeof window === 'object') {
        // transfer from localStorage to chrome.storage.local
        let storageCopy = Object.assign({}, window.localStorage || {});
        Object.entries(storageCopy).forEach(([k, v]) => { storageCopy[k] = v === 'true' ? true : v === 'false' ? false : v });
        await chrome.storage.local.set(storageCopy);
        chrome.storage.local.set({ [INSTALLED_AT]: Date.now() });
      }

      // Private popups read preferences only, never regular searches, tab order or closed pages.
      data = await chrome.storage.local.get(privateWindow ? [
        AUTO_SEARCH_BOOKMARKS, CLOSE_TAB_POPUP, CUSTOM_CSS, DEBOUNCE_DELAY, HISTORY_FILTER,
        INCLUDE_DEV_TOOLS, ORDER_TABS_BY_URL, ORDER_TABS_IN_WINDOW_ORDER, PAGEUP_PAGEDOWN_SKIP_SIZE,
        SEARCH_TYPE, SEARCH_URLS, SHOW_FAVICONS, SHOW_PINNED_TABS, SHOW_TOOLTIPS, SHOW_URLS,
        NEW_TAB_POPUP
      ] : null);

      // default values
      data[CLOSE_TAB_POPUP] ??= { ctrl: true, key: "d" };
      data[NEW_TAB_POPUP] ??= { ctrl: true, key: "return" };
      data[SEARCH_TYPE] ??= 'fuseT1';
      data[HISTORY_FILTER] ??= '';
      data[TAB_ORDER_UPDATE_DELAY] ??= 1500;
      data[PAGEUP_PAGEDOWN_SKIP_SIZE] ??= 5;
      data[CLOSED_TABS_SIZE] ??= 10;
      data[DEBOUNCE_DELAY] ??= 200;
      data[RESTORE_LAST_SEARCHED_STR] ??= true;
      data[MOVE_ON_POPUP_SWITCH_ONLY] ??= true;
      data[AUTO_SEARCH_BOOKMARKS] ??= true;
      data[CLOSED_TABS_LIST_SAVE] ??= true;
      data[SHOW_PINNED_TABS] ??= true;
      data[SHOW_TAB_COUNT] ??= true;
      data[SHOW_FAVICONS] ??= true;
      data[SHOW_TOOLTIPS] ??= true;
      data[SHOW_URLS] ??= true;
    },

    get: function (key) {
      return data[key];
    },

    set: async function (key, value) {
      data[key] = value;
      await chrome.storage.local.set({ [key]: value });
    },

    getKeyCombo: function (savedAs) {
      let key = data[savedAs];
      if (typeof key === 'string') {
        try {
          key = JSON.parse(key);
        } catch (e) {
          key = {};
        }
      }
      return new ShortcutKey(key || {});
    },

    setKeyCombo: function (saveAs, key) {
      this.set(saveAs, key);
    },
  };

})();

function ShortcutKey(properties) {
  this.ctrl = properties.ctrl || false;
  this.shift = properties.shift || false;
  this.alt = properties.alt || false;
  this.meta = properties.meta || false;
  this.key = properties.key || '';
}

ShortcutKey.prototype.pattern = function () {
  return (this.alt ? "alt_" : "")
    + (this.meta ? "meta_" : "")
    + (this.ctrl ? "ctrl_" : "")
    + (this.shift ? "shift_" : "")
    + this.key.toLowerCase();
};

function shortcutPattern(event) {
  const names = {
    ArrowDown: 'down', ArrowUp: 'up', ArrowLeft: 'left', ArrowRight: 'right',
    Enter: 'return', Escape: 'esc', Delete: 'del', Insert: 'ins', ' ': 'space'
  };
  const key = names[event.key] || event.key;
  return new ShortcutKey({
    key, alt: event.altKey, ctrl: event.ctrlKey, shift: event.shiftKey, meta: event.metaKey
  }).pattern();
}

function typedAddress(value) {
  const text = value.trim();
  if (!/^https?:\/\/[^\/?#\s\\][^\s\\]*$/i.test(text)) return;
  try {
    const url = new URL(text);
    if (!url.username && !url.password) return url.href;
  } catch {
    // Invalid user input stays in the popup.
  }
}
