# LexCCL 用户手册

适用版本：**0.2.1**（仓库首提交 `9d8ac99`）。面向使用 lexctl CLI 与法律 skill 套件的用户。

## 前置条件

- Node.js **>= 23**（源码为 TS，Node 23 直接类型剥离运行；esbuild 打包目标 node23）
- 首次使用：`npm install && npm run build`

## 快速上手

```bash
npm run build
node dist/lexctl.mjs vault check --dir vault   # 校验 2539 条法条语料完整性
```

仓库内所有 `lexctl` 命令有两种等价跑法：`node lexctl.ts <cmd>`（源码直跑）或 `node dist/lexctl.mjs <cmd>`（打包产物）。

## 核查门语义（先读这个）

核查门对文书中的法律引证做三重校验：**可解析性**（引的法条在 vault 中存在且归一）→ **时效性**（base_date 落在该条某版本的生效区间内；历史文书引旧版合法）→ **引文一致性**（引号内原文与法条正文规范化子串比对，省略号节选降级为 warn）。

- 任一 block 级违规 → 整体 blocked，命令 **exit 1**；无违规 exit 0
- 未命中 vault 的引用走**外部核验**：默认 FailClosedVerifier（核不到即判疑似幻觉并拦截）。生产接入真实核验源时注入 verifier；测试用 MockVerifier
- 外部核验命中的引用可建档为 Tier B 账本节点（`--writeTierB` 由调用方决定）

## CLI 命令

### vault check — 语料完整性校验
```bash
node dist/lexctl.mjs vault check --dir <vault> [--json]
```
检查 schema、snapshot_hash、死链（含正文 wikilink）、失效仍被 confirmed 引用、版本区间歧义、孤儿 Tier B（warning）。errors>0 → exit 1。

### cite check / cite extract — 引证核查与抽取
```bash
node dist/lexctl.mjs cite check --file <文书> --base-date <YYYY-MM-DD> --vault <dir> [--json]
node dist/lexctl.mjs cite extract --file <文书> [--json]
```
`cite check` 输出每条违规的 rule（quote/temporal/external；可解析性 miss 走外部核验归入 external，`resolve` 为预留未 emit 规则）、severity 与 offset；`cite extract` 只抽取不核查（法条/司法解释/案号/指导案例四类）。

### docx parse / docx redline / pdf extract — 文档工具
```bash
node dist/lexctl.mjs docx parse --file <docx> [--json]          # → 条款树
node dist/lexctl.mjs docx redline --old <a.docx> --new <b.docx> --out <out.docx> [--author A] [--date ISO]
node dist/lexctl.mjs pdf extract --file <pdf> [--json] [--ocr-cmd <command>]
```
`docx redline` 生成 track-changes 红线文档，并落一份样例到 `.dual-agent/visual-evidence/`（写失败不阻塞主流程）。`pdf extract` 文本层优先，扫描件经 `--ocr-cmd` 接外部 OCR。

### matter check — 案件上下文
```bash
node dist/lexctl.mjs matter check --dir <matter 目录>
```
读取 MATTER.md（matter_id / 类型 / base_date / 敏感级）。SessionStart hook 会自动把 MATTER.md 注入会话上下文。
注意：**跨案件访问隔离（`decideMatterAccess`）当前未接入强制路径**（已实现且有单测，属待接线项，见 CHANGELOG 欠账）。

### review — 合同审查（playbook 驱动）
```bash
node dist/lexctl.mjs review --file <合同.docx> --matter <dir> --vault <dir> [--playbook <path>] [--audit-dir <dir>] [--json]
```
缺省 playbook：内置 `nda-review-v1`（4 检查项）。报告每项风险带引用依据，**报告整体过核查门**，blocked 即 exit 1；给 `--audit-dir` 时写 contract-review 审计事件。

### research / draft / redline — 三 skill 引擎
```bash
node dist/lexctl.mjs research --query <q> --sources <json> --vault <dir> [--base-date <d>] [--json]
node dist/lexctl.mjs draft --clauses <json> --title <t> --vault <dir> [--base-date <d>] [--json]
node dist/lexctl.mjs redline --old <a.docx> --new <b.docx> --vault <dir> [--base-date <d>] [--json]
```
三者产出全部过核查门，blocked → exit 1。

### dd — 批量尽调
```bash
node dist/lexctl.mjs dd --dir <合同集目录> --matter <dir> --vault <dir> [--playbook <path>] [--json]
```
对目录内全部 .docx fan-out 审查，单份失败隔离，汇总 reviewed/failed/blocked。

### graph build / query / path / explain / impact — 图谱
```bash
node dist/lexctl.mjs graph build --vault <dir> --out <dir> [--incremental]
node dist/lexctl.mjs graph query --graph <graph.json> [--type|--tier|--status|--slug ...] [--json]
node dist/lexctl.mjs graph path <idA> <idB> --graph <graph.json>
node dist/lexctl.mjs graph explain <id> --graph <graph.json> [--json]
node dist/lexctl.mjs graph impact <id> --graph <graph.json> [--transitive] [--base-date <d>] [--include-stale] [--json]
```
build 产出 graph.json + GRAPH_REPORT.md（含确定性 Leiden 社区）；`--incremental` 复用上次缓存只重解析变更文件。impact 沿"谁引用了它"反向传播（A 引 B → B 变更影响 A），stale/rejected 边默认不传播。

### promote — Tier B 晋升
```bash
node dist/lexctl.mjs promote --slug <s> --verified <json> --vault <dir> [--audit <dir>]
```
把外部核验过的法源建档为 Tier B 指针节点（幂等，同 slug@version 去重）。

### edge confirm / reject — 人工裁决边
```bash
node dist/lexctl.mjs edge confirm <id> --by <name> --edges <jsonl>
node dist/lexctl.mjs edge reject  <id> --by <name> --edges <jsonl>
```
confirmed/rejected 边留痕（谁、何时），之后图谱重建时整条保留不被重抽覆盖（ADR-7）。

### approve — 对外审批闸
```bash
node dist/lexctl.mjs approve <id> --approver <name> --queue <dir> --approvers <a,b>
```
对外动作默认 park 待审（未知工具/命令 fail-closed 一律按对外处理）；sensitivity=high 的 matter 需双人审。

### mirror sync — 法条镜像入库（回放模式）
```bash
node dist/lexctl.mjs mirror sync --replay <fixtures-dir> --out <dir>
```
仅录制回放（fixtures/recorded）；真实 flk 拉取由人工/CI 显式启用，agent 会话内不提供，防误触真实源。

## Skill 套件（D8 共同纪律）

`skills/` 下 5 个 skill（review-contract / dd / research / draft / redline），共同纪律：产出过核查门才放行；对外产物走审批闸；所有产出带"AI 辅助生成，不构成法律意见，需执业律师复核"免责尾注。

## 常见失败与恢复

| 现象 | 原因 | 处理 |
|---|---|---|
| `vault check` FAIL | 看 diagnostics 的 check 列：hash-mismatch=正文被改、dead-link=边/wikilink 悬空、version-ambiguity=同 slug 区间重叠 | 按 file 定位修复后重跑 |
| `cite check` BLOCKED rule=temporal | base_date 不在所引条文任何版本区间 | 换现行条文，或把 base_date 调成文书实际日期 |
| BLOCKED rule=external | 引用未命中 vault 且外部核验核不到（默认 fail-closed） | 若是真实法源：promote 建档 Tier B；若幻觉：删改引用 |
| BLOCKED rule=quote | 引号内文字与法条原文不符 | 核对原文；节选用省略号（降级 warn 不阻塞） |
| `npm install` 长时间无响应 | 个别环境下 npm arborist 异常（与父目录巨型 node_modules 有关，本仓已带 package-lock.json） | 在干净环境/CI 安装；或临时目录安装后复制 node_modules |

## 已知限制

见 [CHANGELOG.md](../CHANGELOG.md) 的「已知欠账」：生产 vault 民法典第143条正文截断、matter 隔离未接线、评测金标 E064/E101 标点分歧、跨法引用边版本解析待增强、LLM 精排为可插拔 seam。
