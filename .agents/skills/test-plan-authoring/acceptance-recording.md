
## 在 RLL 中记录需求与证据

已有自然语言目标足够时，由 agent 从原文整理映射，使用当前 step 的现有记录：

```bash
ralph-lisa task acceptance show --json
ralph-lisa task acceptance record --file .dual-agent/acceptance-update.json
ralph-lisa task acceptance assess --json
```

record 的 JSON 是工具参数，不是用户要重填的表。只读取本任务原目标、检查定义和选中的执行/评审原记录。用户只要解释已有结果时先 show/assess，不自行改需求或启动验证。来源只有对话时沿用本任务已保存的 context/计划原文；缺可靠来源就保留未知，不能把猜测写成用户决定。

更新示例（路径与 ID 换成本任务实际对象）：

```json
{
  "scope": "stage",
  "sourceRefs": [{"id": "goal", "path": "docs/current-goal.md"}],
  "requirements": [{"id": "saved-value", "description": "保存后重新读取仍得到用户输入", "required": true, "checkIds": ["api-readback"]}],
  "checks": [{"id": "api-readback", "kind": "execution", "method": "integration", "criterion": "真实 POST 后 GET 返回已保存值", "checkRef": {"producer": "gate", "name": "api-test"}}]
}
```

只引用已存在且适用的 canonical gate/harness（checkRef 的 producer 为 gate 或 harness），或者用 rowId 关联当前执行行；检查与需求不要求固定命名或分类。没有检查/证据的需求照样记录，assess 会显示未验证。来源摘要由工具计算，原文件变化后先核对再显式更新 sourceRefs。record 默认按 ID 增量更新；删除用 remove 对象中的 ID 数组，整份替换用 mode: replace；两者都带 show 读到的 expectedRevision，冲突后重读，不能覆盖他人更新。

引用执行时，将原始结果的 physical_ref、consumerRef 分别作为 executionRefs 条目的 physicalRef、consumerRef，并给出 id/checkId。程序重新核对当前输入与最新尝试；普通控制台日志、自报 verified/PASS 不提供验证资格。增加映射不触发执行，不改写原执行记录。assess 的退出码 0/1/3 分别为 accepted/failed/incomplete；保存成功也不等于验收通过。

独立评审检查使用 kind: review。Lisa 实际读过材料后，在自己的评审调用中单独 record：

```json
{"review":{"materials":["docs/current-goal.md","src/api.ts"],"judgments":[{"checkId":"design-review","outcome":"pass","reason":"说明实际阅读和逐项判断的依据"}]}}
```

该 checkId 必须已在 checks 中定义；不把运行型检查改成 review 来躲过失败。协议 Lisa 随后正常 submit-lisa 才形成归档证据。CLI run-lisa/MCP 的实际调用会给出 Review invocation，将其作为 review.invocationId 带入；自报 reviewer、环境里写 lisa、未提交的草稿和超时结果都不是独立审核。无状态 review 输出尚不能自动作为这种持久引用，需如实保留未验，不能复制 PASS 冒充调用关联。只记录本次实际审阅的材料，不批量搜索其他会话。

show/record/assess 均不执行测试、不推进轮次、不发起新评审；需要补测时使用已授权的现有执行工具。程序只核实来源、版本和事实；需求是否完整及证据是否足够由实际 Lisa 对照原目标判断。stage 通过不代表整个 task 完成。
