// Vite's import.meta.glob links the importing file to every file its patterns match: relative to the file,
// from the Vite root for a leading '/', several patterns in an array, '!' patterns left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeProject, scanAndBuild, readGraph, cleanup } from './helpers.mjs';

const ARCH = { project: { name: 'App', summary: 'A sample app.' }, nodes: [{ id: 'app', label: 'App', kind: 'service', summary: 'The app.', paths: ['**'] }] };

test('import.meta.glob: each pattern links to the files it matches', () => {
  const root = makeProject({
    'package.json': JSON.stringify({ name: 'workspace', private: true }),
    'web/package.json': JSON.stringify({ name: 'web' }),
    'web/src/main.js': [
      "const pages = import.meta.glob('/src/pages/**/*.vue');",
      "const api = import.meta.glob('./api/*Client.js', { eager: true });",
      "const widgets = import.meta.glob(['./widgets/*.vue', '!./widgets/Legacy*.vue']);",
      "const computed = import.meta.glob(`./${'x'}/*.js`);",
      'console.log(pages, api, widgets, computed);',
    ].join('\n'),
    'web/src/pages/Home.vue': '<template><p>home</p></template>',
    'web/src/pages/orders/List.vue': '<template><p>orders</p></template>',
    'web/src/pages/notes.md': 'not a page',
    'web/src/api/ordersClient.js': 'export const orders = 1;',
    'web/src/api/helpers.js': 'export const helper = 1;',
    'web/src/widgets/Clock.vue': '<template><p>clock</p></template>',
    'web/src/widgets/LegacyClock.vue': '<template><p>old clock</p></template>',
    'src/pages/Elsewhere.vue': '<template><p>outside the Vite root</p></template>',
  }, { repos: ['.'], arch: ARCH });
  try {
    scanAndBuild(root);
    const imports = readGraph(root).links.filter((l) => l.k === 'import').map((l) => `${l.a.slice(2)} -> ${l.b.slice(2)}`).sort();
    assert.deepEqual(imports, [
      'web/src/main.js -> web/src/api/ordersClient.js',
      'web/src/main.js -> web/src/pages/Home.vue',
      'web/src/main.js -> web/src/pages/orders/List.vue',
      'web/src/main.js -> web/src/widgets/Clock.vue',
    ]);
    const scan = JSON.parse(fs.readFileSync(path.join(root, 'floorplan/.cache/scan.json'), 'utf8'));
    const lazy = Object.fromEntries(scan.edges.filter((e) => e.from === 'web/src/main.js').map((e) => [e.to, !!e.dynamic]));
    assert.equal(lazy['web/src/api/ordersClient.js'], false);
    assert.equal(lazy['web/src/pages/Home.vue'], true);
  } finally {
    cleanup(root);
  }
});
