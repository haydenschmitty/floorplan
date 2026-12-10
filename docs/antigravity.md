# Floorplan in Antigravity

Floorplan works in [Antigravity](https://antigravity.google) the same way it works in Claude Code and Codex: the same skill, scripts and map, on your own Antigravity sign-in. There are no API keys to set up.

## What you need

- Antigravity: the Antigravity CLI (`agy`) or Antigravity App, signed in with your account (`agy login`).
- [Node.js](https://nodejs.org) 18 or newer.

## Install

**From a terminal**, with the [Antigravity CLI](https://antigravity.google/docs/getting-started):

```bash
agy plugin install https://github.com/johnkattenhorn/floorplan
```

Or from a local clone:

```bash
agy plugin install /path/to/floorplan
```

Check that it is installed and enabled:

```bash
agy plugin list
```

## Make your first map

Open your project in Antigravity and ask in plain words:

> Draw a floorplan of this codebase

To call the skill by name, type `/floorplan`. Everything after that is the same as in Claude Code ([Getting started](getting-started.md#make-your-first-map)): Antigravity scans the code, describes every part, file and web request, builds the map and opens it. Later, "update the floorplan" re-reads only what changed.

When Antigravity opens the map, `open.mjs` starts the map's local server in the background. If your terminal sandbox blocks background servers or network access, approve running `open.mjs` outside the sandbox, or start the server yourself from the project folder:

```bash
node floorplan/serve.mjs
```

## Asking questions on the map

The map's Ask bar runs your own Antigravity CLI on your computer: `agy` in headless `stream-json` mode with `--sandbox` and session-only read-only permissions (`--settings` denying file writes, web fetches, MCP calls, and generated map files while allowing `node floorplan/query.mjs`). It reads the map and your source to answer, and can't change any files. Follow-up questions resume the same Antigravity conversation via `--conversation`.

The server uses whichever agent built the map, and falls back to the others if that one isn't installed. To choose Antigravity explicitly:

```bash
node floorplan/serve.mjs --engine antigravity
```

It finds `agy` on your PATH or in `~/.local/bin`. If yours is somewhere else, pass `--antigravity /path/to/agy` (or `--agy /path/to/agy`). `--model <name>` picks the model; otherwise your Antigravity settings decide.

## What's different from Claude Code

- **No notes file.** In Claude Code, Floorplan can keep a short note in `CLAUDE.local.md` (personal and never committed, and only if you say yes) that points future sessions at the map. Like Codex, Antigravity has no personal, uncommitted project notes file (`AGENTS.md` is shared with your team), so in Antigravity Floorplan leaves your project's notes alone.
- **No Claude app.** Publishing the map to the Claude app is a Claude feature. In Antigravity the map opens in your browser, served from your computer.
- **"Fix with Antigravity".** The Health panel's ready-made fix prompts are for pasting into Antigravity. On a [blueprint](getting-started.md#plan-something-you-havent-built-yet), the same goes for **Build this with Antigravity**, and the Ask bar's **Change** switch runs `agy` in read-only headless mode too: Antigravity replies with the updated plan, and the map's server validates and saves it.

## Update or remove it

```bash
agy plugin uninstall floorplan
agy plugin install /path/to/floorplan
```

Your maps stay in each project's `floorplan/` folder until you delete them.
