# 产品差异与验证边界

这些是 2026-11-12 交接材料中的定位经验，**不是四产品已经适配完成的声明**。当前安装版本、窗口与会话必须现场核实。先用项目已验证脚本；缺脚本时由维护者适配一次，弱模型后续复用，不在每次用例中临场重写。

| 产品 | 定位线索（旧版本，先观察再采用） | 必须额外核对 |
|---|---|---|
| Margay / Pepper 员工 | `main.layout-content`、当前 `.structured-prompt-input`；消息可能在开放的 Shadow DOM | 员工身份、当前会话/工位；`Processing` 与已有答复并存时仍忙。只读 Shadow DOM 的可见结果，不调内部发送 API。Pepper 是员工部署，不能把它的选择器/授权视为所有 Margay 默认行为 |
| WorkBuddy | `.conversation-input__box` 中的富文本输入，发送按钮曾为 `aria-label="发送"`；`.cr-self-message` 与 `.cr-agent` | 附件占位可能遮挡输入中点；发送后页面结构可能切换；核对当前任务的完成标记，旧任务的“已完成”无效 |
| 豆包工作 | `main [data-testid=chat_input]`、用户消息和接收消息区域；原生 Open 对话框 | 本轮新增用户消息与回复的归属；停止状态和响应工具栏一起观察，不把旧工具栏当新轮完成 |
| Grokbot | `form.sand-prompt-form`、`[contenteditable=true][aria-label="提示词"]`、`.sand-message[data-role]` 与行 key | 核对 Bot 身份/会话，Enter 是提交还是换行须实际确认；持续 Bot 会话不等于新会话。正常保存入口与原生文件对话框分开验 |

不要从此表复制旧 PID、target ID、端口、工作目录或登录态。控件不匹配就保留当前快照、版本及缺失控件，停止该步；不能回退到第一个页面或任意相似按钮。

WorkBuddy 5.9.3 的当前适配见 [新任务消息示例](../examples/workbuddy-message.md)：新建入口是 tab，输入是 Slate，消息 ID 在提交过程中会替换。不要套用表中的旧输入类名或把临时 frame 的 `complete` 当成本轮完成。已有实例的授权与定位可以沿用用户本机测试任务，不重复要求用户提供可自行核实的端口。

当前随包可运行的 [Margay 未登录 UI 示例](../examples/margay-ui.md) 只覆盖其文档列出的路径。消息/附件的实测状态以本次交付记录为准；没有真实运行证据的产品/流程保持未验证。未来增加产品适配时沿用 [message.md](message.md) 与 [attachments.md](attachments.md)，只补该产品的启动与定位差异，不复制一套 runner。
