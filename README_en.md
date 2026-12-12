# Taskflow for Qoder

[简体中文](README.md) · [Source and issues](https://github.com/Oak-liuhj/qoder-taskflow) · [Changelog](CHANGELOG.md)

**Persistent task orchestration for Qoder.** Break a complex goal into a task tree and work through it in dependency order. The main session owns goals and decisions; concrete work goes to Qoder's native chat sub-sessions. Progress, verification, results and artifacts are saved durably across turns and restarts.

Current version: **0.2.2** (2026-12-12). Marketplace submission status is recorded in the source repository's marketplace/SUBMISSION.md.

## Features

| Capability | Details |
| --- | --- |
| Persistent task tree | Stable task IDs, hierarchy, dependencies, completion criteria and history, kept across turns and restarts. |
| Incremental edits | Add, change, cancel and reorder tasks from chat; continuing keeps existing results. |
| Main session decides, sub-sessions execute | The main session owns goals, direction and decisions and manages sub-sessions; sub-sessions only execute their assignment and escalate decisions. |
| Native chat delegation | Independent work goes to native visible chat sessions via create_chat_session; sub-sessions claim tasks under their own real identity. |
| Execution records | Observable actions, verification, blockers, final summaries and artifact locations; stale attempts and results are rejected. |
| Session task panel | An MCP Apps panel bound to the current session, showing the tree, status, progress, open decision requests and details. |
| Reliable storage | Per-project ledgers, atomic saves, leased cross-process write locks, and corrupt ledgers preserved. |

## Quick start

Requires **Node.js ≥18.20** available as `node` in PATH (tested on 18.20.8, 20, 22 and 24; Node 18 and 20 are end-of-life, so 22 or a newer LTS is recommended). Runtime dependencies are bundled; no npm install or extra model credentials are needed.

In Qoder Desktop, open **Extensions → Plugins → Add Plugins → Upload Plugin** and select `qoder-taskflow-0.2.2.zip`. Reload as requested and check that the taskflow MCP server, skill and commands are available. Once publicly listed, search for qoder-taskflow and verify the author is Oak-liuhj.

For Qoder products with the plugin CLI, validate and install the extracted directory (use the CLI name and subcommands your product provides):

```sh
qoder plugins validate ./dist/qoder-taskflow
qoder plugins install ./dist/qoder-taskflow --scope local
```

Then, in the project's main chat:

```text
Use Taskflow to implement document import in this project.
Create a persistent task tree and execute it in dependency order.
Delegate independent complex work to native visible chat sessions.
Save actual progress, verification evidence, and results before reporting to the parent.
```

| Command | Purpose |
| --- | --- |
| `/taskflow <goal or change>` | Plan, execute or continue the persistent task tree |
| `/taskflow-status` | Read-only view of the tree, blockers, open decision requests and results |

Ask for "planning only" to defer execution. Existing plans are updated incrementally ("continue unfinished tasks, keep IDs and results", "add validation under T-002"). Ordinary chat checklists and host todos are not written to Taskflow.

## How it works

| Role | Does | Does not |
| --- | --- | --- |
| Main session | Breaks down the goal, plans and adjusts, dispatches tasks, answers decision requests, reviews results | Prefers delegating concrete work; cannot claim or submit results on a sub-session's behalf |
| Sub-session | Claims and executes its assigned task, records progress and verification, saves the final result | Makes no decisions of its own; cannot change, cancel or move its own assignment |

"The main session does not execute work itself" is guided by the skill and prompts, not enforced by the plugin. The decision and permission rules below are enforced by the MCP server on the ledger.

1. When a sub-session hits a decision (unclear requirements, a choice between substantive alternatives, a change of scope or criteria, deleting data, deploying or other irreversible or external actions), it calls `taskflow_ask` with the question, options, its recommendation and impact, and stops the affected work.
2. The main session records its answer with `taskflow_decide` and sends it back, asking the user first when the answer would change the user's goal.
3. The sub-session reads the decision and continues accordingly. It cannot report completion while a request is unanswered.
4. Requests are bound to the current attempt and expire when that attempt is invalidated. Open requests appear in the task panel.

Delegation defaults to depth 2 and two concurrent tasks across the tree (set `TASKFLOW_MAX_CONCURRENT` to override); a task waiting on children can release its slot with `taskflow_wait`. The parent receives native supervise callbacks and acknowledges persisted results. The plugin discovers host tools before using them and never replaces missing native chat tools with an embedded agent. To continue an old plan in a new session, call `taskflow_attach` with the old root session ID.

Open the panel from **Open sidebar → More tools / + → Apps → 任务**. Planning also renders it inline. Without MCP Apps support, `taskflow_status` still returns structured state.

## MCP tools

| Group | Tools |
| --- | --- |
| View | `taskflow_status`, `taskflow_panel`, `taskflow_notifications` |
| Plan | `taskflow_plan`, `taskflow_attach`, `taskflow_add`, `taskflow_update`, `taskflow_cancel`, `taskflow_reorder`, `taskflow_focus` |
| Execute | `taskflow_start`, `taskflow_claim`, `taskflow_assess`, `taskflow_progress`, `taskflow_complete`, `taskflow_wait`, `taskflow_resume`, `taskflow_pause` |
| Decide | `taskflow_ask` (sub-session asks), `taskflow_decide` (main session only) |

## Storage and compatibility

Project ledgers live under `QODER_PLUGIN_DATA/projects/<path SHA256>/taskflow.json`, with a fallback to `~/.qoder/taskflow`. Back up plugin data before removal. Hooks provide real host session identities and project paths; missing paths and ambiguous project identities are rejected. The plugin does not read model keys or modify host binaries, databases or global configuration. Tool results expose ledger records to the current Qoder conversation.

The plugin does not pin a Qoder version in its manifest or runtime and does not perform host-version checks. It uses the public Plugin, Hooks, MCP stdio, MCP Apps, and native-chat capabilities that the installed Qoder environment exposes. Prior real-host verification on Qoder Desktop **0.5.14 stable** is historical evidence only, not a minimum or maximum version requirement. Automated release verification is documented in the source repository's docs/qoder-adaptation.md. Recursive native chats, cross-device execution and real interrupted-run recovery still need host testing. Fixed chat-header buttons and native sidebar indentation require host APIs.

## UI languages

The panel ships English (default) and Chinese (`zh-CN`). The UI follows the
browser locale; append `?lang=<tag>` to the panel URL to force one. Adding a
language is a JSON-only change: copy `src/qoder/locales/en.json` to
`<tag>.json`, translate, run `npm test`. See [docs/i18n.md](docs/i18n.md).

## Development

Building requires Node.js ≥20.

```sh
npm ci --ignore-scripts
npm run check
```

This builds and checks `dist/qoder-taskflow-0.2.2.zip`, the unpacked plugin directory, package hashes and bundled license notices. Use `npm run build` to build only. See docs/DEVELOPMENT.md and docs/PUBLISHING.md in the source repository.

Community plugin. Apache-2.0 project source; bundled dependency licenses are included in THIRD_PARTY_NOTICES.txt.
