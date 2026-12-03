# LexCCL · CCL 法律行业发行版

在 CCL agent 之上叠加法律专业能力：**核查门（法律的编译器）** + **图谱 vault（三层分级语料）** + 法律 skill 套件。

- 架构设计：[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- 用户手册：[docs/USER-GUIDE.md](./docs/USER-GUIDE.md)
- 更新日志：[CHANGELOG.md](./CHANGELOG.md)

## 快速上手
```bash
npm install
npm run build
node dist/lexctl.mjs vault check --dir vault   # 2539 条真实法条
```

## 验证
```bash
npm test          # vitest：62 个测试文件，328 通过 + 1 跳过
npm run typecheck # tsc --noEmit
```

`lexctl` CLI（vault/cite/docx/pdf/matter/review/graph/research/draft/redline/promote/dd/edge/approve/mirror 命令组）；vault 7 部核心法 2539 条 + 99 引用边；fixtures/mini-vault 与 fixtures/recorded 为测试夹具。
