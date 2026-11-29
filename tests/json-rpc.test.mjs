// JSON-RPC: methods a server declares by name (a method table, addMethod/register) are endpoints `CALL /<name>`,
// and the client calls naming them (`.call('a.b')`, `.request(…)`, a written-out request, Swift `method: "a.b"`)
// link to the file that declares them. Only dotted names count, so ordinary keys and words never do.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lib, makeProject, run, readGraph, routeKeys, openEndpoints, cleanup } from './helpers.mjs';

const { extract } = await lib('extract.mjs');

const FILES = {
  'server/lib/rpc.mjs': [
    'export function defineRpcMethods(methods) {',
    '  return Object.freeze({ ...methods });',
    '}',
  ].join('\n'),
  'server/handlers/orders.mjs': [
    "import { defineRpcMethods } from '../lib/rpc.mjs';",
    '',
    '/** Lists the open orders of a shop. */',
    'async function listOrders({ shopId }) {',
    '  return [];',
    '}',
    '',
    'async function getOrder({ id }) {',
    '  return { id };',
    '}',
    '',
    'export const rpcMethods = defineRpcMethods({',
    "  'shop.orders.list': listOrders,",
    "  'shop.orders.get': getOrder,",
    "  'shop.orders.label': 'Orders',",
    '});',
  ].join('\n'),
  'server/legacy.mjs': [
    "import { JSONRPCServer } from 'json-rpc-2.0';",
    'const server = new JSONRPCServer();',
    "server.addMethod('shop.ping', ping);",
    "server.addMethod('echo', (params) => params);",
    "server.register('shop.stats', async (params) => computeStats(params));",
    'function ping() { return "pong"; }',
    'function computeStats() { return {}; }',
    'export default server;',
  ].join('\n'),
  'server/settings.mjs': [
    "import { defineConfig } from './config.mjs';",
    "export const labels = { 'shop.orders': 'Orders', 'shop.stats': 'Statistics' };",
    "export default defineConfig({ 'app.title': title, 'app.theme': theme });",
    'function title() {}',
    'function theme() {}',
  ].join('\n'),
  'server/config.mjs': 'export const defineConfig = (c) => c;\n',
  'web/api.js': [
    'export function createOrdersApi(rpc) {',
    '  return {',
    "    list: (shopId) => rpc.call('shop.orders.list', { shopId }),",
    "    get: (id) => rpc.request('shop.orders.get', { id }),",
    "    missing: () => rpc.call('shop.orders.archive'),",
    "    apply: (fn, self) => fn.call(self, 'shop.orders.list'),",
    '  };',
    '}',
  ].join('\n'),
  'web/socket.js': [
    'export function ping(ws) {',
    "  ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'shop.ping' }));",
    '}',
  ].join('\n'),
  'web/menu.js': "export const menu = [{ method: 'shop.ping', label: 'Ping' }];\n",
  'ios/Sources/Api/StatsClient.swift': [
    'import Foundation',
    'public final class StatsClient {',
    '  public func stats() async throws -> Data {',
    '    try await send(method: "shop.stats", params: [:])',
    '  }',
    '}',
  ].join('\n'),
};

let root, graph, summary;
before(() => {
  root = makeProject(FILES, { arch: {
    project: { name: 'rpc-app', summary: 'Test fixture.' },
    nodes: [
      { id: 'server', label: 'Server', kind: 'service', summary: 'The JSON-RPC server.', paths: ['server/**'] },
      { id: 'web', label: 'Website', kind: 'ui', summary: 'The website.', paths: ['web/**'] },
      { id: 'ios', label: 'iPhone app', kind: 'ui', summary: 'The iPhone app.', paths: ['ios/**'] },
    ],
  } });
  summary = run('scan.mjs', root);
  run('build.mjs', root, '--no-claude-md');
  graph = readGraph(root);
});
after(() => cleanup(root));

test('dotted keys of a method table, and addMethod/register with a dotted name, are endpoints', () => {
  assert.deepEqual(routeKeys(graph), ['CALL /shop.orders.get', 'CALL /shop.orders.list', 'CALL /shop.ping', 'CALL /shop.stats']);
  const list = graph.routes.find((r) => r.p === '/shop.orders.list');
  assert.equal(list.f, 'server/handlers/orders.mjs');
  assert.equal(list.h, 'listOrders');
});

test('a value that is not a function, an undotted name, and dotted keys outside an RPC table are not methods', () => {
  const keys = routeKeys(graph);
  assert.ok(!keys.includes('CALL /shop.orders.label'), 'a string value');
  assert.ok(!keys.some((k) => k.endsWith('/echo')), 'an undotted name');
  assert.ok(!keys.some((k) => k.includes('/app.')), 'defineConfig is not a method table');
});

test('calls by name reach the file that declares the method', () => {
  const rpc = graph.links.filter((l) => l.k === 'http').map((l) => `${l.a.slice(2)} -> ${l.b.slice(2)} ${l.labels.join(', ')}`).sort();
  assert.deepEqual(rpc, [
    'ios/Sources/Api/StatsClient.swift -> server/legacy.mjs CALL /shop.stats',
    'web/api.js -> server/handlers/orders.mjs CALL /shop.orders.list, CALL /shop.orders.get',
    'web/socket.js -> server/legacy.mjs CALL /shop.ping',
  ]);
});

test('client side: literal dotted names only, written-out requests only in a file that speaks JSON-RPC', () => {
  const calls = (src, lang, file) => extract(src, lang, file).calls.filter((c) => c.method === 'CALL').map((c) => c.path);
  assert.deepEqual(calls(FILES['web/api.js'], 'javascript', 'web/api.js'), ['/shop.orders.list', '/shop.orders.get', '/shop.orders.archive']);
  assert.deepEqual(calls(FILES['web/socket.js'], 'javascript', 'web/socket.js'), ['/shop.ping']);
  assert.deepEqual(calls(FILES['web/menu.js'], 'javascript', 'web/menu.js'), []);
  assert.deepEqual(calls("rpc.call(`shop.${name}.list`)", 'javascript', 'a.js'), []);
});

test('Health does not report JSON-RPC methods as open: the caller signs in when the connection opens', () => {
  assert.deepEqual(openEndpoints(graph).filter((k) => k.startsWith('CALL')), []);
});

test('the scan summary counts methods, calls and the methods they reach', () => {
  assert.match(summary, /JSON-RPC {2}4 method\(s\) declared, 5 call\(s\) by name, 4 call->method matches, 4 method\(s\) reached/);
});
