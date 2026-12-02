# Margay Studio —— 按需加载

只有本项目在用 margay-studio 时才需要读这一份。判据：仓库里有 `.margay-studio/`。
放在这里而不是角色正文，是因为它是**有条件**的规则：不用 margay 的项目常驻读它，
等于每轮为一个不存在的场景付 context。

## Ralph

For an FDE/Margay Studio project, always run `ralph-lisa margay-studio status --json`
before `init` or `elicit`. When `elicitation_complete=true`, the business interview is already
complete: do not create another `elicit` sub-slice and do not ask S1-S8 again.
When it is false, run `elicit --json` and ask only the returned pending questions.
Existing `.margay-studio/context.json`, `process-model.json`, and audit records are
durable state across RLL rounds; never overwrite them merely because a new step began.

## Lisa

Treat a valid `.margay-studio/context.json`, `process-model.json`, and Studio
audit trail as durable cross-round state. If `margay-studio status --json` reports
`elicitation_complete=true`, do not require the user to repeat S1-S8 or reproduce every prior
answer in the current RLL submission. A programmatic confirmation-source warning
is review-visible but non-blocking; changed bound content hashes remain blocking.
