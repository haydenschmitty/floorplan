// The Architecture section of the details panel (assets/ui/35-architecture.js), run against a stand-in for the
// viewer with a real graph.json: shown with technical detail only; a file's outline and imports; a part's
// entry points, main classes (with what they get from their bases) and diagram; a class card's bases.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { makeProject, scanAndBuild, readGraph, cleanup, SKILL } from './helpers.mjs';

const root = makeProject({
  'app/store/__init__.py': [
    '"""Assembles the store."""',
    'from .intake import IntakeMixin',
    'from .outgoing import OutgoingMixin',
    '',
    'class Store(IntakeMixin, OutgoingMixin):',
    '    """Every query."""',
    '    def __init__(self, url):',
    '        self.url = url',
    '',
  ].join('\n'),
  'app/store/intake.py': [
    'from ._base import Base',
    '',
    'class IntakeMixin(Base):',
    '    def add_lead(self, phone: str) -> int:',
    '        """Adds a lead."""',
    '        return 1',
    '',
    '    def _dedupe(self, phone):',
    '        return phone',
    '',
    '    @property',
    '    def size(self) -> int:',
    '        return 0',
    '',
  ].join('\n'),
  'app/store/outgoing.py': 'from ._base import Base\n\n\nclass OutgoingMixin(Base):\n    def send(self, text):\n        x = 1\n        y = 2\n        z = 3\n        return text\n',
  'app/store/_base.py': 'class Base:\n    def __init__(self):\n        pass\n',
  'app/main.py': 'from app.store import Store\n\n\ndef run_app():\n    return Store("x")\n',
  'app/jobs.py': 'from app.store import Store\n\n\ndef nightly():\n    return Store("y")\n',
}, { arch: { project: { name: 'Shop' }, nodes: [
  { id: 'app', label: 'App', kind: 'service', paths: ['app/main.py', 'app/jobs.py'] },
  { id: 'store', label: 'Store <b>', kind: 'data', summary: 'Everything saved.', paths: ['app/store'] },
] } });
after(() => cleanup(root));
scanAndBuild(root);
const G = readGraph(root);

/** Runs the extension against a stand-in viewer and returns the 'item' section function, or null. */
function load(graph, { technical = true } = {}) {
  const sections = {};
  const h = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const files = new Map(graph.files.map((f) => [f.p, f]));
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const parentOf = (id) => id.startsWith('f:') ? 'n:' + files.get(id.slice(2)).n : id.startsWith('n:') && nodes.get(id.slice(2))?.parent ? 'n:' + nodes.get(id.slice(2)).parent : null;
  const chain = (id) => { const out = []; for (let x = id; x; x = parentOf(x)) out.push(x); return out; };
  const info = (id) => {
    if (id.startsWith('n:')) { const n = nodes.get(id.slice(2)); return { type: 'node', name: n.label, kind: n.kind, n, path: n.id }; }
    if (id.startsWith('f:')) { const f = files.get(id.slice(2)); return { type: 'file', name: f.name, f, path: f.p }; }
    if (id.startsWith('s:')) { const [p, i] = id.slice(2).split('#'); const f = files.get(p); return { type: 'symbol', name: f.s[+i][0], f, s: f.s[+i], path: p }; }
    return { type: 'unknown', name: id };
  };
  const SC = {
    graph, files, nodes, routes: graph.routes, h, hk: h, fmt: (n) => String(n), plural: (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`,
    info, chain, technical: () => technical, colorOf: () => 'red', editorUrl: (p, line) => `vscode://file/${p}:${line}`,
    children: (id) => [...graph.nodes.filter((n) => 'n:' + n.parent === id).map((n) => 'n:' + n.id), ...graph.files.filter((f) => 'n:' + f.n === id).map((f) => 'f:' + f.p)],
    addPanelSection: (where, fn) => { sections[where] = fn; },
  };
  const el = () => ({ textContent: '' });
  vm.runInNewContext(fs.readFileSync(path.join(SKILL, 'assets', 'ui', '35-architecture.js'), 'utf8'), { window: { Floorplan: SC }, document: { createElement: el, head: { appendChild() {} } } });
  return sections.item || null;
}
const html = (section, id) => { const r = section(id); return typeof r === 'string' ? r : r.html; };

test('nothing without technical detail, and nothing at all on a blueprint', () => {
  assert.equal(load(G, { technical: false })('f:app/store/intake.py'), '');
  assert.equal(load({ ...G, meta: { ...G.meta, blueprint: { source: 'plan' } } }), null);
});

test('a file: its outline with signatures, lines and sizes, private names hidden, and its imports both ways', () => {
  const out = html(load(G), 'f:app/store/intake.py');
  assert.match(out, /<h3>Architecture<\/h3>/);
  assert.match(out, /<h3>Outline <span class="c">4<\/span>/, 'one class and its three methods');
  assert.match(out, /class <b>IntakeMixin<\/b>\(Base\)/);
  assert.match(out, /<b>add_lead<\/b>\(phone: str\) -&gt; int/, 'self is left out of a method');
  assert.match(out, /Adds a lead\./);
  assert.match(out, /href="vscode:\/\/file\/app\/store\/intake\.py:4"/, 'a row opens the editor at its line');
  assert.match(out, /<span class="arch-k">prop<\/span>/, 'a @property reads as one');
  assert.match(out, /data-private hidden[^>]*>.*_dedupe/s);
  assert.match(out, /Show 1 private name/);
  assert.match(out, /<h3>Imports out <span class="c">1<\/span>.*Base.*L1/s);
  assert.match(out, /<h3>Imported by <span class="c">1<\/span>/);
});

test('a part: entry points, main classes with what they get from their bases, biggest functions and a diagram', () => {
  const item = load(G);
  const r = item('n:store');
  assert.equal(r.top, true);
  assert.match(r.html, /<h3>How it fits together<\/h3>.*data-arch-diagram/s, 'its four files make a diagram');
  assert.match(r.html, /<h3>Entry points <span class="c">1<\/span>.*<b>Store<\/b>.*2 files/s, 'imported from outside by two files');
  // Store has one method of its own and four more from its mixins and their shared base (__init__ counted once)
  assert.match(r.html, /<h3>Main classes <span class="c">4<\/span><\/h3><div class="list">.*?<b>Store<\/b>\(IntakeMixin, OutgoingMixin\).*?5 methods \(1 own\)/s);
  assert.match(r.html, /<h3>Biggest functions<\/h3>.*OutgoingMixin\.<\/?b?>?.*send.*5 lines/s);
  assert.doesNotMatch(r.html, /Store <b>/, 'names are escaped');
});

test('a class card lists the classes it is built from, with their methods', () => {
  const i = G.files.find((f) => f.p === 'app/store/__init__.py').s.findIndex((s) => s[0] === 'Store');
  const out = html(load(G), `s:app/store/__init__.py#${i}`);
  assert.match(out, /<h3>Built from <span class="c">2<\/span>/);
  assert.match(out, /<b>IntakeMixin<\/b>.*app\/store\/intake\.py.*add_lead, size.*3 methods/s, 'public methods listed, the private one counted');
  assert.match(out, /<h3>Methods <span class="c">1<\/span>.*__init__/s);
});

test('a map built before the outline still gets top-level names', () => {
  const old = { ...G, files: G.files.map((f) => (f.s ? { ...f, s: f.s.map((s) => s.slice(0, 5)) } : f)) };
  const out = html(load(old), 'f:app/store/intake.py');
  assert.match(out, /Signatures, sizes and methods are read for Python files/);
  assert.match(out, /class <b>IntakeMixin<\/b>/);
});
