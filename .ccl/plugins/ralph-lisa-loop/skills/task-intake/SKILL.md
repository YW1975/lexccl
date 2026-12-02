---
name: task-intake
description: 回答“这次按什么范围做”“简单还是严格模式”——记录用户选定的任务范围与模式。不负责：已经定过就不要重复问；设计测试走 test-plan-authoring；开新步骤走 next-step。
invokes: [task-intake]
---

# Task intake

Read the active task and the user's instructions. Scope and mode belong to the user.
Preserve their existing choice. Ask about a materially unresolved choice; do not repeat
mode selection merely because a lock file is absent or a new round began.

The intake commands can record that choice:

```bash
ralph-lisa task-intake --start
ralph-lisa task-intake --commit --mode simple --user-signature "<actual user choice>"
```

Use simple, standard or strict as the user selected. The signature is an audit note,
not cryptographic proof of authorization; a length threshold, keyword or date cannot
establish who authorized the action. Do not invent a user choice. Retain the actual
message context when recording it. Mode does not justify unrelated scope expansion or
substitute for appropriate real verification.
