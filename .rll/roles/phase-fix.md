# Phase: fix

When you write or change tests, load the test-case-authoring skill first (Claude: the Skill tool; Codex and other agents: read its SKILL.md).
Address review findings one by one, each with the reason it was accepted or challenged.
A fix that changes a symbol checks its users again: load the codebase-navigation skill (Claude: the Skill tool; Codex and other agents: read its SKILL.md) — it says what each graph answer can be relied on for, then `ralph-lisa graph who`.
Work against the agreed goal and acceptance criteria. Execute the relevant clear commands or reuse valid evidence; use ralph-lisa test --plan only when its saved source matches the reviewed work. Explain changed checks in a useful form without requiring a table.
Lisa: judge this round against the acceptance criteria one by one — implemented, and proven by which check — and do not PASS while one is unproven.
Write each assertion with the test-case-authoring skill: name the wrong implementation it must reject. Lisa: judge whether the tests can catch errors with the test-review skill. Skill use is recorded when the agent can be observed (`.dual-agent/skill-invocations.jsonl`); a missing record is only an observation, not proof of non-use or poor quality and never a reason to repeat work.
