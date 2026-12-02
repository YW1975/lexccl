# Margay：可直接运行的未登录 UI 与本地附件用例

这个例子用真实已安装 Margay 和现有 Playwright Electron，验证侧栏折叠/展开、员工入口触发登录、空登录校验及关闭登录返回。无消息投递、无验证码请求、无模型调用；默认 `--case ui` **不证明消息/附件或原生对话框能力**。脚本有明确断言和失败截图，不是只打印“测试成功”的脚手架。

macOS 上准备：明确的 Margay.app 路径、该安装的版本、现有 `playwright-core/index.mjs` 的绝对路径，以及新的证据目录。缺依赖用项目已有版本，不全局安装第二套浏览器；Electron 使用应用自带 Chromium。应用版本或控件变化时保留失败，由维护者更新目标适配，弱模型不猜选择器。

```bash
node <本技能目录>/examples/margay-ui.mjs \
  --app <明确的绝对路径/Margay.app> \
  --version <这次实际安装版本> \
  --playwright <项目的绝对路径/node_modules/playwright-core/index.mjs> \
  --out <本轮新的绝对证据目录>
```

脚本只读指定安装包，创建自己的 APFS clone，在加载原 app.asar 前覆盖 home/userData/temp 等数据位置并读回验证，加载产品前恢复 `app.asar` / `app.asar.unpacked` 原名，并核对实际 appPath 与 ASAR SHA-256，避免产品自身的资源定位被改名干扰。**这是专用隔离测试启动器，不覆盖默认安装包启动路径或 OS Keychain 隔离。** 不复制用户 profile、不登录、不读取用户已有会话；不连接或关闭用户正在运行的应用。非 APFS 或构建不允许调试时报告工具/环境错误，不降级使用用户 profile。

成功退出 0；操作、断言或清理失败退出非零。`result.json` 给出实际已完成的检查、失败原因和清理状态；`target.json`、`pre-main-paths.json` 核对实例；PNG 是 renderer 截图。证据中的绝对路径/原日志只在本地保存，分享前审阅。最后回收本轮克隆与实例，证据留在外部。

给执行模型的任务只需：

> 按本项目 README 给出的安装路径、版本和 Playwright 路径，验证桌面客户端侧栏、空登录校验和取消返回，证据放到指定的新目录。不要登录、发送验证码或修改应用实现。报告实际结果与未覆盖项。

维护者应通过正常 skill 发布入口让模型看到最终版本；只给任务与目标配置，观察它是否读取 desktop-test、调用上述已有例子、读取结果与截图，并如实报告失败。不把强制提示 skill 名称或仅声明“选了 desktop-test”当路由通过。

## 原生附件：沿用相同命令，加 `--case attachment`

此分支用现有 Playwright + macOS System Events，执行正常上传菜单→原生取消→选择本轮文本 fixture→读回当前 composer→移除。每步保护带连续空格的草稿；原生路径逐字读回，选入后核对文件名、字节大小和 fixture 哈希，移除后确认 composer 恢复且文件内容未改。没有剪贴板操作、不发送消息、不调用或替换内部业务函数。实现是同目录 [margay-native-attachment.mjs](margay-native-attachment.mjs)，由主例子直接调用，不需要新 runner。

当前适配 Margay 0.8.52、macOS 中文文件面板，需执行 host 已获辅助功能与截屏权限。前台操作串行；脚本核对前台 PID，失焦就停，不向未知窗口输入。System Events 每条控件表达式保留 PID 条件，避免对象被解析成同名用户应用。权限、标签或控件变化时返回失败，保留现场，不猜按钮。

这个结果只证明**本地附件选入/取消/移除**；文件名/大小及 fixture 字节不证明服务端已上传或模型已读取文件。原生面板的最近目录、侧边栏等仍属于系统级偏好，独立应用 profile 不隔离它们；只操作自有 fixture，不选择其他文件。`native-fixture-selected.png` 是限定测试窗口的系统截图，其余为 renderer 截图，均只在本地留证，分享前检查系统侧边栏信息。

给执行模型的任务可写：

> 按 README 的目标配置，实际验证桌面客户端原生附件选择、取消及移除，确认草稿不变；只用本轮文件，不发送消息，证据存到 evidence/attachment。复用现成方法并报告实际覆盖边界。
