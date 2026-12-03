# LexCCL 架构说明

适用版本：**0.2.1**（仓库首提交 `9d8ac99`）。本文描述**当前实现**（非目标设计）；未接线/未实现处显式标注。

## 总览

```
                    ┌─────────────────────────────────────────────┐
 flk.npc.gov.cn     │                 lexctl CLI                  │
 （国家法律法规数据库） │  vault/cite/docx/pdf/matter/review/graph/  │
        │           │  research/draft/redline/promote/dd/edge/    │
        ▼           │  approve/mirror                             │
 mirror-pipeline    └──────────────┬──────────────────────────────┘
 （highSearch/flfgDetails/全文      │
  双通道：录制回放 / OBS 签名URL）   ▼
        │           citation/        skills/         hooks/
        ▼           extractor ──→ gate ──────────► citation hook（输出拦
 vault/（三层语料）  抽取引证      核查门（三重校验，    截）、outbound-gate
  tier-a 镜像       四类引证       fail-closed）      （对外 park 待审）、
  tier-b 账本            │              ▲            graph-route（图谱路
  edges/ JSONL           ▼              │            由提示）
        │           vault-schema/        │
        ▼           （zod schema/版本链/   │  全部产出过核查门才放行
 graph/              规范化 hash）        │
  extract→build→query/promote            │
  （wikilink 边 + JSONL 边 merge，       audit/（append-only JSONL，
   Leiden 确定性社区，impact 反向传播）    每个结论可答"依据是什么"）
```

## 组件与真实数据流

### 1. 语料入库：mirror-pipeline → vault/
- `flkClient`：highSearch（元数据+bbbs）→ flfgDetails（条文树骨架）；fetch 注入式，HTTP 非 200 / code≠200 / 结构异常一律抛 MirrorError（fail-closed）
- `fulltext`：正文获取双通道——RecordedAcquirer（录制回放）/ obsFulltext（OBS 签名 URL → docx 解析）；**CLI 仅暴露回放模式**（R0 Q1/Q5：防 agent 会话误触真实源）
- `splitter`：树骨架 + 正文对齐 → 一条一文件（`tier-a/<法类>/<法名>/第N条@<生效日>.md`）；filter 内缺正文/不在树即抛错
- `versioning`：修订 → 新节点 + 旧版 amended + amends 边；`sxxMap` 映射 flk 时效码（废止法如合同法 sxx=1 → repealed 节点）
- `incremental` + `mirror-state.json`：增量/合并，跳过未变

### 2. 语料模型：vault-schema/
- 节点 frontmatter 全字段 zod 校验（id=`<slug>@<生效日>` 且生效日一致；amended/repealed 必须有区间终点；Tier B 必带 pointer+verified_at）
- `versionChain`：沿 supersedes 成链（可跨 slug，如 minfadian-577 supersedes hetongfa-107），环/断链检测
- `normalize`：NFKC + 全删空白 → snapshot_hash（核查门引文比对与 vault-ci 共用同一函数）

### 3. 核查门：citation/（法律的编译器）
- `extractor`：确定性正则抽取四类引证（法条/司法解释嵌套书名号/案号/指导案例），法名白名单过滤非法源书名号（《XX合同》不抽）
- `gate.runCiteCheck`：三重校验单一实现，CLI 与输出 hook（`hook.ts decideCitationGate`）共用。miss → 外部核验（默认 FailClosedVerifier，生产注入真实源），命中可建档 Tier B
- `vaultIndex`：slug → 版本区间索引；`resolve` 按 base_date 选版本

### 4. 图谱：graph/
- `extract`：RuleExtractor（《法名》第X条 + 本法第X条同法内引）；`merge` ADR-7：confirmed/rejected 人工边整条保留、重抽不覆盖
- `build`：节点 + JSONL 边 + 正文 wikilink 边 → graph.json（byId/bySlug/adjFrom/adjTo 索引 + Leiden 确定性社区）；`--incremental` 缓存复用
- `query/impact`：impact 沿 incoming 反向 BFS（A 引 B → B 变更影响 A），时效过滤，stale/rejected 不传播
- `promote`：外部核验法源 → Tier B（幂等）；`calibrate` 热核晋升建议

### 5. 应用层：skills/ + hooks/ + matter/ + audit/
- 5 个 skill engine（review-contract playbook 匹配 / dd 批量 fan-out 单份失败隔离 / research / draft / redline），**产出全部过核查门**，报告自带免责尾注
- `hooks/outbound-gate`：表驱动识别对外动作，未知工具/命令 fail-closed 按对外处理 → park → `lexctl approve`（high 敏感双人审）
- `hooks/graph-route`：检测 vault 相关工具调用，注入图谱查询提示
- `matter/`：MATTER.md 发现与注入（SessionStart hook）；**isolation 决策核未接线**（仅定义+单测）
- `audit/`：append-only JSONL，事件必带 actor/ts/kind/basis

### 6. 评测：eval/
- `citation` runner：109 条攻击/正常样本实跑核查门 → 拦截率/误拦率记分卡（NFR-2：拦截 100%、误拦 <5%）
- `contract` runner：合同审查评测；`dispatch` 统一入口（`npm run eval`）

## 状态归属与恢复

| 状态 | 位置 | 性质 |
|---|---|---|
| 法条语料 | `vault/tier-a`、`vault/edges/*.jsonl` | 权威数据，人工/管线维护 |
| Tier B 账本 | `vault/tier-b` | 外部核验建档，pointer 节点 |
| graph.json | `lexctl graph build --out` | 纯派生物，可随时重建 |
| 审计日志 | `<audit-dir>/<matter>/log.jsonl` | append-only，只增不改 |
| 审批队列 | `lexctl approve --queue <dir>` | 待审对外动作 |

## 测试结构

62 个测试文件（unit/integration/smoke 三层），fixtures：`fixtures/mini-vault`（32 节点 13 边，含版本链/双版本/指导案例/Tier B）+ `fixtures/recorded`（flk 回放：1400 节点条文树 + 16 条正文）。smoke 层全部起真实 CLI 子进程。验证命令：`npm test` / `npm run typecheck` / `npm run build`。

## 已知欠账

见 [CHANGELOG.md](../CHANGELOG.md#021--2026-12打包完整性修复)「已知欠账」。
