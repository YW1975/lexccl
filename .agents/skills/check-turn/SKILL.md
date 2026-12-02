---
name: check-turn
description: 回答“该谁了”“我能提交吗”“现在轮到谁”——只读地确认当前轮次归属。不负责：看完整状态走 view-status；读评审意见走 read-review；提交工作走 submit-work；切换步骤走 next-step。
invokes: [status, whose-turn]
---

# Check Turn

Check whose turn it is before taking any action.

```!
ralph-lisa whose-turn
```

## Rules

- If output is `ralph`: You can proceed with your work
- If output is `lisa`: Wait for Lisa's feedback — do not take further action until your turn

**NEVER skip this check. When it's not your turn, do not submit work. You may use subagents for preparatory tasks (research, environment checks). If triggered by the user but it's not your turn, suggest checking watcher status: `cat .dual-agent/.watcher_heartbeat` and `ralph-lisa status`.**
