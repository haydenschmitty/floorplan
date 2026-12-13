// Pi: the skill notices when Pi is running it, the map records it, and serve.mjs answers the Ask bar
// through `pi --mode json --no-session`, with the read-only tool list Pi's CLI allows and the limits
// docs/pi.md states plainly.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { REPO, shopApp, run, readGraph, cleanup, lib } from './helpers.mjs';

const { detectAgent, cliLabel } = await lib('agent.mjs');
const FAKE_PI = path.join(REPO, 'tests', 'fixtures', 'fake-cli', 'fake-pi.mjs');

test('Pi is recognised by the variables it sets for every command', () => {
  assert.equal(detectAgent({}, { PI_CODING_AGENT: 'true' }), 'pi');
  assert.equal(detectAgent({}, { PI_SESSION_ID: 'abc' }), 'pi');
  assert.equal(detectAgent({}, {}), 'claude');
  assert.equal(detectAgent({}, { CLAUDECODE: '1' }), 'claude');
});

test('--agent and FLOORPLAN_AGENT decide for Pi too, and the label is the Pi CLI', () => {
  assert.equal(detectAgent({ agent: 'pi' }, {}), 'pi');
  assert.equal(detectAgent({}, { FLOORPLAN_AGENT: 'pi', CODEX_THREAD_ID: 'abc' }), 'pi');
  assert.equal(cliLabel('pi', '0.4.0 (Pi)'), 'the Pi CLI');
  assert.equal(cliLabel('pi', ''), 'the Pi CLI');
});

test('a map built under Pi records it, and leaves the project notes alone', () => {
  const root = shopApp();
  try {
    run('scan.mjs', root);
    const out = run('build.mjs', root, '--agent', 'pi');
    assert.equal(readGraph(root).meta.agent, 'pi');
    assert.match(out, /AGENT {2}Pi/);
    assert.ok(!fs.existsSync(path.join(root, 'CLAUDE.local.md')), 'no CLAUDE.local.md');
    assert.ok(!fs.existsSync(path.join(root, 'AGENTS.md')), 'no AGENTS.md');
  } finally { cleanup(root); }
});

let root, server, base, token, log;
before(async () => {
  root = shopApp();
  run('scan.mjs', root);
  run('build.mjs', root, '--agent', 'pi', '--no-claude-md');
  log = path.join(root, 'fake-pi-log.jsonl');
  const port = 20000 + Math.floor(Math.random() * 20000);
  // only the fake Pi answers: Claude Code and Codex are pointed at a CLI that does not exist
  server = spawn(process.execPath, [path.join(root, 'floorplan', 'serve.mjs'), '--port', String(port), '--no-open'], {
    cwd: root,
    env: { ...process.env, FLOORPLAN_CLAUDE: path.join(root, 'no-such-cli'), FLOORPLAN_CODEX: path.join(root, 'no-such-cli'),
      FLOORPLAN_PI: FAKE_PI, FAKE_LOG: log, FAKE_PI_MODE_FILE: path.join(root, 'fake-pi-mode'), FLOORPLAN_NO_PROMPTS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  base = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`server didn't start: ${out}`)), 20000);
    server.stdout.on('data', (d) => { out += d; const m = /Floorplan: (http:\/\/\S+)/.exec(out); if (m) { clearTimeout(timer); resolve(m[1]); } });
    server.on('exit', (code) => reject(new Error(`server exited (${code}): ${out}`)));
  });
  token = /"token":"([0-9a-f]+)"/.exec(await (await fetch(base + '/')).text())?.[1];
});
after(async () => {
  // wait for the server to exit first: on Windows its working folder can't be removed while it runs
  if (server && server.exitCode === null) await new Promise((resolve) => { server.once('exit', resolve); server.kill(); });
  cleanup(root);
});

test('the served page knows the Pi CLI answers questions', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /"engine":"pi"/);
  assert.match(html, /"cli":true/);
});

const askOnce = async (question, session) => {
  const r = await fetch(base + '/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-floorplan-token': token },
    body: JSON.stringify(session ? { question, session } : { question }),
  });
  const sse = await r.text();
  const m = /event: answer\ndata: (.+)/.exec(sse);
  assert.ok(m, `no answer event in: ${sse.slice(0, 400)}`);
  return JSON.parse(m[1]);
};

test('a question is answered through `pi --mode json`, read-only and ephemeral', async () => {
  const answer = await askOnce('What draws the data?');
  assert.equal(answer.title, 'Test answer');
  assert.ok(answer.session, 'carries a session id for follow-ups');
  const call = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n')[0]);
  assert.deepEqual(call.args.slice(0, 4), ['--mode', 'json', '--no-session', '--append-system-prompt']);
  const tools = (call.args[call.args.indexOf('--tools') + 1] || '').split(',');
  assert.ok(tools.includes('read') && tools.includes('bash'), 'the read-only selection');
  assert.ok(!tools.includes('write') && !tools.includes('edit'), 'no write or edit tools');
  assert.match(call.input, /What draws the data\?/);
});

test('a follow-up carries the earlier conversation, as with Codex', async () => {
  const first = await askOnce('What draws the data?');
  assert.ok(first.session, 'the answer carries a session id');
  const second = await askOnce('And the viewer?', first.session);
  assert.equal(second.session, first.session, 'the follow-up keeps the same session id');
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const last = calls[calls.length - 1];
  assert.match(last.input, /Earlier in this conversation/);
  assert.match(last.input, /What draws the data\?/);
  assert.match(last.input, /And the viewer\?/);
});

test('a run that ends errored is reported, not answered with nothing', async () => {
  const modeFile = path.join(root, 'fake-pi-mode');
  fs.writeFileSync(modeFile, 'error');
  const r = await fetch(base + '/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-floorplan-token': token },
    body: JSON.stringify({ question: 'Will this be reported?' }),
  });
  const sse = await r.text();
  assert.match(sse, /event: failure/);
  assert.match(sse, /Pi ended the run \(error\)/);
  fs.writeFileSync(modeFile, 'ok');
  assert.equal((await askOnce('And now?')).title, 'Test answer', 'the next run answers again');
});
