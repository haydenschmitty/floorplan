// Fastify: plugins mounted with app.register(plugin, { prefix }) put their routes under that prefix,
// nested registers compose, and the website's requests reach the right plugin.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, lib, makeProject, run, readGraph, routeKeys, cleanup } from './helpers.mjs';

const { extract } = await lib('extract.mjs');
const { findIssues } = await lib('health.mjs');

let root, graph;
before(() => {
  root = makeProject({}, { arch: {
    project: { name: 'fastify-app', summary: 'Test fixture.' },
    nodes: [
      { id: 'web', label: 'Website', kind: 'ui', summary: 'The website.', paths: ['web/**'] },
      { id: 'api', label: 'Server', kind: 'service', summary: 'The Fastify server.', paths: ['api/**'] },
    ],
  } });
  fs.cpSync(path.join(REPO, 'tests', 'fixtures', 'fastify-app'), root, { recursive: true });
  run('scan.mjs', root);
  run('build.mjs', root, '--no-claude-md');
  graph = readGraph(root);
});
after(() => cleanup(root));

test('register(plugin, { prefix }) is a mount: imported by name, by import() or by require()', () => {
  const r = extract([
    `import ticketRoutes from './routes/tickets.js';`,
    `import { inviteRoutes as invites } from './routes/invites.js';`,
    `const legacy = require('./routes/legacy');`,
    `async function local(app) { app.get('/x', h) }`,
    `await app.register(ticketRoutes, { prefix: '/api/tickets' });`,
    `await app.register(invites, {`,
    `  prefix: '/api/invites',`,
    `});`,
    `app.register(import('./routes/health.js'), { prefix: '/health' });`,
    `app.register(require('./routes/legacy'), { prefix: '/legacy' });`,
    `app.register(ticketRoutes);`,
    `app.register(local, { prefix: '/local' });`,
    `app.register(cors, { origin: true });`,
    'app.register(ticketRoutes, { prefix: `/v${n}` });',
  ].join('\n'), 'typescript', 'api/app.ts');
  // a plugin with no prefix sits under its parent's (an empty mount); a plugin defined in the same
  // file, a register without a plugin of ours (cors) and a prefix built at run time are left alone
  assert.deepEqual(r.mounts.map((m) => `${m.prefix} ${m.var || m.spec}`), [
    '/api/tickets ticketRoutes', '/api/invites invites', '/health ./routes/health.js', '/legacy ./routes/legacy', ' ticketRoutes',
  ]);
  // and a prefix isn't mistaken for a request the file makes
  assert.deepEqual(r.calls, []);
});

test('endpoints get the prefix their plugin is registered under, through nested registers with or without a prefix', () => {
  assert.deepEqual(routeKeys(graph), [
    'GET /api/v1/buildings', 'GET /api/v1/buildings/:buildingId/faq', 'GET /api/v1/buildings/:buildingId/notes', 'GET /api/v1/invites', 'GET /api/v1/tickets',
    'GET /api/v1/tickets/:id', 'GET /health', 'POST /api/v1/invites/accept', 'POST /api/v1/tickets/:id/accept',
  ]);
});

test("the website's requests reach the plugin that answers them", () => {
  const http = graph.links.filter((l) => l.k === 'http').map((l) => `${l.a.slice(2)} -> ${l.b.slice(2)} ${l.labels.join(', ')}`).sort();
  assert.deepEqual(http, [
    'web/src/api.ts -> api/src/routes/buildings/faq.ts GET /api/v1/buildings/:buildingId/faq',
    'web/src/api.ts -> api/src/routes/invites.ts POST /api/v1/invites/accept',
    'web/src/api.ts -> api/src/routes/tickets.ts GET /api/v1/tickets, POST /api/v1/tickets/:id/accept',
  ]);
});

const typedRoutes = [
  "import Fastify from 'fastify';",
  'const service = Fastify();',
  "service.post('/demo/control', { preHandler: requireAuth }, handler);",
  "service.post<{ Body: { value: string } }>('/demo/simple', { preHandler: requireAuth }, handler);",
  'service.post<{',
  '  Body: Array<Promise<string>>;',
  '  Mapper: <T>(value: T) => Promise<T>;',
  "  Tag: 'a > b';",
  '}>(',
  "  '/demo/nested',",
  '  { schema: { onRequest: decoyGuard },',
  '    onRequest: [logAccess, service.authenticate] },',
  '  handler,',
  ');',
  "service.post<Payload>('/demo/public', { schema: { preHandler: requireAuth } }, handler);",
  "service.post<Payload>('/demo/other-public', requireAuth); service.post<Payload>('/demo/neighbor', { preValidation: requireUser }, handler);",
  "service.get('/demo/ordinary-public', handler);",
  "service.get<Payload>('/demo/outgoing', () => fetch('/api/client-call'));",
  "client.post<Payload>('/api/client-shorthand', payload);",
  "service.post<Payload>(path, handler);",
  "service.post<Payload>('/demo/' + name, handler);",
  'service.post<Payload>(`/demo/${name}`, handler);',
  "service.post<Outer<Inner>('/demo/unclosed', handler);",
  "service.post<{ Body: string ] }>('/demo/mismatched', handler);",
  "service.post<Payload>('/demo/after', handler);",
].join('\n');
const typedInventory = [
  ['control', 3, 'POST', 'requireAuth'],
  ['simple', 4, 'POST', 'requireAuth'],
  ['nested', 5, 'POST', 'authenticate'],
  ['public', 15, 'POST'],
  ['other-public', 16, 'POST'],
  ['neighbor', 16, 'POST', 'requireUser'],
  ['ordinary-public', 17, 'GET'],
  ['outgoing', 18, 'GET'],
  ['after', 25, 'POST'],
];

test('typed shorthand routes keep their receiver and starting line without counting their paths as requests', () => {
  const { routes, calls } = extract(typedRoutes, 'typescript', 'api/app.ts');
  assert.deepEqual(routes.map((r) => [r.path, r.line, r.method, r.var]),
    typedInventory.map(([p, line, method]) => ['/demo/' + p, line, method, 'service']));
  assert.ok(calls.some((c) => c.path === '/api/client-call'));
  assert.ok(calls.some((c) => c.path === '/api/client-shorthand' && c.method === 'POST'));
  assert.ok(calls.every((c) => !typedInventory.some(([p]) => c.path === '/demo/' + p)));
});

test('Health reads a typed shorthand route’s own lifecycle options', () => {
  // Supply the complete route list to exercise Health independently of route extraction.
  const routes = typedInventory.map(([p, line, method]) => ({ path: '/demo/' + p, line, method, var: 'service' }));
  const issues = findIssues(typedRoutes, { lang: 'typescript', path: 'api/app.ts', category: 'code', routes })
    .filter((r) => r.k === 'route');
  assert.deepEqual(issues.map((r) => [r.line, r.guard, r.via]),
    typedInventory.map(([, line, , guard]) => [line, guard, guard ? 'middleware' : undefined]));
});

test('ordinary route shorthand still accepts TypeScript assertions and interpolated paths', () => {
  const src = [
    "app.get('/demo/constant' as const, handler);",
    'app.get(`/demo/${id}`, handler);',
  ].join('\n');
  assert.deepEqual(extract(src, 'typescript', 'api/app.ts').routes.map((r) => r.path),
    ['/demo/constant', '/demo/${id}']);
});

test('Health reads hooks independently of the size of a typed shorthand handler', () => {
  const longHandler = 'async (req, reply) => {\n' + '  await doWork();\n'.repeat(300) + '}';
  const src = [
    "app.post<T>('/demo/long', { preHandler: requireAuth }, " + longHandler + ');',
    "app.post<T>('/demo/inline', async (req, reply) => { if (!req.user) reply.status(401); });",
    "app.post<T>('/demo/open', handler);",
  ].join('\n');
  const routes = extract(src, 'typescript', 'api/app.ts').routes;
  const issues = findIssues(src, { lang: 'typescript', path: 'api/app.ts', category: 'code', routes })
    .filter((r) => r.k === 'route');
  assert.deepEqual(issues.map((r) => [r.guard, r.via]),
    [['requireAuth', 'middleware'], [undefined, 'inline'], [undefined, undefined]]);
});

test('Health inspects the final typed handler with variable or literal options', () => {
  const src = [
    "app.post<T>('/demo/variable', opts, async (req, reply) => { if (!req.user) reply.status(401); },);",
    "app.post<T>('/demo/literal', {}, async (req, reply) => { if (!req.user) reply.status(401); });",
    "app.post<T>('/demo/signed', opts, req => verifyWebhook(req));",
    "app.post<T>('/demo/public', signedOptions, handler);",
  ].join('\n');
  const routes = extract(src, 'typescript', 'api/app.ts').routes;
  const issues = findIssues(src, { lang: 'typescript', path: 'api/app.ts', category: 'code', routes })
    .filter((r) => r.k === 'route');
  assert.deepEqual(issues.map((r) => [r.via, !!r.signed]),
    [['inline', false], ['inline', false], ['inline', true], [undefined, false]]);
});
