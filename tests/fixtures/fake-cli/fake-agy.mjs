// Stands in for `agy` in tests: answers --version, and for stream-json mode logs its arguments,
// parsed stdin message, settings, and output schema to $FAKE_LOG, then prints the NDJSON events a real
// Antigravity CLI run emits. A prompt containing "SIGNED-OUT" fails with an authentication error.
import fs from 'node:fs';

const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('1.5.28'); process.exit(0); }
let raw = '';
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  const schemaFile = args[args.indexOf('--json-schema') + 1];
  const settingsRaw = args[args.indexOf('--settings') + 1];
  const msg = JSON.parse(raw.trim());
  const input = String(msg?.message?.content || '');
  const schema = schemaFile && fs.existsSync(schemaFile) ? JSON.parse(fs.readFileSync(schemaFile, 'utf8')) : null;
  const settings = settingsRaw ? JSON.parse(settingsRaw) : null;
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, msg, input, schema, settings }) + '\n');
  const out = (ev) => console.log(JSON.stringify(ev));
  const convId = args.includes('--conversation') ? args[args.indexOf('--conversation') + 1] : 'agy-conv-1234';
  out({ event: 'init', conversation_id: convId, init: { cwd: process.cwd(), tools: ['view_file', 'run_command'], permission_mode: 'request-review', json_schema: schema } });
  out({ event: 'step_update', step_update: { conversation_id: convId, step_index: 0, state: 'DONE', step_type: 'user_input' } });
  if (input.includes('SIGNED-OUT')) {
    out({ event: 'result', result: { conversation_id: convId, status: 'ERROR', response: '', error: 'authentication required: run agy login' } });
    return;
  }
  // a change to a blueprint: answer with the next reply in $FAKE_CHANGES (a JSON array), one per run
  if (process.env.FAKE_CHANGES && schema?.properties?.architecture) {
    const replies = JSON.parse(fs.readFileSync(process.env.FAKE_CHANGES, 'utf8'));
    const counter = process.env.FAKE_CHANGES + '.n';
    const n = fs.existsSync(counter) ? +fs.readFileSync(counter, 'utf8') : 0;
    fs.writeFileSync(counter, String(n + 1));
    out({ event: 'step_update', step_update: { conversation_id: convId, step_index: 1, state: 'ACTIVE', step_type: 'tool', tool_name: 'view_file', tool_info: { name: 'view_file', parameters: { AbsolutePath: 'floorplan/plan.json' } } } });
    out({ event: 'step_update', step_update: { conversation_id: convId, step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'view_file', tool_info: { name: 'view_file', parameters: { AbsolutePath: 'floorplan/plan.json' } } } });
    const reply = replies[Math.min(n, replies.length - 1)];
    out({ event: 'result', result: { conversation_id: convId, status: 'SUCCESS', response: JSON.stringify(reply), structured_output: reply } });
    return;
  }
  out({ event: 'step_update', step_update: { conversation_id: convId, step_index: 1, state: 'ACTIVE', step_type: 'tool', tool_name: 'run_command', tool_info: { name: 'run_command', parameters: { CommandLine: 'node floorplan/query.mjs find "refund"' } } } });
  out({ event: 'step_update', step_update: { conversation_id: convId, step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'run_command', tool_info: { name: 'run_command', parameters: { CommandLine: 'node floorplan/query.mjs find "refund"' } } } });
  out({ event: 'step_update', step_update: { conversation_id: convId, step_index: 2, state: 'ACTIVE', step_type: 'tool', tool_name: 'view_file', tool_info: { name: 'view_file', parameters: { AbsolutePath: 'shop-api/routes/orders.js' } } } });
  out({ event: 'step_update', step_update: { conversation_id: convId, step_index: 2, state: 'DONE', step_type: 'tool', tool_name: 'view_file', tool_info: { name: 'view_file', parameters: { AbsolutePath: 'shop-api/routes/orders.js' } } } });
  const answer = {
    title: 'Refunds', answer: 'Refunds go through [[f:shop-api/routes/orders.js]].',
    items: [{ id: 'f:shop-api/routes/orders.js', note: 'Holds the refund endpoint.' }], steps: [], followups: ['Who can ask for one?'],
  };
  out({ event: 'result', result: { conversation_id: convId, status: 'SUCCESS', response: JSON.stringify(answer), structured_output: answer } });
});
