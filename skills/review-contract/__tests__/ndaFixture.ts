/** 程序生成 NDA docx（复用 S2-1 fixtureGen） */

import { buildDocx, p } from '../../../doc-tools/parse/__tests__/fixtureGen.ts'

/** 完整 NDA（四检查项全命中） */
export function completeNda(): Promise<Buffer> {
  return buildDocx({
    bodyChildren: [
      p('保密协议'),
      p('第一条 保密信息定义'),
      p('保密信息指披露方以书面或口头形式披露的商业秘密与技术资料。'),
      p('第二条 保密期限'),
      p('保密期限自本协议签署之日起五年。'),
      p('第三条 违约责任'),
      p('违约方应支付违约金人民币十万元，守约方损失超过违约金的可另行索赔。'),
      p('第四条 争议解决'),
      p('因本协议产生的争议提交北京仲裁委员会仲裁。'),
    ],
  })
}

/** 缺违约责任条款的 NDA（触发 missing high 风险） */
export function ndaMissingBreach(): Promise<Buffer> {
  return buildDocx({
    bodyChildren: [
      p('保密协议'),
      p('第一条 保密信息定义'),
      p('保密信息指披露方披露的商业秘密。'),
      p('第二条 保密期限'),
      p('保密期限为三年。'),
      p('第三条 争议解决'),
      p('争议提交仲裁解决。'),
    ],
  })
}
