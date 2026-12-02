---
name: backend-switching
description: 回答“换个后端跑”“让 Lisa 用 codex”“切换后端”——切换驱动 Ralph 或 Lisa 的 coding-agent CLI。不负责：看当前状态走 view-status；远程通知渠道走 remote-interaction。
triggers:
  - "switch backend"
  - "change the CLI backend"
  - "use ccl / codex / claude / margay / kimi / pi for ralph or lisa"
  - "add a backend"
  - "切换后端"
  - "which backend"
invokes: [backend, doctor, exec-env, start]
---

# Backend switching (Backend Registry — backend-registry-any-cli)

Ralph and Lisa each launch a coding-agent CLI. Which CLI is configurable **per role**, and the set of
CLIs is **data-driven**: every backend is a JSON descriptor. Defaults preserve the legacy behavior exactly
(`ralph`→`claude`, `lisa`→`codex`).

## Where backends come from

| source | location | who edits |
|---|---|---|
| builtin | `cli/templates/backends/<id>.json` (ships with ralph-lisa) | the package |
| user-global | `~/.rll/backends/<id>.json` (add / override; `"overrides": true` to replace a builtin) | you |
| project-local | `.rll/backends/` — **NOT read** (a project must not change launch config or grant itself trust) | — |

Builtin ids: `claude`, `ccl`, `margay`, `deepseek` (claude binary + DeepSeek env-overlay), `glm` (claude binary +
GLM endpoint overlay), `codex`, `kimi` (alias `kimi-code`), `pi`, `dsh` (not launchable yet), plus the engine-only
ACP names `qwen goose auggie opencode copilot droid`.

## Configure

```
export RL_RALPH_BACKEND=margay   # or: ralph-lisa start --ralph-backend margay --lisa-backend codex
ralph-lisa start                 # legacy tmux/iTerm launch (unchanged)
ralph-lisa start --launcher tmux --detach   # non-blocking, isolated tmux session (scripts / CI / e2e)
```

- Unset / empty → role default. The **flag** path rejects an invalid name visibly (exit 1); the env path falls back
  to the default.
- A backend that is not launchable as a resident seat (e.g. `dsh`) is refused at preflight with its install hint.
- env-overlay backends (`deepseek`, `glm`) need their `${REF}` sources exported (`DEEPSEEK_API_KEY`, `GLM_API_KEY`).
  Values never enter the shell command line: the tmux/iTerm paths carry them through a one-shot 0600 env carrier
  (`~/.rll/run/env-carriers/`, consumed by `ralph-lisa exec-env`), and the tmux client env is stripped of the
  sources so `tmux show-environment` never sees them.

## Inspect / manage

```
ralph-lisa backend list [--json]          # every backend: source, binary installed?, launchable?, per-path state
ralph-lisa backend show <id> [--json]     # full (redacted) descriptor + digest + trust status
ralph-lisa backend show                   # legacy per-role resolution
ralph-lisa backend probe <id> [--dynamic] # static --help check; --dynamic runs real flag probes (never rewrites descriptors)
ralph-lisa backend add <id> --from claude # register your own CLI (or --file <descriptor.json>)
ralph-lisa backend trust <id> --project   # grant project trust (pi: --approve) — user-global ledger, bound to cwd + descriptor digest
ralph-lisa doctor                         # "Backends (registry)" section + env-carrier root health
```

Per-path state is one of `supported | documented | adapter-pending | capability-unknown | unsupported`
(derived from `cliCapability × adapterStatus × evidenceLevel`; `documented` = official docs, not verified on this host).

## How it wires in

One launch contract for every entry point: `resolveLogicalBackend` (descriptor + permission + trust + env
bindings) → `resolveAdapterSpawn` (per adapter: shell/daemon/stream-json/generic-acp/acp-bridge/codex-app-server/codex-mcp) →
`prepareTransport` (engine / MCP / watch-lisa / review) or the shell renderers (`start` / `auto`). Legacy
`agentCmdFor` / `resolveAgentCmd` are thin wrappers over the same contract, byte-compatible for claude/codex/ccl.

Codex defaults to `codex-app-server` (`codex app-server --stdio`). It creates or resumes a thread and waits for the matching `turn/completed` event; a request acknowledgement is not task completion. `codex-mcp` is an explicit legacy option for older compatible binaries, not the current default. Approval policy and sandbox configuration remain separate.
