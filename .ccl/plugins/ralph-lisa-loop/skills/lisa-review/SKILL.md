---
name: lisa-review
description: 回答“让 Lisa 看一下”“要个独立评审”——优先交给当前协议 Lisa；没有活动协议时才使用 MCP 独立会话。不负责：读已有评审走 read-review；正式轮次材料提交走 submit-work。
triggers:
  - "review"
  - "lisa review"
  - "code review"
  - "审查"
  - "审核"
invokes: [review]
---

# Lisa Code Review

## Margay Studio Durable State

When Studio reports `elicitation_complete=true`, existing `context.json`, `process-model.json`,
and its audit trail are sufficient evidence that elicitation is complete. Do not
return NEEDS_WORK solely because all prior user answers were not copied into the
current RLL round. Programmatic confirmation provenance is a warning; content-hash
drift is an error.

## Choose and disclose the actual route

Respect the user's selected review method. For an active RLL protocol seat, use submit-work
and its existing handoff; do not open a second reviewer through MCP. Otherwise call
`rll_lisa_review` with `content` and the selected `lisa_backend` / `auto_approve` options.
The backend names a coding-agent CLI, not a verified model. MCP first checks for a verified existing tmux Lisa. It submits original tagged material
through that protocol and returns a pending receipt, not a completed review. If Lisa already
owns the turn, the new content is not submitted and the existing work stays unchanged.
Requested backend/auto_approve options do not switch that seat. Missing or invalid bindings
are reported for recovery, not replaced by a hidden reviewer. Watcher liveness is not proof
that Lisa received or reviewed the material. With no active tmux protocol, MCP creates or reuses a session
when configuration matches; it may reuse an explicit external-Ralph protocol session and
rejects an active autonomous session. Context continuity applies only to the actual reused
session, not every call bearing the Lisa name.

Before calling, state the chosen route. If MCP is unavailable and no particular route was
required, `ralph-lisa review --auto-approve` is a CLI one-shot fallback that gathers git diff;
it does not automatically inherit prior review context or an arbitrary supplied document.
For a document review, use an entry accepting that document rather than silently reviewing
a different diff. Disclose any fallback. If the requested route cannot run, report that gap.

Afterward report actual route, independent agent or self-review, known backend/model,
reviewed scope/version, result and traceable record. Unknown identity stays unverified.
Failures, timeouts and partial output are incomplete; self-checking afterward is Ralph's
self-review, never Lisa PASS. Existing PASS applies only to its reviewed artifact.

## 读实现纪律

Review 的意思是**读实际实现并跟随数据流**——打开被改的函数，从入口一路追到落点，确认改动在真实调用链上成立；**不是**把 diff 收集起来直接调 MCP 完事。调用 `rll_lisa_review` 之前先自己读实现，把追到的 file:line 数据流线索写进 `content`——Lisa 的 review 质量取决于你喂进去的证据。

## Recurring findings

When several findings share a cause, inspect the relevant common path instead of fixing
only the latest symptom. Keep unrelated issues separate. Check broad claims against
the actual callers and states they cover; no fixed number of prior rounds or matrix
format is required.

## Existing authorization

Respect user-origin authorization that applies to the current scope. Verify its provenance
when in doubt and do not demand repeated confirmation solely because a new round began.
A local field, grant name or audit phrase does not itself prove the user authorized an action.

Read goal, real entry points, consumers and evidence yourself; do not score semantic quality
with regexes, keywords or format checks. Missing tables or invocation records alone do not
justify NEEDS_WORK. Preserve the long-term goal and unfinished work; reject unauthorized
stubs and new mechanical gates without the user's explicit request and design approval.
Reuse applicable evidence and graph/impact results, then inspect only uncertain links.

## Review handoff and verification

CODE/FIX submits material to the existing Lisa without running tests or smoke. A successful
handoff means `handoff: received`; `verification` is `passed`, `failed`, or `incomplete`,
and `acceptance` remains `pending`. A passed verification observation is not task acceptance.
Failures, missing evidence and incompatible inputs travel with the original material for
review. Run needed checks explicitly with `ralph-lisa gate` or `task acceptance run`, using
the project's isolation procedure, then inspect `task acceptance assess`.

Legacy configs, `RL_GATE_SYNC_FULL` and `RL_SMOKE_CMD` no longer trigger execution during
submit. These checks remain available through explicit verification commands. Never report
failed or unknown verification as accepted; resolve it before completion.
