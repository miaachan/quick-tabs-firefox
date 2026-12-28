'use strict';

// Only our two search markers affect formatting. Page text is never parsed as HTML.
function appendMatches(parent, text = '') {
  let target = parent;
  for (const part of (text ?? '').split(/([\v\b])/)) {
    if (part === '\v') {
      target = document.createElement('b');
      parent.append(target);
    } else if (part === '\b') {
      target = parent;
    } else if (part) {
      target.append(part);
    }
  }
}

function renderList({ actions, allTabs, closedTabs = [], bookmarks = [], history = [], notice, duplicates }, tabImage) {
  const template = document.getElementById('row').content.firstElementChild;
  const list = document.createDocumentFragment();
  const windows = new Map();
  const showUrls = Config.get(SHOW_URLS);
  const closeTitle = 'close tab (' + Config.getKeyCombo(CLOSE_TAB_POPUP).pattern() + ')';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function separator(text) {
    const heading = element('div', 'separator big');
    heading.append(element('span', '', text));
    list.append(heading);
  }

  function addRow(item, type, index) {
    const row = template.cloneNode(true);
    const icon = row.firstElementChild;
    const info = row.lastElementChild;
    const title = info.firstElementChild;
    const url = info.lastElementChild;
    row.classList.add(type);
    if (!Config.get(SHOW_FAVICONS)) icon.classList.add('hideicon');
    if (!showUrls) row.classList.add('nourl');

    if (type === 'action') {
      row.dataset.action = index;
      title.textContent = item.name;
      url.textContent = item.description || '';
      if (duplicates) {
        row.classList.add('duplicate-action', 'nourl');
        icon.replaceChildren(element('span', 'duplicate-close-icon'));
      } else {
        icon.firstElementChild.src = '/assets/action.png';
      }
    } else {
      appendMatches(title, item.title);
      if (Config.get(SHOW_TOOLTIPS)) title.title = title.textContent;
      if (showUrls) appendMatches(url, item.displayUrl || item.url);
      else url.remove();
      if (type !== 'open') row.dataset.path = item.url;
      if (type === 'bookmark' || type === 'history') {
        icon.firstElementChild.src = '/assets/' + (type === 'bookmark' ? 'bookmarks' : 'history') + '.png';
        if (type === 'bookmark') {
          row.id = 'bookmark-' + item.id;
          info.prepend(element('div', 'remove'));
        }
      } else {
        row.classList.add('tab');
        icon.firstElementChild.src = tabImage(item);
        if (type === 'open') {
          row.id = item.id;
          if (!windows.has(item.windowId)) windows.set(item.windowId, windows.size);
          const windowClass = 'window-' + windows.get(item.windowId);
          row.classList.add(windowClass);
          title.classList.add(windowClass);
          if (item.duplicateGroupStart) row.classList.add('duplicate-group-start');
          if (item.duplicateKeep) {
            row.classList.add('duplicate-keep');
            const keep = element('span', 'keep-label', 'Keep');
            keep.title = 'Kept during bulk cleanup';
            info.prepend(keep);
          }
          const close = element('div', 'close');
          close.title = closeTitle;
          close.id = 'c' + item.id;
          info.prepend(close);
        }
      }
    }
    list.append(row);
  }

  if (duplicates && !notice && !allTabs.length) notice = 'No duplicate tabs found';
  if (notice) {
    const status = element('div', 'duplicate-notice', notice);
    status.setAttribute('role', 'status');
    list.append(status);
  }
  if (actions.length && !duplicates) separator('Actions');
  actions.forEach((action, i) => addRow(action, 'action', i));
  if (actions.length && !duplicates) separator('Tabs');
  allTabs.forEach(tab => addRow(tab, 'open'));
  for (const [items, type, label] of [[closedTabs, 'closed', 'Recently Closed'],
    [bookmarks, 'bookmark', 'Bookmarks'], [history, 'history', 'History']]) {
    if (items.length) separator(label);
    items.forEach(item => addRow(item, type));
  }
  if (!list.childElementCount) list.append(element('div', 'noresult', 'No tabs found'));
  document.getElementById('content-list').replaceChildren(list);
}
