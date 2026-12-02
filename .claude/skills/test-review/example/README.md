# test-review example (all-达成 fixture)

A complete, committed artifact set demonstrating a slice that passes Lisa's 4-dimension
test review. Used by the test-review SKILL.md example and pinned by the S4 test so the
example stays truthful.

Run:

```
ralph-lisa test-review --slice test-review-demo \
  --dir cli/templates/skills/test-review/example/.dual-agent
```

→ all four dimensions 达成.

Contents (under `.dual-agent/`):
- `auto-tdd-plan-test-review-demo.json` — persisted plan covering the standard combo
  (unit/smoke/integration) with strong oracles (concrete value + assertion).
- `test-execution-log.jsonl` — execution log covering every planned command.
- `test-reports/test-review-demo/run-1.json` — evidence record (overall=PASS, no quality flags).
