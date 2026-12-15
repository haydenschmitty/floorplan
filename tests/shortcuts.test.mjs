// The map's single-key shortcuts (p, f, /, Backspace, + and -) must leave text boxes alone: typing "p" in the
// "Request a new flow" box used to toggle the side panel. The viewer's own keydown handler is run against a
// pretend page here, with pretend elements that know which of them sit inside which.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const viewer = fs.readFileSync(new URL('../skills/floorplan/assets/viewer.html', import.meta.url), 'utf8');

function shortcutHandler() {
  const start = viewer.indexOf("window.addEventListener('keydown', (ev) => {\n");
  assert.ok(start >= 0, 'the global shortcut handler is in viewer.html');
  const source = viewer.slice(start, viewer.indexOf('\n});', start) + 4);
  const calls = [];
  let handler;
  const context = {
    window: { addEventListener: (type, fn) => { if (type === 'keydown') handler = fn; } },
    pal: { classList: { contains: () => false } },
    $: (sel) => ({ click: () => calls.push(`click ${sel}`) }),
    openPalette: () => calls.push('palette'),
    up: () => calls.push('up'),
    fit: () => calls.push('fit'),
    zoomBy: () => calls.push('zoom'),
    state: {},
  };
  vm.runInNewContext(source, context);
  return { calls, press: (key, target) => handler({ key, target, preventDefault() {} }) };
}

// A pretend element: closest() matches the selectors this handler uses, walking up through parents.
function el(tag, attrs = {}, parent = null) {
  const node = {
    tagName: tag.toUpperCase(),
    closest(selectors) {
      for (let n = node; n; n = n.parent) {
        for (const sel of selectors.split(',').map((s) => s.trim())) {
          if (sel === n.tag) return n;
          if (sel.startsWith('[contenteditable]') && n.attrs.contenteditable !== undefined && n.attrs.contenteditable !== 'false') return n;
        }
      }
      return null;
    },
  };
  return Object.assign(node, { tag, attrs, parent });
}

test('shortcuts still work on the map itself', () => {
  const { calls, press } = shortcutHandler();
  press('p', el('body'));
  press('/', el('div', {}, el('body')));
  assert.deepEqual(calls, ['click #btn-panel', 'palette']);
});

test('shortcuts are typed as text in an input, a textarea, a select or an editable element', () => {
  const { calls, press } = shortcutHandler();
  for (const target of [el('input'), el('textarea'), el('select'), el('div', { contenteditable: 'true' }), el('span', {}, el('div', { contenteditable: '' }))]) {
    for (const key of ['p', 'f', '/', 'Backspace', '+', '-']) press(key, target);
  }
  assert.deepEqual(calls, []);
});

test('an element marked contenteditable="false" is not a text box', () => {
  const { calls, press } = shortcutHandler();
  press('f', el('div', { contenteditable: 'false' }));
  assert.deepEqual(calls, ['fit']);
});
