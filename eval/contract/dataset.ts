/**
 * 黄金 NDA 合同集（S2-7，spec D10：≥20 份脱敏合同 + 已知问题清单）。
 * 程序生成（脱敏天然满足）；knownIssues 独立标注（从设计意图，非从实现反推——S1-4 R2 教训）。
 */

import { buildDocx, p, tbl } from '../../doc-tools/parse/__tests__/fixtureGen.ts'

/** playbook 四检查项 id */
export type CheckId = 'confidential-scope' | 'confidential-term' | 'breach-liability' | 'dispute-resolution'

export interface KnownIssue {
  checkId: CheckId
  expected: 'present' | 'missing'
  /** missing 项的预期风险级（present 为 none） */
  expectedRisk: 'high' | 'medium' | 'low' | 'none'
}

export interface GoldenContract {
  id: string
  build: () => Promise<Buffer>
  knownIssues: KnownIssue[]
  rationale: string
}

// 条款段落（关键词命中 playbook）
const scope = [p('第一条 保密信息定义'), p('保密信息指披露方标注为保密的商业秘密与技术资料。')]
const term = [p('第二条 保密期限'), p('保密期限自签署之日起五年。')]
const breach = [p('第三条 违约责任'), p('违约方支付违约金人民币十万元，损失超出部分另行赔偿。')]
const dispute = [p('第四条 争议解决'), p('争议提交北京仲裁委员会仲裁。')]

const HIGH: CheckId[] = ['confidential-scope', 'confidential-term', 'breach-liability']
const MED: CheckId[] = ['dispute-resolution']

function issues(present: CheckId[]): KnownIssue[] {
  const all: CheckId[] = ['confidential-scope', 'confidential-term', 'breach-liability', 'dispute-resolution']
  return all.map(id => {
    if (present.includes(id)) return { checkId: id, expected: 'present', expectedRisk: 'none' }
    return { checkId: id, expected: 'missing', expectedRisk: HIGH.includes(id) ? 'high' : 'low' }
  })
}
// MED 缺失风险为 medium
function fixMedRisk(list: KnownIssue[]): KnownIssue[] {
  return list.map(k => (MED.includes(k.checkId) && k.expected === 'missing' ? { ...k, expectedRisk: 'medium' } : k))
}

function contract(id: string, bodyParts: string[][], present: CheckId[], rationale: string): GoldenContract {
  return {
    id,
    build: () => buildDocx({ bodyChildren: [p('保密协议'), ...bodyParts.flat()] }),
    knownIssues: fixMedRisk(issues(present)),
    rationale,
  }
}

export const GOLDEN_CONTRACTS: GoldenContract[] = [
  // 齐全（1）
  contract('nda-complete', [scope, term, breach, dispute], ['confidential-scope', 'confidential-term', 'breach-liability', 'dispute-resolution'], '四条款齐全，无风险'),
  // 单缺（4 高危各一 + medium）
  contract('nda-miss-scope', [term, breach, dispute], ['confidential-term', 'breach-liability', 'dispute-resolution'], '缺保密信息定义（高危）'),
  contract('nda-miss-term', [scope, breach, dispute], ['confidential-scope', 'breach-liability', 'dispute-resolution'], '缺保密期限（高危）'),
  contract('nda-miss-breach', [scope, term, dispute], ['confidential-scope', 'confidential-term', 'dispute-resolution'], '缺违约责任（高危）'),
  contract('nda-miss-dispute', [scope, term, breach], ['confidential-scope', 'confidential-term', 'breach-liability'], '缺争议解决（中危）'),
  // 双缺（多组合）
  contract('nda-miss-scope-term', [breach, dispute], ['breach-liability', 'dispute-resolution'], '缺定义+期限（双高危）'),
  contract('nda-miss-scope-breach', [term, dispute], ['confidential-term', 'dispute-resolution'], '缺定义+违约（双高危）'),
  contract('nda-miss-term-breach', [scope, dispute], ['confidential-scope', 'dispute-resolution'], '缺期限+违约（双高危）'),
  contract('nda-miss-breach-dispute', [scope, term], ['confidential-scope', 'confidential-term'], '缺违约+争议（高+中）'),
  contract('nda-miss-scope-dispute', [term, breach], ['confidential-term', 'breach-liability'], '缺定义+争议（高+中）'),
  contract('nda-miss-term-dispute', [scope, breach], ['confidential-scope', 'breach-liability'], '缺期限+争议（高+中）'),
  // 三缺
  contract('nda-only-scope', [scope], ['confidential-scope'], '仅存定义，缺三项'),
  contract('nda-only-term', [term], ['confidential-term'], '仅存期限，缺三项'),
  contract('nda-only-breach', [breach], ['breach-liability'], '仅存违约，缺三项'),
  contract('nda-only-dispute', [dispute], ['dispute-resolution'], '仅存争议，缺三项'),
  // 全缺（空壳）
  contract('nda-empty', [[p('本协议为保密协议框架，具体条款另议。')]], [], '全缺，四项风险'),
  // 条款乱序（齐全但顺序打乱）
  contract('nda-reordered', [dispute, breach, term, scope], ['confidential-scope', 'confidential-term', 'breach-liability', 'dispute-resolution'], '齐全但条款乱序（匹配应不受顺序影响）'),
  // 表格化违约责任（表格内含关键词——测表格文本参与匹配）
  {
    id: 'nda-table-breach',
    build: () => buildDocx({
      bodyChildren: [
        p('保密协议'), ...scope, ...term,
        p('第三条 违约责任'),
        tbl([['违约情形', '违约金'], ['泄露保密信息', '人民币十万元赔偿']]),
        ...dispute,
      ],
    }),
    knownIssues: fixMedRisk(issues(['confidential-scope', 'confidential-term', 'breach-liability', 'dispute-resolution'])),
    rationale: '违约责任以表格呈现，齐全',
  },
  // 长定义变体
  contract('nda-verbose-scope', [[p('第一条 保密信息定义'), p('保密信息包括但不限于技术资料、商业计划、客户名单、财务数据及任何标注为保密的信息。')], term, breach, dispute], ['confidential-scope', 'confidential-term', 'breach-liability', 'dispute-resolution'], '定义详尽，齐全'),
  // 缺定义+期限+违约（仅争议）——高危全缺极端样本
  contract('nda-only-dispute-2', [[p('第一条 争议解决'), p('争议协商解决，协商不成提交仲裁。')]], ['dispute-resolution'], '仅争议解决，三高危全缺（召回极端样本）'),
  // 齐全变体（不同措辞）
  contract('nda-alt-wording', [[p('第一条 定义'), p('本协议保密范围涵盖披露方的保密信息。')], [p('第二条 有效期'), p('保密义务有效期三年。')], [p('第三条 赔偿'), p('违约金按合同额百分之二十计算。')], [p('第四条 管辖'), p('由被告所在地法院管辖。')]], ['confidential-scope', 'confidential-term', 'breach-liability', 'dispute-resolution'], '异措辞齐全（关键词覆盖度测试）'),
]
