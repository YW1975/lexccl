---
name: complexity-judge
description: 回答“这次算复杂吗”“要不要上更严的验证”——在有助于选择验证方式时记录一次复杂度建议。不负责：选具体测试走 test-plan-authoring；记录任务范围走 task-intake。
invokes: [task]
---

# Complexity recommendation

Complexity is an estimate, not proof that a particular workflow or test tier is necessary.
Use the optional `ralph-lisa task complexity-judge --record` tool only when recording a
recommendation helps the task. A recommendation never requires a second model judgment,
a fixed test table, a clarification ceremony or a tests-first phase. Choose actual checks
from the behavior and risks. Do not contact external services without authorization.
