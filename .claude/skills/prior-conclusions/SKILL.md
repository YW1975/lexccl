---
name: prior-conclusions
description: 回答“北极星是什么”“我们之前怎么定的”“这个以前评估过吗”“把这个决定记下来”“这份文档还算数吗”——查和登记项目已有的目标、决定、结论和文档状态，开始计划、调研或评估前先看，避免重复以前的工作。不负责：开发进度和交付物走 dev-tracker；需求澄清走 fde-discovery；门禁该不该留走 waste-review。
---

# 先查已有结论

项目把已经定下的目标、决定、评估结论，以及每份计划或评估文档还算不算数，记在同一个地方：`.rll/conclusions.jsonl`（只在本机，不进 git）。每条有状态——当前有效 / 已被取代 / 待定——和与之独立的“已落地”标记，带出处，并写明是谁定的：用户（附用户原话所在位置），或 agent 之间商定（不等于用户的决定）。

## 什么时候先查

用户问目标、方向、之前的决定，或你要开始一个计划、调研、评估时，先看：

```sh
ralph-lisa conclusions list            # 当前有效与待定（按目标 / 决定 / 结论 / 文档分组）
ralph-lisa conclusions list --all      # 含已被取代的
ralph-lisa conclusions show <id>       # 一条的完整历史与出处
```

哪些条目和眼前的事有关，由你读内容判断，不靠字面是否出现同一个词。用上的条目写明 id：这次建立在哪几条之上，和哪条重复或冲突。已有结论能回答的问题，引用它，不再重新评估；觉得它过时了，就说出理由，提出改状态，而不是另写一份并行的结论。

回答用户“目标是什么”这类问题时，先给正本里的答案和出处，再说有什么待定；不要重新访谈一遍已经定过的事。

## 什么时候登记

一件事被定下来时登记——用户明确表态，或者 Ralph 与 Lisa 达成共识的结论：

```sh
ralph-lisa conclusions add --id <slug> --type goal|decision|conclusion|doc \
  --subject "<主题>" --statement "<结论本身>" --status current|pending \
  --by-user --user-ref "<用户原话在哪：context.md 的时间行、AskUserQuestion 的回答>"   # 或 --by-agents
  [--source <文档或轮次存档路径>]… [--doc <文档路径>] [--landed]
ralph-lisa conclusions set <id> --status superseded --by <取代它的 id>
ralph-lisa conclusions set <id> --landed
```

- 只有用户确实说过的才写 `--by-user`，并且必须给出 `--user-ref`；评审意见、“以后再定”、你的推断都不是用户的决定，用 `--by-agents`，或者状态写待定。
- 一条被新的取代时，不删除，写 `superseded` 并指向接替者；历史一直保留。
- 文档的状态（`--type doc`）说的是“这份文档还算不算数、被哪份接替”；文档内容本身仍在 docs/ 下，可见级别看它的标题。
- 导入成批的定性（`ralph-lisa conclusions import --file <表>`）时，没经用户确认的，记为 agent 的建议。

## 边界

只记“定了什么、谁定的、出处在哪”。开发进度、每一步的交付物和时间线看 dev-tracker（它也会把这些条目显示在时间线和文档视图里）；需求本身还不清楚时先澄清，不要把猜测登记成结论。
