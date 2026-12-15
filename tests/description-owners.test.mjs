import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, readGraph, readJson, run, scanAndBuild, shopApp, writeJson } from './helpers.mjs';

const server = 'shop-api/server.js';
const orders = 'shop-api/routes/orders.js';
const route = 'GET /api/orders';
const descDir = (root) => path.join(root, 'floorplan', 'descriptions');
const descriptions = (root) => Object.fromEntries(fs.readdirSync(descDir(root)).sort()
  .map((name) => [name, readJson(path.join(descDir(root), name))]));
const describe = (root, size) => JSON.parse(run('describe.mjs', root, '--json', '--max-files', String(size)));
const readWorksheet = (root, sheet) => fs.readFileSync(path.join(root, sheet.worksheet), 'utf8');

test('changing worksheet size keeps existing skeletons and puts new work in a separate worksheet', (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);
  describe(root, 2);
  const before = descriptions(root);
  assert.ok(before['api--3.json'].files[server]);
  assert.ok(before['api--3.json'].routes[route]);

  const added = 'shop-api/new-file.js';
  fs.writeFileSync(path.join(root, added), 'export const added = true;\n');
  scanAndBuild(root);
  const { worksheets } = describe(root, 40);
  const after = descriptions(root);
  for (const [name, contents] of Object.entries(before)) assert.deepEqual(after[name], contents, name);
  assert.equal(Object.values(after).filter((d) => Object.hasOwn(d.files, server)).length, 1);
  assert.equal(Object.values(after).filter((d) => Object.hasOwn(d.routes || {}, route)).length, 1);
  const serverSheet = worksheets.find((sheet) => readWorksheet(root, sheet).includes('## ' + server + '  '));
  assert.equal(serverSheet.descriptions, 'floorplan/descriptions/api--3.json');
  assert.match(readWorksheet(root, serverSheet), /Write to: floorplan\/descriptions\/api--3\.json/);
  const newSheet = worksheets.find((sheet) => readWorksheet(root, sheet).includes('## ' + added + '  '));
  assert.notEqual(newSheet.descriptions, serverSheet.descriptions);
  assert.ok(readJson(path.join(root, newSheet.descriptions)).files[added]);
  assert.equal(JSON.parse(run('build.mjs', root, '--check', '--json')).warnings.filter((w) => /duplicate/i.test(w)).length, 0);
});

test('review-only worksheets point to separate existing file and route owners', (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);
  describe(root, 2);
  const edited = descriptions(root);
  for (const d of Object.values(edited)) {
    for (const entry of [...Object.values(d.files), ...Object.values(d.routes || {})]) entry.description = 'Handwritten.';
  }
  const fileOwner = 'api--3.json';
  const routeOwner = 'api--1.json';
  const routeEntry = edited[fileOwner].routes[route];
  edited[routeOwner].routes = { [route]: { ...routeEntry, review: 'changed handler' } };
  delete edited[fileOwner].routes[route];
  for (const [name, d] of Object.entries(edited)) writeJson(path.join(descDir(root), name), d);
  run('build.mjs', root, '--no-claude-md');

  fs.appendFileSync(path.join(root, orders), '\nexport class Orders {}\n');
  run('refresh.mjs', root);
  const reviewed = descriptions(root);
  assert.ok(reviewed[fileOwner].files[orders].review);
  const { worksheets, totals } = describe(root, 40);
  assert.equal(totals.worksheets, 2);
  const fileSheet = worksheets.find((sheet) => sheet.descriptions.endsWith('/' + fileOwner));
  const routeSheet = worksheets.find((sheet) => sheet.descriptions.endsWith('/' + routeOwner));
  assert.match(readWorksheet(root, fileSheet), /^## shop-api\/routes\/orders\.js .*REVIEW$/m);
  assert.doesNotMatch(readWorksheet(root, fileSheet), /^route: GET \/api\/orders /m);
  assert.match(readWorksheet(root, routeSheet), /^route: GET \/api\/orders .*REVIEW/m);
  assert.doesNotMatch(readWorksheet(root, routeSheet), /^## shop-api\/routes\/orders\.js .*REVIEW$/m);
  assert.deepEqual(descriptions(root), reviewed);
});

test('new worksheet names cannot collide with an existing owner under case folding', (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);
  const existing = { files: { [server]: { name: 'Server', description: 'Handwritten.' } } };
  writeJson(path.join(descDir(root), 'API.json'), existing);

  const { worksheets } = describe(root, 40);
  assert.equal(new Set(worksheets.map((sheet) => sheet.key.toLowerCase())).size, worksheets.length);
  const serverSheet = worksheets.find((sheet) => readWorksheet(root, sheet).includes('## ' + server + '  '));
  assert.equal(serverSheet.descriptions, 'floorplan/descriptions/API.json');
  assert.deepEqual(descriptions(root)['API.json'], existing);
});

test('JSON worksheet paths keep a literal backslash in a POSIX description name', { skip: path.sep !== '/' }, (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);
  const owner = 'api\\custom.json';
  writeJson(path.join(descDir(root), owner), { files: { [server]: { name: 'Server', description: '' } } });

  const { worksheets } = describe(root, 40);
  const sheet = worksheets.find((item) => item.key === 'api\\custom');
  assert.equal(sheet.descriptions, 'floorplan/descriptions/' + owner);
  assert.ok(readWorksheet(root, sheet).includes('Write to: ' + sheet.descriptions));
  assert.ok(readJson(path.join(root, sheet.descriptions)).files[server]);
});

test('describe repairs malformed entries and containers in work it assigns', (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);
  const webPath = 'shop-web/src/api.js';
  const kept = { name: 'Calls to the shop', description: '' };
  writeJson(path.join(descDir(root), 'api--1.json'), { files: { [server]: null }, routes: { [route]: null } });
  writeJson(path.join(descDir(root), 'web.json'), { files: { [webPath]: kept }, routes: 7 });

  describe(root, 40);
  const repaired = descriptions(root);
  assert.equal(repaired['api--1.json'].files[server].description, '');
  assert.equal(repaired['api--1.json'].routes[route].description, '');
  assert.deepEqual(repaired['web.json'].files[webPath], kept);
  assert.deepEqual(repaired['web.json'].routes, {});
  assert.equal(JSON.parse(run('build.mjs', root, '--check', '--json')).ok, true);
});

test('build --check warns about duplicate file and route descriptions without changing precedence', (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);
  const first = { name: 'First', description: 'First description.' };
  const last = { name: 'Last', description: 'Last description.' };
  writeJson(path.join(descDir(root), 'api--1.json'), { files: { [orders]: first }, routes: { [route]: first } });
  writeJson(path.join(descDir(root), 'api.json'), { files: { [orders]: last }, routes: { [route]: last } });

  const checked = JSON.parse(run('build.mjs', root, '--check', '--json'));
  assert.equal(checked.ok, true);
  assert.ok(checked.warnings.some((w) => w.includes(orders) && w.includes('descriptions/api--1.json') && w.includes('descriptions/api.json')));
  assert.ok(checked.warnings.some((w) => w.includes(route) && w.includes('descriptions/api--1.json') && w.includes('descriptions/api.json')));
  assert.match(run('build.mjs', root, '--check'), /Duplicate file description/);
  run('build.mjs', root, '--no-claude-md');
  const graph = readGraph(root);
  assert.equal(graph.files.find((f) => f.p === orders).d, last.description);
  assert.equal(graph.routes.find((r) => r.m + ' ' + r.p === route).d, last.description);
});

test('one shared worksheet identifies each module in its index and file sections', (t) => {
  const root = shopApp();
  t.after(() => cleanup(root));
  scanAndBuild(root);
  const web = 'shop-web/src/api.js';
  const shared = { files: { [server]: { description: '' }, [web]: { description: '' } } };
  writeJson(path.join(descDir(root), 'shared.json'), shared);

  const sheets = describe(root, 1).worksheets.filter((s) => s.key === 'shared');
  assert.equal(sheets.length, 1);
  const [sheet] = sheets;
  assert.equal(sheet.nodeId, null);
  assert.deepEqual([...sheet.nodeIds].sort(), ['api', 'web']);
  assert.ok(sheet.node.includes('Server') && sheet.node.includes('Website'));
  const text = readWorksheet(root, sheet);
  assert.ok(text.startsWith('# Worksheet shared: ' + sheet.node + '\n'));
  assert.ok(text.includes('Module: Server — The shop server.\n## ' + server));
  assert.ok(text.includes('Module: Website — The shop website.\n## ' + web));
  assert.deepEqual(descriptions(root)['shared.json'].files, shared.files);
});
