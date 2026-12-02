---
name: skill-review
description: 回答“这个 skill 写得对吗”“它会不会误触发”——对照需求评审一份 agent 指令的触发、数据访问与执行路径。不负责：创作或修改走 skill-authoring；评审应用代码走常规代码评审。
invokes: [skill-reviewer-prompt]
---

# Skill Review

Read the current requirement and the target skill, then load the review standard once:

```bash
ralph-lisa skill-reviewer-prompt --skill <path/to/skill/dir>
```

Omit `--skill` for supplied prose without a directory. The command only prints instructions for this session; it does not perform the review or spawn an agent. If unavailable, state that limitation and use the checks below.

Review description-only selection separately from execution. Check natural phrasing and nearby intent negatives; then inspect whether the workflow uses available inputs directly, respects data and authorization boundaries, handles relevant mixed flows and reaches the expected result. Check linked resource paths and script contracts, not script implementation internals. Do not grade by word count, keywords or fixed output headings.

For independent behavioral evaluation, read [forward-evaluation.md](references/forward-evaluation.md). It explains raw cases and separately held observations; do not reveal the latter to the executing evaluator. Use only applicable cases and permitted local resources.

Return a scoped PASS, REVISE or REJECT with concrete evidence and failure consequences. Distinguish a static review, a simulated trace, actual execution and a runtime routing test. An instruction-layer review does not prove that bundled scripts are implemented or tested.

员工适配另核实际加载版本与正本/镜像差异，以及 skill、persona、preset、工具配置的组合。真实运行的输出需能追到该组合；缺 runner、旧 nonce、旧产物、人的通过都不能代替新版本行为证据。用户选择的共同验收观察与机器证据并列，不自动开启清单或加收口门禁。
