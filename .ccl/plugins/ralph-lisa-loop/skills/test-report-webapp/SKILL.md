---
name: test-report-webapp
description: 回答“在浏览器里看测试结果”“查证据”——用只读 web 服务浏览测试报告与关联证据。不负责：生成报告文本走 exec-report；执行测试走 test-exec-evidence。
triggers:
  - "report web app"
  - "test report server"
  - "查测试结果"
  - "查证据"
invokes: [test-report-server]
---

# Test Report Web App (报告+查询)

A zero-dependency, read-only web app over the evidence the harness already records. It reuses
the shipped renderers (the index + the self-contained per-run HTML with embedded screenshots),
so there is nothing to rebuild — just a thin server that serves them and a JSON API.

## Start it

```
ralph-lisa test-report-server serve [--port N] [--dir <state-dir>]
```

Prints `http://127.0.0.1:<port>/`. Read-only, GET-only, bound to 127.0.0.1, path-traversal
guarded. `--port 0` (default) lets the OS pick a free port.

## Endpoints

| Route | Returns |
|---|---|
| `GET /` | the queryable index UI (filter by slice / overall) — 用例列表 + 测试结果 |
| `GET /api/test-reports` | JSON `IndexRow[]` — all runs (slice, round, overall, pass/fail, verdicts summary) |
| `GET /api/execution-log` | JSON `TestExecutionEntry[]` — the raw execution log |
| `GET /<slice>/run-<round>.html` | the self-contained per-run evidence page (点开关联证据; screenshots embedded as data URIs) |
| `GET /<slice>/run-<round>.json` | the raw `EvidenceRecord` for that run |

The index links each row to `/<slice>/run-<round>.html` and `.json` — i.e. the server serves
exactly the hrefs the index renders, so the query→evidence click-through works end-to-end.

## The query → evidence workflow (点开关联证据)

1. Open `/` → see every run (case list + results), filter by slice or PASS/FAIL.
2. Click a row's **report** link → the linked `/<slice>/run-<round>.html` evidence page opens,
   with per-command oracle/result and any captured screenshots inline.
3. Click **json** for the raw `EvidenceRecord` (content_hash, provenance, oracle_verdicts).

## Where the data comes from

- `.dual-agent/test-reports/<slice>/run-<round>.{json,html}` — written by the harness
  (test-report.ts) at gated runs; see the test-exec-evidence skill for how runs land there.
- `.dual-agent/test-execution-log.jsonl` — the §137 execution log.

> **Read-only query surface, not a gate.** The web app only reads + renders existing evidence;
> it never blocks a submit. It makes results shareable/inspectable (acceptance #3), consistent
> with the project's skill-first / no-new-hard-gate stance.

用户想亲自操作已交付功能并记录观察时，使用 guided-acceptance 技能及其显式 serve 入口。该验收模式另有按项目/session 绑定的有限写接口；本技能启动的原报告服务仍只读，不会自动创建清单或催填。
