---
name: submit-work
description: 回答“提交给 Lisa”“这轮交出去”——按当前协议把可评审的成果交给已有 Lisa 座位，不另开审核者。不负责：先确认轮次走 check-turn；读她的回复走 read-review；开新步骤走 next-step。
invokes: [submit-ralph]
---

# Submit work

Write a tagged submission to a file and run:

```bash
ralph-lisa submit-ralph --file .dual-agent/submit.md
```

State what you did, what evidence supports it, and any unresolved problem. Use the tag
matching the work (for example `[PLAN]`, `[CODE]`, `[FIX]`, `[RESEARCH]`). Fixed evidence
fields, estimates, tables and prescribed wording are unnecessary. An optional `--check`
can diagnose a protocol problem before submission. Submission passes the turn to Lisa.

Before handoff, say this uses the RLL protocol Lisa seat. A coordinator submits your tagged
response itself; do not submit it twice. Preserve the actual content: no required table,
column names, keywords or skill invocation record proves quality. If execution configuration
cannot be parsed, review still uses the original text; execute clear commands directly or
reuse valid evidence, checking the source before using a saved plan. Do not add a gate to
force formatting. Report the actual reviewer route/result later; a submission is not PASS.

When a protocol Lisa seat already exists, use this handoff. `run-lisa` and `watch-lisa`
report that route instead of starting another reviewer. An MCP `rll_lisa_review` call may
return a protocol pending receipt: it is neither Lisa PASS nor task acceptance. Read the
receipt to see whether this content was accepted; pending material is never overwritten.

## Review handoff and verification

Mutual consensus records `reviewed` and stops automatic handoffs. It does not execute a
closeout cascade, create an acceptance PASS, or overwrite existing failed results. Missing
acceptance definitions or physical references are not a reason to repeat work. `step` retains
the previous checklist in history and never runs smoke. Use `ralph-lisa closeout` for an explicit slice-end cascade, or other explicit verification commands
when needed; their actual failures and evidence checks still apply.

CODE/FIX submits material to the existing Lisa without running tests or smoke. A successful
handoff means `handoff: received`; `verification` is `passed`, `failed`, or `incomplete`,
and `acceptance` remains `pending`. A passed verification observation is not task acceptance.
Failures, missing evidence and incompatible inputs travel with the original material for
review. Run needed checks explicitly with `ralph-lisa gate` or `task acceptance run`, using
the project's isolation procedure, then inspect `task acceptance assess`.

Legacy configs, `RL_GATE_SYNC_FULL` and `RL_SMOKE_CMD` no longer trigger execution during
submit. These checks remain available through explicit verification commands. Never report
failed or unknown verification as accepted; resolve it before completion.
