# macOS 原生操作

适配自 Peekaboo skill，版本和 MIT 许可见 upstream.md。先用已安装版本帮助核对参数，CLI 与实际 host 的能力需要匹配；不要假设版本号相同或所有操作都支持后台。

```bash
peekaboo --version
peekaboo bridge status --verbose --json
peekaboo permissions status --all-sources --json
peekaboo window list --app <明确的目标应用> --json
peekaboo see --window-id <本轮窗口ID> --annotate --path evidence/window.png --json
peekaboo click --on <本次元素ID> --snapshot <本次快照ID> --json
```

确定本轮 PID/window，再采集该窗口；避免全桌面截图收集其他应用内容。元素 ID 必须来自本轮当前快照，动作后重新读取。先尝试工具支持的后台操作，缺权限或不支持时报告原因，不能默默改为前台点击任意相似窗口。

Screen Recording、Accessibility 等权限属于实际执行 host；只有系统用户能授予时，解释所需操作与权限来源，等待其实际授权。命令已派发但结果未确认时先观察状态，不能盲目重试造成双击、双提交。

原生文件选择测试使用本轮 fixture 文件，核对返回的实际文件及应用展示；取消路径确认没有保存/发送副作用。系统权限提示本身如果未操作，报告未验证，不用替换 dialog API 得出通过。

来源：[Peekaboo skill](https://github.com/openclaw/Peekaboo/blob/5639e70501010ca9dcae5f594a0b57dd69e9b395/skills/peekaboo/SKILL.md)。

原生选择与取消的逐步检查见 [attachments.md](attachments.md)；不要用 renderer 文件输入代替原生取消的结果。

Margay 的本地原生附件可直接用 [完整示例](../examples/margay-ui.md) 的 `--case attachment`，无需安装 Peekaboo。自写 System Events 查询时，每条控件路径都保留完整 PID 条件；`tell (first application process whose unix id is …)` 或保存返回的 AX 对象可能退化成同名进程引用。先核对唯一窗口/前台归属，等待真实面板就绪；不得用 `UI elements enabled=true` 代替控件可用或焦点正确的证据。
