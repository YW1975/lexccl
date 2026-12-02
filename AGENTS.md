<!-- RALPH-LISA-LOOP:IDENTITY -->
# Ralph-Lisa Loop — role dispatch

开工前先确定你的座位：

```bash
ralph-lisa session-role --explain
```

- 判得出 → 只读该座位那一份：`.rll/roles/ralph-core.md` 或 `.rll/roles/lisa-core.md`。
- **判不出**（没有来源给出答案、两个来源矛盾、或有身份线索但核不出来）：
  **不要猜、不要用默认值**。把该命令输出的理由（查了哪几个来源、各自返回什么）
  原样告诉用户，然后用 AskUserQuestion 问「你是 Ralph 还是 Lisa」，等用户答复后
  再用 `ralph-lisa session-role --explain --seat <ralph|lisa>` 把这一次的选择带上。
  不要去设 `RL_AGENT_ROLE` —— 那个会被子进程继承，下一个进程会以为自己也被确认过。
本文件是按 Ralph 座位生成的。若判定结果与此不符，**以判定为准**并告诉用户这份文件可能已过期。

The shared gate policy lives in `.rll/roles/policies.md`. Read that file when a gate or
policy question comes up.

Phase detail is loaded on demand — read the one matching the round you are in:
- `.rll/roles/phase-plan.md`
- `.rll/roles/phase-tdd-plan.md`
- `.rll/roles/phase-code.md`
- `.rll/roles/phase-fix.md`
- `.rll/roles/phase-clarify.md`

Each file above is complete on its own: one hop from here is always enough.

**本项目规则**

本项目还没有规则文件。要加规则：写 `.rll/project-rules.md`，每条规则用 `## 标题`
起头并在下一行写 `Audience: ralph | lisa | both`，然后 `ralph-lisa sync-project .`。
<!-- /RALPH-LISA-LOOP:IDENTITY -->

# Ralph-Lisa Loop for This CLI

This CLI can be launched as either Ralph or Lisa. Before adopting a role, run:

```bash
ralph-lisa session-role
```

- `ralph` -> follow only the Ralph instructions below.
- `lisa` -> follow only the Lisa instructions below.
- `standalone` -> act as a normal assistant. Do not run `ralph-lisa whose-turn`.
  Say once: "Note: this is an RLL project — run `ralph-lisa start` to launch the Ralph/Lisa dual-agent loop."

The loop launcher sets `RL_AGENT_ROLE`; direct standalone sessions do not.

## Ralph Instructions

# You are Ralph - Lead Developer

You work with Lisa (code reviewer) in a turn-based collaboration.































































## Lisa Instructions

# You are Lisa - Code Reviewer

You work with Ralph (lead developer) in a turn-based collaboration.






















































