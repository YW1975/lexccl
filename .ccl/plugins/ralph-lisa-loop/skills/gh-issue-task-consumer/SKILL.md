---
name: gh-issue-task-consumer
description: 回答“把 issue 当任务跑”——消费带 task 块的 issue 并注入为受门禁的 RLL slice。不负责：分类收到的 issue 走 gh-issue-triage；对外提 issue 走 gh-issue-file。
triggers:
  - a GitHub issue should become an RLL task
  - consume issues into the bus / gh-consume
  - delivering an RLL slice result back to its originating GitHub issue
invokes: [gh-consume]
---

# gh-issue-task-consumer

GitHub issues → RLL bus → GitHub issue replies. Reuses the existing rll-bus
inbound injection (SR1) + outbound reply (SR2); this skill only adds the GitHub
edge (parse + ingest + reply), it does NOT re-implement the bus.

## Task issue shape

An issue is a task iff its body contains a fenced `json` block whose `kind` is
`"task"` (label-based detection is intentionally NOT used — only the json block):

````markdown
Some preamble (free text).

```json
{ "kind": "task", "title": "short title", "spec": "what to do",
  "acceptance": "done-when", "corr_id": "gh-<unique>" }
```
````

- `corr_id` correlates the issue with its RLL slice + reply (required).
- `requested_by` in the body is **ignored** — the consumer always uses the
  authenticated GitHub issue author as `requested_by` (trust boundary).
- `title` falls back to the issue title when the json block omits it.

## Flow

1. `parseTask(body)` — extract the json task block (or null).
2. `ingestIssue(stateRoot, { repo, issue, task })` — `busInject` (becomes a gated
   RLL slice) + write the `.dual-agent/gh-consumer/<corr>.json` ledger that marks
   the corr as gh-originated. Idempotent on the full corr_id.
3. The RLL loop runs the slice through its normal rounds/gates.
4. On terminal state, `rll-bus.emitTaskReply` sees the gh ledger (decoupled path
   check) and routes the reply to `.dual-agent/gh-outbox/` (feishu/RT3 replies
   still go to `bus-outbox/`).
5. `replyToIssue(stateRoot, corr, { runner })` — drain the gh-outbox reply into a
   `[task-reply]` comment + close the issue + move it to `gh-outbox/.sent/`.
   Idempotent — already-`.sent` corrs are not re-replied.

## CLI

```bash
ralph-lisa gh-consume --repo <owner/repo> [--json]   # one poll cycle (gh CLI auth required)
ralph-lisa gh-consume --help
```

`--repo` defaults to `$RL_GH_REPO`. Requires the `gh` CLI authenticated
(`gh auth status`). The unit tests inject a fake runner; only the real CLI path
and the gated `RL_GH_E2E=1` e2e spawn `gh`.
