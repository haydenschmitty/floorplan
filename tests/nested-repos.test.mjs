import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeProject, lib } from './helpers.mjs';

test('discover finds a repo nested inside a root that is itself a repo', async () => {
  const root = makeProject({ 'README.md': 'home\n', 'app/index.js': 'x\n', '.gitignore': '/app/\n' }, { repos: ['app'] });
  try {
    execFileSync('git', ['init', '-q', root]);
    const { discover } = await lib('common.mjs');
    const { repos, loose } = discover(root);
    assert.deepEqual(repos.map((r) => r.path).sort(), ['.', 'app'].sort());
    assert.deepEqual(loose, []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
