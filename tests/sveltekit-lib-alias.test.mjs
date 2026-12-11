// SvelteKit's `$lib` alias links to `src/lib` even when the app's tsconfig extends a config that isn't
// in the repo (`.svelte-kit/tsconfig.json` or `$app/tsconfig`), so it has no paths to read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeProject, scanAndBuild, readGraph, cleanup } from './helpers.mjs';

const ARCH = { project: { name: 'App', summary: 'A sample app.' }, nodes: [{ id: 'app', label: 'App', kind: 'ui', summary: 'The app.', paths: ['**'] }] };

test('sveltekit: "$lib/…" imports link to src/lib of the nearest SvelteKit app', () => {
  const root = makeProject({
    'ui/operator/package.json': JSON.stringify({ name: 'operator', devDependencies: { '@sveltejs/kit': '^3.0.0' } }),
    'ui/operator/tsconfig.json': JSON.stringify({ extends: '$app/tsconfig', compilerOptions: { strict: true } }),
    'ui/operator/src/routes/+page.svelte': "<script lang=\"ts\">\n  import { store } from '$lib/store/app.svelte';\n  import { t } from '$lib/i18n';\n  import { cn } from '$lib/utils.js';\n  console.log(store, t, cn);\n</script>\n",
    'ui/operator/src/lib/store/app.svelte.ts': 'export const store = {};',
    'ui/operator/src/lib/i18n/index.ts': 'export const t = (k: string) => k;',
    'ui/operator/src/lib/utils.ts': 'export const cn = () => "";',
    'ui/dashboard/package.json': JSON.stringify({ name: 'dashboard', dependencies: { '@sveltejs/kit': '^3.0.0' } }),
    'ui/dashboard/tsconfig.json': JSON.stringify({ extends: './.svelte-kit/tsconfig.json' }),
    'ui/dashboard/src/lib/api.ts': "import { cn } from '$lib/utils';\nexport const api = cn;",
    'ui/dashboard/src/lib/utils.ts': 'export const cn = () => "";',
    'web/package.json': JSON.stringify({ name: 'not-sveltekit' }),
    'web/src/main.ts': "import { x } from '$lib/x';\nconsole.log(x);",
    'web/src/lib/x.ts': 'export const x = 1;',
  }, { repos: ['.'], arch: ARCH });
  try {
    scanAndBuild(root);
    const imports = readGraph(root).links.filter((l) => l.k === 'import').map((l) => `${l.a.slice(2)} -> ${l.b.slice(2)}`).sort();
    assert.deepEqual(imports, [
      'ui/dashboard/src/lib/api.ts -> ui/dashboard/src/lib/utils.ts',
      'ui/operator/src/routes/+page.svelte -> ui/operator/src/lib/i18n/index.ts',
      'ui/operator/src/routes/+page.svelte -> ui/operator/src/lib/store/app.svelte.ts',
      'ui/operator/src/routes/+page.svelte -> ui/operator/src/lib/utils.ts',
    ]);
  } finally { cleanup(root); }
});
