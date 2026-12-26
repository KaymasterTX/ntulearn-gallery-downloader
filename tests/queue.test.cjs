'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function element() {
  return {
    children: [], checked: false, classList: {toggle() {}},
    append(...items) { this.children.push(...items); },
    replaceChildren() { this.children = []; },
    addEventListener(type, fn) { this[type] = fn; }
  };
}

async function queue() {
  const ui = {}, questions = [], requests = [];
  const h = {ui, questions, requests, allow: false, fail: false};
  const document = {
    createElement: element, createTextNode: text => text,
    getElementById: id => ui[id] ??= element()
  };
  const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
  const html = read('queue.html');
  for (const [, id, props] of html.matchAll(/<input [^>]*id="([^"]+)"([^>]*)>/g)) {
    document.getElementById(id).checked = props.includes('checked');
  }
  assert.equal(ui.all.checked, false);
  const chrome = {
    tabs: {getCurrent: async () => ({id: 4})},
    downloads: {onChanged: {addListener() {}}, search: async () => [{state: 'complete'}]}
  };
  const Runner = {
    release: async () => {},
    scan: async () => {
      if (h.fail) throw new Error('Scan failed');
      return {items: ['A', 'B'].map(title => ({url: 'https://example.test/' + title, title}))};
    },
    process: async (owner, source, item, kind) => {
      requests.push([item.title, kind]);
      return {state: 'tracked', id: requests.length};
    }
  };
  const window = {confirm: text => { questions.push(text); return h.allow; }};
  vm.runInNewContext(read('queue.js'), {chrome, document, Runner, window, location: {search: '?source=1'}, URLSearchParams});
  await new Promise(resolve => setImmediate(resolve));
  h.check = i => ui.entries.children[i].children[0].children[0];
  return h;
}

test('scan selects nothing, rescan clears selection', async () => {
  const {ui, check} = await queue();
  assert.equal(ui.entries.children.length, 2);
  assert.equal(check(0).checked, false);
  assert.equal(ui.start.disabled, true);
  ui.all.checked = true;
  ui.all.change();
  assert.equal(check(1).checked, true);
  await ui.scan.click();
  assert.equal(check(1).checked, false);
  assert.equal(ui.start.disabled, true);
});

test('cancel does not submit any files, confirmed job totals exclude completed files', async () => {
  const h = await queue();
  const {ui, check, questions, requests} = h;
  check(0).checked = true;
  check(0).change();
  ui.captions.checked = true;
  ui.formats.change();
  assert.ok(ui.count.textContent.includes('待提交 2 个文件'));
  await ui.start.click();
  assert.equal(requests.length, 0);
  assert.ok(questions[0].includes('1 讲，共 2 个文件'));
  assert.ok(questions[0].includes('视频 1 个、字幕 1 个'));
  h.allow = true;
  await ui.start.click();
  assert.deepEqual(requests, [['A', 'video'], ['A', 'captions']]);
  assert.equal(ui.start.disabled, true);
  ui.all.checked = true;
  ui.all.change();
  await ui.start.click();
  assert.ok(questions.at(-1).includes('1 讲，共 2 个文件'));
  assert.equal(requests.length, 4);
});

test('no formats or failed rescan means no downloads', async () => {
  const h = await queue();
  h.ui.all.checked = true;
  h.ui.all.change();
  h.ui.video.checked = false;
  h.ui.formats.change();
  assert.equal(h.ui.start.disabled, true);
  await h.ui.start.click();
  assert.equal(h.questions.length, 0);
  h.fail = true;
  await h.ui.scan.click();
  assert.equal(h.ui.entries.children.length, 0);
  assert.equal(h.ui.start.disabled, true);
});
