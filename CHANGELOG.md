# LexCCL 更新日志

本项目版本线独立于 CCL（`@margay/ccl-core`）。

## 0.2.1 — 2026-12（打包完整性修复）

0.2.0 的 tgz 缺少关键源文件，独立解包后无法 build/typecheck、62 个测试文件中 40 个失败。本版补齐并实测全绿。

### 修复
- 补回 `cli-helpers.ts`（`lexctl.ts` 顶层导入，0.2.0 缺失导致构建与多数测试失败）
- 补回测试夹具 `fixtures/mini-vault/`（32 节点 + 13 边：含 gongsifa-16 双版本、买卖合同解释双版本、minfadian-577 supersedes hetongfa-107 跨法版本链、指导案例 15/167、2 个 Tier B 账本节点；8 rel × 4 state 全覆盖）与 `fixtures/recorded/`（flk 回放：民法典 1400 节点条文树 + 16 条真实正文）
- 补 `tsconfig.json`；`esbuild`、`@types/node` 列入 devDependencies（`build` 脚本此前依赖未声明的 esbuild）
- `doc-tools/pdf/extract.ts`：删除 pdfjs-dist v6.5 已移除的 `isEvalSupported` 选项（运行时与类型均已无此参数）
- README 快速上手改为本仓独立可执行命令；测试数按实际更正（0.2.0 宣称 382，实际收集 329）

### 实测（node v23.7.0）
- `npm test`：62 文件 328 通过 + 1 跳过
- `npm run typecheck`、`npm run build`（esbuild 单文件 126.5KB）通过
- 新构建 dist 对生产 vault 全量 `vault check`：2539 节点 0 错

### 已知欠账（沿用 0.2.0）
- 生产 vault 中《民法典》第143条正文被截断（仅 16 字），影响引文一致性校验命中；mini-vault 夹具内为完整文本
- 评测金标 E064/E101 的引文在 533/584 分句边界以「。」收尾，权威文本为「；」「，」；核查门拦截这两条属正确行为（引文与权威文本不一致），在 NFR-2 误拦率 <5% 内容忍（实测 4.35%），金标标注待上游修正
- CLAUDE.md 文件名内核硬编码（additionalContext 绕行）
- 跨法引用边 to 版本解析待增强
- LLM 语义精排为可插拔 seam（当前确定性 engine）
- matter 隔离（`decideMatterAccess`）已实现且有单测，但未接入任何 hook/CLI 强制路径

## 0.2.0 — 2026-07（首个可分发版本）

CCL 法律行业发行版首个可 build/pack 的版本。M0-M3 全实现 + 生产语料入库。

### 能力（两大护城河）
- **核查门（法律的编译器）**：可解析性 + 时效性 + 引文一致性三重校验，fail-closed
- **图谱 vault（三层分级）**：Tier A 镜像 / Tier B 账本飞轮 / Tier C 外部；impact 影响面分析、确定性 Leiden 社区检测、ADR-7 人工确认不变量

### Skill 套件
- `/review-contract` playbook 驱动合同审查
- `/dd` 批量尽调 fan-out（单份失败隔离）
- `/research` `/draft` `/redline` 三 skill（输出全过核查门）

### 文档工具链
- docx 解析 / track-changes redline / PDF OCR

### 治理
- matter 案件隔离、对外审批闸、append-only 审计、法律 persona/免责

### 生产语料（真实入库）
- 从国家法律法规数据库（flk.npc.gov.cn）真实拉取
- OBS 正文通道：`download/pc` 签名 URL → docx → S2-1 解析
- **7 部核心法 2539 条 + 99 条引用边**：民法典/公司法/劳动合同法/劳动法/个人信息保护法/民事诉讼法/合同法
- 废止法处理：合同法（sxx=1）repealed 节点，跨修订时效推理
- `CORE_LAWS` manifest（可复现入库清单）+ mirror-state 增量/合并

### 工程
- `lexctl` CLI 16 命令；esbuild 单文件打包（127KB）
- 382 项测试（unit/integration/smoke）+ 双 typecheck
- 独立 subpackage（`@margay/lexccl`），经 CCL 扩展点接入零内核改动（NFR-5）

### 已知欠账
- CLAUDE.md 文件名内核硬编码（additionalContext 绕行）
- 跨法引用边 to 版本解析待增强
- LLM 语义精排为可插拔 seam（当前确定性 engine）
