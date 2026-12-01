// Vercel Functions outside Next.js: each file in a project's api/ folder is an endpoint at /api/<path> (index at its
// folder's address, [id] a parameter), _ folders hold shared code, the method is any unless the handler checks
// req.method, the website's requests reach them, and Health judges each by its own code.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lib, makeProject, run, readGraph, routeKeys, openEndpoints, cleanup } from './helpers.mjs';

const { vercelFunctionRoutes, checkedMethods } = await lib('vercel-functions.mjs');

let root, graph, summary;
before(() => {
  root = makeProject({
    'package.json': JSON.stringify({ name: 'site', dependencies: { stripe: '^17.0.0' } }),
    'vercel.json': JSON.stringify({ cleanUrls: true }),
    // the website
    'src/contact-form.js': [
      `export async function send(form) {`,
      `  const res = await fetch('/api/contact', { method: 'POST', body: JSON.stringify(form) });`,
      `  return res.ok;`,
      `}`,
    ].join('\n'),
    'src/orders.js': [
      `export const list = (token) => fetch('/api/orders', { headers: { Authorization: 'Bearer ' + token } });`,
      'export const remove = (id) => fetch(`/api/orders/${id}`, { method: "DELETE" });',
    ].join('\n'),
    // a contact form: answers POST only
    'api/contact.js': [
      `import { sendMail } from './_lib/mail.js';`,
      ``,
      `export default async function handler(req, res) {`,
      `  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });`,
      `  await sendMail(req.body);`,
      `  res.status(200).json({ ok: true });`,
      `}`,
    ].join('\n'),
    // Stripe's notices: any method, checked by Stripe's signature
    'api/stripe-webhook.js': [
      `const Stripe = require('stripe');`,
      `const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);`,
      ``,
      `module.exports = async (req, res) => {`,
      `  const event = stripe.webhooks.constructEvent(await rawBody(req), req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);`,
      `  res.json({ received: event.id });`,
      `};`,
    ].join('\n'),
    // index answers at its folder's address; named exports are Vercel's web signature, and this one checks the caller
    'api/orders/index.ts': [
      `export async function GET(request: Request) {`,
      `  if (!request.headers.get('authorization')) return new Response('Unauthorized', { status: 401 });`,
      `  return Response.json([]);`,
      `}`,
    ].join('\n'),
    // a parameter in the path, a switch on the method, and no check at all
    'api/orders/[id].ts': [
      `import type { VercelRequest, VercelResponse } from '@vercel/node';`,
      `import { db } from '../_lib/db';`,
      ``,
      `async function handler(req: VercelRequest, res: VercelResponse) {`,
      `  switch (req.method) {`,
      `    case 'GET': return res.json(await db.find(req.query.id));`,
      `    case 'DELETE': await db.remove(req.query.id); return res.status(204).end();`,
      `    default: return res.status(405).end();`,
      `  }`,
      `}`,
      `export default handler;`,
    ].join('\n'),
    'api/_lib/db.ts': `export const db = { find: async (id: string) => ({ id }), remove: async (id: string) => {} };`,
    'api/_lib/mail.js': `export async function sendMail(body) { return body; }`,
  }, { arch: {
    project: { name: 'vercel', summary: 'Test fixture.' },
    nodes: [
      { id: 'web', label: 'Website', kind: 'ui', summary: 'The website.', paths: ['src/**'] },
      { id: 'api', label: 'Functions', kind: 'service', summary: 'The Vercel Functions.', paths: ['api/**'] },
    ],
  } });
  summary = run('scan.mjs', root);
  run('build.mjs', root, '--no-claude-md');
  graph = readGraph(root);
});
after(() => cleanup(root));

test('each file in api/ is an endpoint at /api/<path>, with the methods its handler checks', () => {
  assert.deepEqual(routeKeys(graph), [
    'ANY /api/stripe-webhook', 'DELETE /api/orders/[id]', 'GET /api/orders', 'GET /api/orders/[id]', 'POST /api/contact',
  ]);
  const r = graph.routes.find((x) => x.p === '/api/contact');
  assert.equal(`${r.f}:${r.l}`, 'api/contact.js:3');
  assert.equal(graph.routes.find((x) => x.p === '/api/orders/[id]').l, 4);
  assert.match(summary, /VERCEL FUNCTIONS {2}4 function\(s\), 5 endpoint\(s\) under \/api/);
});

test("the website's requests reach the functions", () => {
  const http = graph.links.filter((l) => l.k === 'http').map((l) => `${l.a.slice(2)} -> ${l.b.slice(2)}`).sort();
  assert.deepEqual(http, [
    'src/contact-form.js -> api/contact.js',
    'src/orders.js -> api/orders/[id].ts',
    'src/orders.js -> api/orders/index.ts',
  ]);
});

test('Health judges each function by its own code, and none of them looks unused', () => {
  // orders/index checks the caller, the webhook checks Stripe's signature, and a contact form is public on purpose
  assert.deepEqual(openEndpoints(graph), ['DELETE /api/orders/[id]', 'GET /api/orders/[id]']);
  assert.ok(!graph.health.issues.some((i) => i.kind === 'stripe-webhook'));
  const unused = graph.health.issues.filter((i) => i.kind === 'unused-file').flatMap((i) => i.items);
  assert.ok(!unused.some((id) => id.startsWith('f:api/') && !id.includes('/_lib/')), unused.join(', '));
  const checked = graph.health.checked.find((c) => c.check === 'endpoints');
  assert.equal(checked.checked, true, checked.text);
});

test('the method is any unless the handler compares it with a name', () => {
  assert.deepEqual(checkedMethods(`if (req.method !== "POST") return res.status(405).end();`), ['POST']);
  assert.deepEqual(checkedMethods(`if ('GET' === request.method) {}\nelse if (request.method === 'PUT') {}`).sort(), ['GET', 'PUT']);
  assert.deepEqual(checkedMethods(`if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).end();`).sort(), ['GET', 'HEAD']);
  // a preflight answered on its own leaves every other method to the rest of the handler
  assert.deepEqual(checkedMethods(`if (req.method === 'OPTIONS') return res.status(204).end();\nres.json({});`), []);
  // a check in a comment, or on another object's method, isn't one
  assert.deepEqual(checkedMethods(`// if (req.method !== 'POST') return;\nif (payment.method === 'card') {}\nres.json({});`), []);
});

test('only a project-level api/ folder counts, a file there needs vercel.json or a handler, and modules are left alone', () => {
  const src = {
    // a plain project without vercel.json: handlers count, other files don't
    'web/package.json': '{}',
    'web/api/hello.ts': `export default function hello(req: VercelRequest, res: VercelResponse) { res.send('hi'); }`,
    'web/api/util.ts': `export const util = 1;`,
    'web/api/v1/status/index.js': `async function handler(req, res) { res.json({}); }\nmodule.exports = handler;`,
    'web/api/_lib/auth.js': `export default function (req, res) {}`,
    'web/api/types.d.ts': `export default function (req: Req, res: Res): void;`,
    'web/api/.hidden/x.js': `export default (req, res) => {};`,
    // a folder named api deeper in the code is an app's own module folder, not Vercel's
    'web/src/api/users.js': `module.exports = (req, res) => res.json([]);`,
    // a Next.js app's api/ folder is Next's business
    'next/package.json': '{}',
    'next/next.config.js': 'module.exports = {};',
    'next/api/a.js': `export default (req, res) => res.json({});`,
    // with vercel.json every file counts, except one the project's own code imports
    'site/vercel.json': '{}',
    'site/api/plain.js': `const ok = 1;\nmodule.exports = wrap(ok);`,
    'site/api/helper.js': `module.exports = (req, res) => {};`,
    'site/server.js': `const helper = require('./api/helper');`,
  };
  const routes = [];
  const imports = [{ from: 'site/server.js', to: 'site/api/helper.js' }];
  vercelFunctionRoutes(Object.keys(src).map((path) => ({ path })), routes, (p) => src[p], { imports });
  assert.deepEqual(routes.map((r) => `${r.method} ${r.path} ${r.file}:${r.line}`), [
    'ANY /api/hello web/api/hello.ts:1',
    'ANY /api/v1/status web/api/v1/status/index.js:1',
    'ANY /api/plain site/api/plain.js:2',
  ]);
});
