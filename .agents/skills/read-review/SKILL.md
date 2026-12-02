---
name: read-review
description: 回答“Lisa 说了什么”“评审意见在哪”——读取已经留下的评审。不负责：确认该谁了走 check-turn；发起新评审走 lisa-review；提交回应走 submit-work。
invokes: [read]
---

# Read Lisa's Review

View Lisa's latest feedback.

```!
ralph-lisa read review.md
```

Identify the step/round and artifact version the review covers. Report its actual route
(protocol seat, MCP new/reused session, CLI one-shot, or self-review), whether an independent
agent ran, and only the backend/model verified by its invocation record. Missing provenance
stays unverified; do not infer it from the word “Lisa” or a PASS tag. A historical PASS does
not cover later changes or grant implementation permission. Accept content-based findings;
missing tables, keywords or skill records alone are not defects or reasons to repeat work.

For Ralph, assess a PASS against the actual request, reviewed inputs and unresolved evidence.
If a consequential omission or unsupported claim remains, identify the concrete counterevidence
and next action for a focused CHALLENGE through submit-work; do not accept the label alone.
If the PLAN is supported, proceed to authorized implementation. If completed work is supported,
accept with CONSENSUS through the existing protocol and finish without waiting for a second
closing reply. Reading a review does not itself submit anything. Do not challenge by quota,
repeat a whole review, or rerun valid tests merely to close.
