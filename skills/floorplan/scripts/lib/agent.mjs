// Which coding agent is running the skill: Claude Code, Codex or Antigravity. The map records it, so its
// Ask bar and "Fix with …" prompts name the right one, and serve.mjs answers through the same CLI.
// --agent <name> (or FLOORPLAN_AGENT) decides; otherwise each agent is recognised by the variables it sets
// for every command it runs, and anything else is taken to be Claude Code. Adding an agent is an entry here.
// "none" is for maps made without an agent session (in CI, in scripts, from your own tooling): the map then
// names no agent in its prompts. Unattended mode (FLOORPLAN_UNATTENDED=1) implies it unless one is named.
import { isUnattended } from './common.mjs';

const DETECT = {
  claude: () => false, // the default
  codex: (env) => !!(env.CODEX_THREAD_ID || env.CODEX_SESSION_ID),
  antigravity: (env) => !!(env.ANTIGRAVITY_AGENT || env.ANTIGRAVITY_CONVERSATION_ID || env.ANTIGRAVITY_APP_DATA_DIR),
  none: () => false, // only when asked for, or in unattended mode
};
export const AGENTS = Object.keys(DETECT);

export function detectAgent(args = {}, env = process.env) {
  const v = String(args.agent || env.FLOORPLAN_AGENT || '').toLowerCase();
  if (AGENTS.includes(v)) return v;
  if (isUnattended(env)) return 'none';
  return AGENTS.find((a) => DETECT[a](env)) || 'claude';
}

const CLI_INFO = {
  claude: { label: 'the Claude Code CLI', cmd: 'claude', re: /claude/i },
  codex: { label: 'Codex', cmd: 'codex', re: /codex/i },
  antigravity: { label: 'Antigravity', cmd: 'agy', re: /antigravity|agy/i },
};
/**
 * What the CLI answering the map's questions is called, for open.mjs: its usual name, or, when its --version
 * names another program (a wrapper installed under the same command, `devin 3000.11.238` answering to
 * `claude`), that program, so the label never claims Claude Code, Codex or Antigravity for something else.
 */
export function cliLabel(engine, version = '') {
  const info = CLI_INFO[engine] || CLI_INFO.claude;
  const v = String(version || '').trim();
  const named = /^([A-Za-z][\w.-]{0,40})\s+v?\d/.exec(v)?.[1];
  if (!named || info.re.test(v)) return info.label;
  return `${named}, found as the ${info.cmd} command`;
}
