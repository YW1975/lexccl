# Electron：从真实连接到功能断言

适配自 Vercel agent-browser 的 Electron skill，版本与许可见 upstream.md。

先读目标应用的启动/数据配置，使用本轮专属 profile、端口和明确可执行文件启动。某些构建禁用调试，不能假设所有 Electron 都可 CDP 连接。确认 CDP 端点属于本轮 PID，窗口 URL/标题属于目标应用。

已有 agent-browser 时先检查版本及该版本命令帮助。示例中的端口、session、ref 和路径需要替换为本轮真实值：

```bash
agent-browser --version
agent-browser --session desktop-case connect 9227
agent-browser --session desktop-case tab
agent-browser --session desktop-case snapshot -i
agent-browser --session desktop-case click @e3
agent-browser --session desktop-case snapshot -i
agent-browser --session desktop-case screenshot evidence/after.png
```

`@e3` 只能来自当前快照，页面变更后重新定位。多窗口先选择目标 tab；`snapshot -i` 用于交互对象，完整 snapshot 用于文本结果。连接失败保留错误，不改连默认浏览器或用户其他应用。`close` 的实际效果依工具版本核实，避免把断开连接误当成关闭应用进程；回收仍按本轮 PID。

消息提交按 [message.md](message.md)，附件与取消按 [attachments.md](attachments.md)。可运行的隔离 Margay UI 用例见 [examples/margay-ui.md](../examples/margay-ui.md)。

项目已有 Playwright 时可复用 `_electron.launch({executablePath, args, env})`、`firstWindow()`、locator、截图与 `close()`。Electron 支持是实验性的；确认目标构建允许调试。主进程读取 app.getPath 可辅助核实数据位置，但业务行为仍由真实 UI 驱动。

应用启动前完成隔离，不要等发现写入了用户 profile 才补设路径。需要专用测试启动器时说明它与发行入口的差异；该结果不能自动覆盖安装包启动行为。

按需求准备具体 oracle，例如：更改显示设置后重开仍保持；非法值不能保存且原值不变；创建对象后列表、详情和持久化内容一致。Playwright mock 原生 dialog 只能证明后续处理逻辑，原生 dialog 本身要走 macos.md 或平台现有原生驱动。

文档：[agent-browser Electron](https://github.com/vercel-labs/agent-browser/blob/372ac5ce20fab885dbf45ee0c9d510ec8c3b6fdb/skill-data/electron/SKILL.md)、[Playwright Electron](https://playwright.dev/docs/api/class-electron)。
