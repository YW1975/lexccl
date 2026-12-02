---
name: test-plan-report
description: 回答“给我看这次要测什么”“测试计划汇报单”——在对用户有用时渲染一份可读的计划报告。不负责：选测什么走 test-plan-authoring；执行结果报告走 exec-report。
invokes: [test-plan-report]
---

# Explain a test plan

A report is useful when the user wants to inspect planned checks. Invoke explicitly:

```bash
ralph-lisa test-plan-report --slice <slug> --json
```

Read the rendered report before relying on it. A report does not establish plan quality
or execution. External push requires authorization. No automatic report or additional
acknowledgment ceremony is required for an ordinary submission.
