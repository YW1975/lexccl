---
name: dd
description: 批量尽职调查——对合同集 fan-out 逐份审查，汇总风险表（FR-5.5）
---

# /dd — 批量尽调

对一批合同 fan-out 审查，每份走 /review-contract 引擎，汇总风险分级表。

## 调用纪律（D8 共同纪律）

1. **每份输出前过核查门**：各份审查报告的引用依据须 `lexctl cite check` 通过，任一失败该份标不可放行。
2. **对外产物走审批闸**：批量尽调结论对外前一律 park 待律师确认；sensitivity=high 双人审。
3. **免责尾注**：产出标注"辅助材料，不构成法律意见，需执业律师复核"。

## 执行

1. `lexctl matter check --dir <case>` 读取案件上下文
2. `lexctl dd --dir <合同集> --matter <case> --vault <vault>` fan-out 逐份审查
3. 单份失败（损坏/解析错）隔离记录，不阻塞整批（NFR-6）
4. 汇总表：各份风险分级 + blocked 份数 + failed 份数
5. `lexctl cite check` 核查汇总引用

## 输出

BatchResult（JSON）：per-file 报告 + summary（byRisk/blocked/failed 统计）。
