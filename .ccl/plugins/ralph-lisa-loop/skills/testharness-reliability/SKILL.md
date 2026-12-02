---
name: testharness-reliability
description: 回答“测试一直重跑不收敛”“找不到产物”——让 harness 的每个用例都能到达终态、区分基础设施失败与真失败。不负责：写断言走 test-case-authoring；执行取证走 test-exec-evidence。
triggers:
  - "stale oracle"
  - "test keeps re-running"
  - "locate artifact / find generated file"
  - "INFRA-FAIL / out-of-scope"
  - "harness reliability"
invokes: [terminal-state]
---

# Testharness reliability (X7 — R1-R4)

Root cause of the margay-standard re-run loop (spec `docs/research-sources/testharness-stale-oracle-fix-spec-2026-06-21.md`,
present in the RLL repo only — `docs/` is not part of the installed package, and the rules below are self-contained without it):
a case that can't capture evidence presents as "non-PASS" and gets re-run forever. These four rules
are the reusable framework guarantees; adopt them in any runner (`terminal-state classify` is the
shared primitive you can shell out to).

## 真实测试在隔离环境里跑

会起真实进程、调用外部依赖（真实 agent、浏览器、服务、压测）或改动系统状态的测试，在隔离环境里执行，不和正在工作的 loop 共用 tmux、终端窗格、状态目录或进程组：去掉 `TMUX`、`TMUX_PANE` 和 `RL_` 开头的会话变量，用这次运行自己的 tmux socket 和短路径的私有 `TMUX_TMPDIR`，只按自己记下的 pid 或进程组清理，跑前跑后核对本机正在运行的 loop 进程还在。预设里标了 `isolated` 的层级，`ralph-lisa test --auto` 默认就这样执行。做法见 workspace-isolation。

## R1 — oracles must NOT bind to a volatile external format

Do not locate artifacts by grepping the backend's log (`"subtype":"init"`, a `cwd:` line, parsing
stdout for a path). When the backend format changes, the oracle silently false-negatives.
**Instead:** locate via a **harness-controlled workspace path** (the cwd the harness itself set when
spawning). Verify the locator against the actual harness contract; a textual warning is
not proof of a valid or invalid locator.

## R2 — every case must reach a terminal state (no permanent PENDING)

Each case resolves to exactly one of: `PASS | FAIL | INFRA-FAIL | INCONCLUSIVE | OUT-OF-SCOPE`. A
capture-only / unjudged case downgrades to `INCONCLUSIVE` on a single run — never a permanent
`PENDING`.

## R3 — INFRA-FAIL is distinct from test-FAIL, with an attempt cap

"Couldn't capture evidence" (no artifact / timed out / harness binary unavailable) is `INFRA-FAIL`,
NOT a real test `FAIL`. It is terminal once the per-case attempt cap is reached — the loopback halts
it instead of re-enqueuing, which is what stops the infinite re-run.

## R4 — out-of-scope is expressible and not counted red

A case depending on a boundary subsystem can be declared `OUT-OF-SCOPE`; an OOS outcome is listed in
the report but excluded from the fail count and the pass-rate denominator.

## The shared primitive

```
ralph-lisa terminal-state classify [--test-failed] [--no-artifact] [--timed-out] \
  [--binary-unavailable] [--judged] [--oos] [--attempts N] [--cap N] [--json]
```

Returns `{ state, reason, terminal }`. The cascade tags infra-no-evidence into `infra_failures`
(distinct from `failures`); the evidence rollup/index render OOS in its own non-red class.
