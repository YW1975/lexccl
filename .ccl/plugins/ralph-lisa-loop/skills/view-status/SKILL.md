---
name: view-status
description: 回答“现在什么情况”“跑到哪一步了”“上次动作是什么”——只读地展示任务、轮次、步骤与最后动作。不负责：只确认轮次归属走 check-turn；读评审内容走 read-review；改变状态走 next-step。
invokes: [session-role, status]
---

# View Status

See current task, turn, round, and last action.

```!
ralph-lisa status
```

## Output Shows

- Current task
- Whose turn it is (`Turn:` — which role should act now)
- **This session's own role** (`This session:` — Ralph / Lisa / standalone; distinct from whose turn it is. Do NOT read `Turn: ralph` as "I am Ralph" — run `ralph-lisa session-role` for the authoritative identity)
- Current round and step
- Last action summary
