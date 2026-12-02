---
name: review-contract
description: playbook 驱动的合同逐条款审查，输出风险分级 + 修改建议 + 引用依据（FR-5.1）
---

# /review-contract — 合同审查

加载 MATTER.md（案件立场、base_date）与 playbook 检查清单，将 docx 解析为条款树，
逐条款对照立场清单审查，输出结构化风险报告。

## 调用纪律（D8 共同纪律，不可省略）

1. **输出前必过核查门**：报告中每项风险的引用依据必须通过 `lexctl cite check`——
   任一引用核查失败，报告标记为不可放行，不得交付。
2. **对外产物走审批闸**：审查意见对外发送（对方律师/客户）前一律 park 待律师确认，
   sensitivity=high 的 matter 需双人审。
3. **免责尾注**：所有产出标注"辅助材料，不构成法律意见，需执业律师复核"。

## 执行步骤

1. `lexctl matter check --dir <case>` 读取案件上下文与 base_date
2. `lexctl docx parse --file <contract.docx>` 解析为条款树
3. 加载 playbook（默认 nda-review-v1），逐检查项匹配条款：
   - 命中 → 对照 requirement 评估，标注风险级与修改建议
   - 缺失 → 按 riskIfMissing 报告缺失风险
4. 每项风险援引 requiredCitations 中的法条作为依据
5. `lexctl cite check` 核查报告全部引用 → 决定可否放行
6. 结论写入审计日志（依据可回溯）

## 输出

结构化 ReviewReport（JSON）+ 人读 markdown；风险分级 high/medium/low，
每项带引用依据与修改建议。
