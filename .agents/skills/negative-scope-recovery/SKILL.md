---
name: negative-scope-recovery
description: 回答“这次先不测的那条呢”“跳过的要不要捡回来”——让临时跳过的验证保持可见，并在阻塞解除后重新捡起。不负责：设计测试走 test-plan-authoring；执行走 test-exec-evidence。
---

# Revisit skipped verification

When a relevant check cannot run, explain the actual limitation and avoid claiming it
passed. If the skip is temporary, record what would make it runnable again in language
useful to the next person. Revisit the check when that blocker is resolved.

A particular field, minimum-length reason or phrase cannot prove the skip is justified.
An optional scope inventory can help find forgotten items; it is not a submission gate.
