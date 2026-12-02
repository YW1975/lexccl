---
description: 回答“开下一步”“换个 slice”——开启并切到一个新的具名实现步骤，这会改变状态。不负责：只看现状走 view-status；提交当前成果走 submit-work；未达成共识前不要用它跳步。
argument-hint: "step name"
invokes: [step]
---

# Next Step

Enter a new implementation step after consensus is reached.

```!
ralph-lisa step "$ARGUMENTS"
```

## Usage

Only use this after:
1. Lisa gave PASS
2. Both parties confirmed consensus

Example:
```
/next-step implement login form
```

处理 FDE 改进/验收决定时先用 `fde-action show --id ID` 查看已有任务；需要新派发用 `fde-action dispatch --id ID`，已有 step 直接续接，避免普通 next-step 重置轮次。busy 保留原决定，完成当前任务后续接；出处与范围见相邻 guided-acceptance/references/decisions.md。
