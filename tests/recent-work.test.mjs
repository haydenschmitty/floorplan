import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { cleanup, readGraph, run, scanAndBuild, shopApp, writeJson } from './helpers.mjs';

function templates(text) {
  const populated = JSON.parse(/^  (\{ "updatedAt": .*\n.*\})$/m.exec(text)?.[1] || 'null');
  const empty = JSON.parse(/^Then run build\.mjs\. Use (\{.*\}) when nothing was worked on\.$/m.exec(text)[1]);
  return { populated, empty };
}

test('recent-work text and JSON each give both templates the same current UTC date', (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);

  const before = Date.now();
  const text = run('recent.mjs', root);
  const result = JSON.parse(run('recent.mjs', root, '--json'));
  const after = Date.now();
  for (const report of [text, result.text]) {
    const { populated, empty } = templates(report);
    assert.ok(populated?.tasks.length);
    assert.deepEqual(empty, { updatedAt: populated.updatedAt, tasks: [] });
    const timestamp = new Date(populated.updatedAt);
    assert.equal(populated.updatedAt, timestamp.toISOString());
    assert.ok(timestamp >= before && timestamp <= after);
  }
  assert.equal(Object.hasOwn(result, 'updatedAt'), false);
  assert.equal(fs.existsSync(path.join(root, 'floorplan', 'recent-work.json')), false);
});

test('saved recent-work date survives touching the file and sets the next commit window', (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);
  const { populated } = templates(run('recent.mjs', root));
  assert.ok(populated?.updatedAt);
  populated.tasks[0].items[0].ref = 'shop-api/server.js';
  const day = 86400000;
  const older = new Date(Date.parse(populated.updatedAt) - day);
  const newer = new Date(Date.parse(populated.updatedAt) + day);
  for (const [subject, date] of [['Before the update', older], ['After the update', newer]]) {
    execFileSync('git', ['-c', 'user.name=Floorplan Test', '-c', 'user.email=test@example.com',
      'commit', '--allow-empty', '--no-gpg-sign', '-m', subject], {
      cwd: path.join(root, 'shop-api'),
      env: { ...process.env, GIT_AUTHOR_DATE: date.toISOString(), GIT_COMMITTER_DATE: date.toISOString() },
      stdio: 'pipe',
    });
  }

  const file = path.join(root, 'floorplan', 'recent-work.json');
  const touched = new Date(Date.parse(populated.updatedAt) + 2 * day);
  writeJson(file, populated);
  fs.utimesSync(file, touched, touched);
  run('build.mjs', root, '--no-claude-md');
  assert.equal(readGraph(root).recent.updatedAt, populated.updatedAt);

  const listed = JSON.parse(run('recent.mjs', root, '--json'));
  assert.equal(listed.current.updatedAt, populated.updatedAt);
  assert.equal(listed.since, populated.updatedAt);
  assert.deepEqual(listed.repos.find((repo) => repo.path === 'shop-api').commits.map((commit) => commit.subject), ['After the update']);

  writeJson(path.join(root, 'floorplan', '.cache', 'changes.json'), {
    since: older.toISOString(), at: populated.updatedAt,
    files: { new: [], edited: [], moved: [], deleted: [] },
    routes: { new: [], moved: [], removed: [] },
  });
  assert.equal(JSON.parse(run('recent.mjs', root, '--json')).since, older.toISOString());
});

test('legacy recent-work files still use the modification date in the map', (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);
  const file = path.join(root, 'floorplan', 'recent-work.json');
  const touched = new Date('2026-01-02T03:04:05.000Z');
  writeJson(file, { tasks: [{ title: 'Update', items: [{ ref: 'shop-api/server.js', change: 'changed' }] }] });
  fs.utimesSync(file, touched, touched);
  run('build.mjs', root, '--no-claude-md');
  assert.equal(readGraph(root).recent.updatedAt, touched.toISOString());
  const listed = JSON.parse(run('recent.mjs', root, '--json'));
  assert.equal(listed.current.updatedAt, null);
  assert.match(listed.text, /updated unknown/);
});
