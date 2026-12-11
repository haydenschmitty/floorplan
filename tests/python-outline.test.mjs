// The Python outline: methods, signatures, end lines, base classes, decorators and privacy for each def and
// class (lib/py-outline.mjs), carried through the scan into graph.json as each symbol's sixth entry.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeProject, scanAndBuild, readJson, readGraph, cleanup, lib } from './helpers.mjs';

const { pyOutline, pyLogicalLines } = await lib('py-outline.mjs');

const STORE = [
  '"""The store: one object made of mixins."""',
  'from .intake import IntakeMixin',
  'from .outgoing import OutgoingMixin',
  '',
  '',
  'class Store(IntakeMixin, OutgoingMixin, metaclass=Meta):',
  '    """Everything the app keeps."""',
  '',
  '    def __init__(self, url: str) -> None:',
  '        self.url = url',
  '',
  '    @property',
  '    def ready(self) -> bool:',
  '        return True',
  '',
  '    @staticmethod',
  '    @retry(',
  '        times=3,',
  '    )',
  '    async def _connect(',
  '        url: str,',
  '        timeout: float = 5.0,  # seconds',
  '    ) -> "Connection":',
  '        """Opens a connection."""',
  '        def inner():',
  '            pass',
  '        return inner()',
  '',
  '    class Meta:',
  '        def option(self): ...',
  '',
  '',
  'def token_hash(raw: str, *, salt: bytes = b"(x)") -> str:',
  '    text = """',
  'def not_a_function():',
  'class NotAClass:',
  '"""',
  '    return text',
  '',
  'def one_liner(): return 1',
  '',
].join('\n');

test('logical lines join brackets, keep strings and drop comments', () => {
  const ll = pyLogicalLines('x = (1,\n     2)  # two\ny = """a\nb"""\nz = 3 \\\n  + 4\n');
  assert.deepEqual(ll.map((l) => [l.line, l.end, l.text]), [
    [1, 2, 'x = (1,      2)'],
    [3, 4, 'y = """a\nb"""'],
    [5, 6, 'z = 3    + 4'],
  ]);
});

test('a class gets its bases, its methods with signatures and end lines, and its nested classes', () => {
  const [store, tokenHash, oneLiner] = pyOutline(STORE);
  assert.equal(store.name, 'Store');
  assert.equal(store.kind, 'class');
  assert.deepEqual([store.line, store.end], [6, 30]);
  assert.deepEqual(store.bases, ['IntakeMixin', 'OutgoingMixin'], 'keyword arguments like metaclass= are not bases');
  assert.equal(store.sig, 'class Store(IntakeMixin, OutgoingMixin, metaclass=Meta)');
  assert.deepEqual(store.members.map((m) => [m.name, m.kind, m.line, m.end]), [
    ['__init__', 'method', 9, 10],
    ['ready', 'method', 13, 14],
    ['_connect', 'method', 20, 27],
    ['Meta', 'class', 29, 30],
  ]);
  const [init, ready, connect, meta] = store.members;
  assert.equal(init.sig, '__init__(self, url: str) -> None');
  assert.equal(init.private, undefined, 'dunder methods are not private');
  assert.deepEqual(ready.decorators, ['property']);
  assert.equal(connect.sig, '_connect(url: str, timeout: float = 5.0) -> "Connection"', 'over several lines, without its comment');
  assert.deepEqual(connect.decorators, ['staticmethod', 'retry(times=3)']);
  assert.equal(connect.async, true);
  assert.equal(connect.private, true);
  assert.equal(connect.members, undefined, 'a function inside a method is part of its body');
  assert.deepEqual(meta.members.map((m) => m.name), ['option']);

  assert.equal(tokenHash.sig, 'token_hash(raw: str, *, salt: bytes = b"(x)") -> str', 'brackets inside strings do not count');
  assert.deepEqual([tokenHash.line, tokenHash.end], [33, 38], 'a def inside a string is not one');
  assert.deepEqual([oneLiner.name, oneLiner.line, oneLiner.end, oneLiner.sig], ['one_liner', 40, 40, 'one_liner()']);
});

test('type parameters, keyword-only bases and an unclosed bracket', () => {
  const [box, broken] = pyOutline('class Box[T](Generic[T], Base, **kw):\n    pass\n\ndef broken(a,\n');
  assert.deepEqual(box.bases, ['Generic[T]', 'Base']);
  assert.equal(box.sig, 'class Box[T](Generic[T], Base, **kw)');
  assert.equal(broken, undefined, 'a def whose brackets never close is left out rather than guessed');
});

const root = makeProject({
  'app/store/__init__.py': STORE,
  'app/store/intake.py': 'from ._base import Base\n\n\nclass IntakeMixin(Base):\n    def add_lead(self, phone):\n        """Adds a lead."""\n        return phone\n',
  'app/store/outgoing.py': 'class OutgoingMixin:\n    def send(self, text, api_key="sk_live_' + 'abcdefghijklmnopqrstuvwx"):\n        pass\n',
  'app/store/_base.py': 'class Base:\n    pass\n',
  'app/main.py': 'from app.store import Store, token_hash\n\nstore = Store("x")\n',
}, { arch: { project: { name: 'Shop' }, nodes: [{ id: 'app', label: 'App', kind: 'service', paths: ['app'] }] } });
after(() => cleanup(root));

test('graph.json carries the outline as a sixth entry on each symbol, and import lines on links', () => {
  scanAndBuild(root);
  const scan = readJson(path.join(root, 'floorplan', '.cache', 'scan.json'));
  const g = readGraph(root);
  assert.equal(g.version, '1.1');
  const file = (p) => g.files.find((f) => f.p === p);
  const store = file('app/store/__init__.py').s.find((s) => s[0] === 'Store');
  assert.deepEqual(store.slice(0, 5), ['Store', 'class', 6, 0, 'Everything the app keeps.'], 'the first five entries are as before');
  assert.equal(store[5].e, 30);
  assert.deepEqual(store[5].b, ['IntakeMixin', 'OutgoingMixin']);
  assert.deepEqual(store[5].m.map((m) => m[0]), ['__init__', 'ready', '_connect', 'Meta']);
  const connect = store[5].m[2];
  assert.equal(connect[4], 'Opens a connection.', 'methods get their docstrings');
  assert.deepEqual([connect[5].a, connect[5].p, connect[5].e], [1, 1, 27]);
  const add = file('app/store/intake.py').s[0][5].m[0];
  assert.deepEqual([add[0], add[1], add[2], add[4], add[5].g], ['add_lead', 'method', 5, 'Adds a lead.', 'add_lead(self, phone)']);
  const send = file('app/store/outgoing.py').s[0][5].m[0];
  assert.doesNotMatch(send[5].g, /abcdefghijklmnop/, 'a key in a default value is masked');
  assert.ok(file('app/store/_base.py').s[0].length === 6 && !file('app/store/_base.py').s[0][5].m, 'a class with no methods has no members');
  // the board's symbol cards and the file's description fingerprint still see only top-level names
  // (the line patterns still take a def at the start of a line inside a string for one, as before; the outline
  // knows better and adds nothing to it)
  const syms = scan.files.find((f) => f.path === 'app/store/__init__.py').symbols;
  assert.deepEqual(syms.map((s) => s.name), ['Store', 'token_hash', 'not_a_function', 'NotAClass', 'one_liner']);
  assert.deepEqual(syms.filter((s) => !s.sig).map((s) => s.name), ['not_a_function', 'NotAClass']);
  const link = g.links.find((l) => l.a === 'f:app/main.py' && l.b === 'f:app/store/__init__.py');
  assert.equal(link.line, 1);
  assert.deepEqual(link.names.sort(), ['Store', 'token_hash']);
});
