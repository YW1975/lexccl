---
name: test-case-authoring
description: 回答“这条断言测到东西了吗”“怎么写才不空转”——把已定的测试意图写成能在行为错误时真失败的断言；写或改测试代码、测试用例时用。不负责：选测什么走 test-plan-authoring；跑测试取证据走 test-exec-evidence；评已有测试可信度走 test-review。
---

# Write meaningful tests

For each check, identify an incorrect implementation the assertion must reject. Inspect
real output or state, not a marker that merely says a test ran. Exercise relevant invalid
inputs and boundaries when they can expose bugs; do not multiply cases to fill categories.

Use isolated fixtures and clean up resources owned by the run. Record the actual exit
status and output. A digit, assertion keyword, field, length or fixed phrase in an oracle
does not prove the assertion is useful. Review its relationship to the behavior instead.

Existing terminal/browser harnesses can help reproduce interactive behavior. Their
structured input has tool-specific syntax; successful parsing is not successful testing.

For continuous agent sessions, distinguish reusing a loaded skill from loading it again.
Check the actual tool action and resulting data; a second skill marker is not required.
For a promised artifact, inspect the produced file and relevant contents, not just its title
or route. TUI excerpts may omit arguments; obtain the tool trace instead of guessing them.
A literal forbidden phrase cannot judge a negated statement. Keep semantic decisions with
the reviewer reading the actual evidence, alongside deterministic checks of files and state.

Carry the concrete case/oracle version into the existing plan and review handoff. Retain
the executed input and original result when correcting a case; do not relabel an old run
as having executed the corrected case. This does not create a separate approval token or gate.
