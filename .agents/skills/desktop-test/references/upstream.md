# 来源与适配

2026-10-24 核查。本 skill 是面向功能验证的适配，不是上游完整镜像。

- Vercel Labs agent-browser，commit `372ac5ce20fab885dbf45ee0c9d510ec8c3b6fdb`，`skill-data/electron/SKILL.md`、`skill-data/dogfood/SKILL.md`。Apache-2.0，许可随包位于 `licenses/agent-browser-LICENSE`。复用 CDP→snapshot→交互→重新观察、命名 session 和复现证据工作流。
- OpenClaw Peekaboo，commit `5639e70501010ca9dcae5f594a0b57dd69e9b395`，`skills/peekaboo/SKILL.md`。MIT，许可及版权随包位于 `licenses/peekaboo-LICENSE`。复用明确窗口/快照定位、能力与权限核实、后台优先及派发后复核。

修改：增加隔离、业务/持久化/错误断言和资源回收；不复制关闭用户应用、自动连接任意目标、所有 Electron 普遍可调试、固定问题数量或每个问题强制视频的假设。未重现的间歇失败保留事实与不确定性。不引入新的测试 runner 或提交门禁。
