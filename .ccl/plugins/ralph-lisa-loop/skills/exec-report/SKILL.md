---
name: exec-report
description: 回答“出一份完整执行链报告”“这个失败是谁的问题”——把结构化测试记录渲染成可审计报告。不负责：执行测试走 test-exec-evidence；评审断言质量走 test-review。
triggers:
  - turn structured test results (jsonl) into a full execution-chain report
  - /test-report / exec-report / 完整执行链证据报告
  - classify a failure as harness-bug vs product-bug vs llm-variance
invokes: [exec-report]
---

# exec-report

Structured jsonl test records → a complete, auditable markdown report. Named
`exec-report` (the `test-report` name is taken by the process/evidence-persistence
module). Pure-logic core in `cli/src/exec-report.ts` in the RLL repo; the installed package
ships only the compiled `dist/exec-report.js`, so do not expect the TypeScript source there.

## Record shape (one json object per line)

```json
{ "name": "route-3p", "expected": "gateway serves deepseek-chat",
  "command": "curl … gateway", "llm_response": "…real model output…",
  "artifact": "<file content / response body>", "assertion": "response.model == deepseek-chat",
  "result": "fail", "signal": "harness", "model": "deepseek-chat", "marker": "ROUTEPROBE" }
```

- **6 chain fields** (R1.1): `expected`, `command`, `llm_response`, `artifact`, `assertion`, `result`. A malformed line is **fail-closed** (counted as a failure, never silently dropped).
- **`signal`** (R1.3): `harness` → harness-bug, `variance` → llm-variance, `product` → product-bug. A failing record with no signal defaults to **product-bug** (conservative).
- **Anti-vacuous** (R1.6): a record with no concrete evidence (`model` / `marker` / substantive `artifact` / real `llm_response`) is flagged `vacuous-evidence` — a bare "pass" is not enough.

## CLI

```bash
ralph-lisa exec-report generate --file <records.jsonl> [--out <report.md>]
ralph-lisa exec-report --help
```

Prints (or writes) a markdown report: one section per case with the full chain
and a `[harness-bug]` / `[product-bug]` / `[llm-variance]` / `[vacuous-evidence]` /
`[pass]` badge.

Deferred (P1 follow-up): trend visualization (R1.4), multi-run comparison (R1.5),
HTML rendering.
