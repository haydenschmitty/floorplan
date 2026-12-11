// The Python outline: methods, signatures, end lines, base classes, decorators and privacy for each def and
// class (lib/py-outline.mjs), carried through the scan into graph.json as each symbol's sixth entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib } from './helpers.mjs';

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
