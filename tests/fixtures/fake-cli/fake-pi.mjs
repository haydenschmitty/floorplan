// Stands in for `pi` in tests: answers --version, and for a run logs its arguments and the stdin prompt to
// $FAKE_LOG, then prints the JSON-mode events a real `pi --mode json` run would (session header, one tool
// call, the final assistant message, settled). $FAKE_PI_MODE_FILE, when set, names a file whose contents
// pick the run's ending: "ok" (the default) answers in the schema; "error" ends the run on an errored
// message that still settles un-aborted, the shape serve.mjs must report instead of answering.
import fs from 'node:fs';

const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('0.1.0 (Pi, test)'); process.exit(0); }
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, input }) + '\n');
  const modeFile = process.env.FAKE_PI_MODE_FILE;
  const mode = modeFile && fs.existsSync(modeFile) ? fs.readFileSync(modeFile, 'utf8').trim() : 'ok';
  const out = (ev) => console.log(JSON.stringify(ev));
  out({ type: 'session', version: 3, id: 'test-session', timestamp: new Date().toISOString(), cwd: process.cwd() });
  out({ type: 'agent_start' });
  out({ type: 'turn_start' });
  if (mode === 'error') {
    const msg = { role: 'assistant', content: [], stopReason: 'error', timestamp: Date.now() };
    out({ type: 'message_start', message: msg });
    out({ type: 'message_end', message: msg });
    out({ type: 'agent_end', messages: [msg], willRetry: false });
    out({ type: 'agent_settled', aborted: false });
    return;
  }
  const answer = JSON.stringify({ title: 'Test answer', answer: 'ok', items: [], steps: [], followups: [] });
  const msg = { role: 'assistant', content: [{ type: 'text', text: answer }], stopReason: 'stop', timestamp: Date.now() };
  out({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'bash', args: { command: 'node floorplan/query.mjs overview' } });
  out({ type: 'message_start', message: msg });
  out({ type: 'message_end', message: msg });
  out({ type: 'turn_end', message: msg, toolResults: [] });
  out({ type: 'agent_end', messages: [msg], willRetry: false });
  out({ type: 'agent_settled', aborted: false });
});
