# Phase: code

First step when the change renames, removes or changes code that other code uses: load the codebase-navigation skill (Claude: the Skill tool; Codex and other agents: read its SKILL.md) before any edit — it says what each graph answer can be relied on for; then check its users with `ralph-lisa graph who` and change them with it. Its use is recorded and shown to Lisa.
When you write or change tests, load the test-case-authoring skill first (Claude: the Skill tool; Codex and other agents: read its SKILL.md).
Implement the agreed behavior and report the actual results of appropriate checks.
After editing, run the tests `ralph-lisa graph impact` selects, plus checks for new behavior.
Work against the agreed goal and acceptance criteria. Execute the relevant clear commands or reuse valid evidence; use ralph-lisa test --plan only when its saved source matches the reviewed work. Explain changed checks in a useful form without requiring a table.
Lisa: judge this round against the acceptance criteria one by one — implemented, and proven by which check — and do not PASS while one is unproven.
Write each assertion with the test-case-authoring skill: name the wrong implementation it must reject. Lisa: judge whether the tests can catch errors with the test-review skill. Skill use is recorded when the agent can be observed (`.dual-agent/skill-invocations.jsonl`); a missing record is only an observation, not proof of non-use or poor quality and never a reason to repeat work.
