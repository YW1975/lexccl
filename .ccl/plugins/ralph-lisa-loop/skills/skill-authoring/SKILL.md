---
name: skill-authoring
description: 回答“写个 skill”“改一下这个提示词”“它该什么时候触发”——创作或修订可复用的 agent 指令与 SKILL.md。不负责：评审已有 skill 质量走 skill-review；执行其业务任务不触发本流程。
invokes: [skill-writer-prompt]
---

# Skill Authoring

Use the user's examples, current skill and existing authorization to identify the intended outcome. Read the authoring standard once for this revision:

```bash
ralph-lisa skill-writer-prompt --skill <path/to/skill/dir>
```

Omit `--skill` when no target directory exists yet. The command prints instructions and a scope banner for this session; it does not edit files or invoke another agent. If unavailable, report that limitation and use these local rules without repeatedly retrying it.

Write a concise description that matches ordinary intent and distinguishes nearby tasks. In the body, make relevant sources, minimal reads, allowed writes, authority and outbound destinations explicit. Accept the supplied input form, preserve provenance when combining sources, and reuse known information and decisions. Choose the direct available path instead of requiring redundant uploads, searches or confirmation.

For data-dependent or mixed-input skills, read [data-access-and-flows.md](references/data-access-and-flows.md) for concrete choices and counterexamples. Keep mode-specific depth in referenced files; do not load unrelated references.

Describe scripts by invocation and input/output/error contract. This is instruction authoring, not script implementation. Validate with realistic requests and observed artifacts/access/tool traces, including a nearby negative; static format checks do not prove quality. Preserve actual results and state what remains untested.

适配数字员工时，先确认实际加载的 skill/persona/preset 及版本与正本是否一致；保留既有定制和有效授权，最小修改后走既有发布入口。用真实 agent 完成一条业务任务并核对工具、产物与来源，另测近邻不适用任务；没有真实宿主入口时保留未验，不以文件已发布或文本匹配说业务通过。
