# 终端观察的语义

只读本次 pane。`--scrollback-lines N` 控制 plain/ANSI 捕获的历史行范围，默认 1000，允许 1–100000。终端自身也可能已丢弃更早历史；更大范围不恢复丢失数据，也不能恢复 TUI 的 `…` 折叠。JSON captures 的 mayBeTruncated 表示范围可能饱和；false 也不等于完整事件流。`--ansi-cast` 是带 ANSI 的文本快照，不是逐帧录像。

`wait-for` 在该范围内累计计算非重叠的字面匹配，`occurrence` 默认 1。旧记录和输入回显都会参与；即使设 2 也不保证第二个就是程序输出。`assert-contains`/`assert-not-contains` 是相同范围上的包含/不包含。它们不理解“不会假装转写成功”的否定含义。此类业务判断用真实工具结果、文件/状态核验与材料审阅，不能添加关键词例外来猜语义。

## 同会话追加文本

`checkpoint` 记下本次 run/pane 的命名基线；`wait-for-delta` 等新增至少 count 个字面匹配；`assert-text-delta` 要求新增数量处于 min..max（0..0 表示当前保留文本未新增该字面匹配）。例如，测试程序已从隔离文件读到期望文本，而发送的命令不含它：

```json
{
  "name": "read-result",
  "steps": [
    {"type":"spawn","name":"p","cwd":"/path/to/isolated/fixture"},
    {"type":"wait-for","target":"p","text":"fixture prompt"},
    {"type":"checkpoint","target":"p","name":"before-read"},
    {"type":"send","target":"p","text":"read-fixture\r"},
    {"type":"wait-for-delta","target":"p","since":"before-read","text":"expected fixture value","count":1,"timeout_ms":5000},
    {"type":"assert-text-delta","target":"p","since":"before-read","text":"WRITE_EVENT","min":0,"max":0}
  ]
}
```

按实际夹具替换路径、命令与数据；例子不是可直接运行的程序。0..0 只检查执行到该步时保留的文字，不能证明未来永不发生写入；禁止写入的业务反例应核对实际 trace 和数据前后状态。

增量仅支持**保留基线前缀的追加文本快照**，忽略快照末尾的终端空白。范围饱和、重绘、调整窗口导致基线前缀改变时返回 observation insufficient，不猜测增量；checkpoint 名称不能重复或跨 pane/已销毁 pane 使用。相同画面间发生又消失的事件无法从快照还原。动态 TUI 请用工具事件或产物证据，不用快照增量冒充无损 trace。

## 等待状态

`wait-idle` 观察当前屏幕，不读历史。先看到相对 send 前基线的变化或已知 busy 状态，再等待没有 busy 且 stable_ms 内画面不变。没有 send 基线时用首帧；全程不变不算活动。动画可能一直重置稳定窗口。

已知固定状态行影响观察时，可显式设置 `stable_rows: {"start":0,"end":10}`，选择 0 起、end 不含的行区间。区间用于变化与稳定判断，busy 仍查整屏；越界报错，不把空区间当稳定。改变窗口大小后重新核对区间。静屏可能是等用户、网络挂起或未完成任务；idle 通过绝非完成信号，还需检查真实运行结果。

`on-match` 也只看当前屏幕，匹配是字面的；应选择程序真正产生的界面状态，避免把命令名/用户提示作为 ready。

默认超时失败并清理自建 pane；`wait-for` 的 `on_timeout:"continue"` 仅把该超时记为 incomplete 后继续，不能把缺失结果说成通过。`--keep-pane` 只在用户要求保留现场时使用，并交代 pane 和后续清理方法。增量观察不足不会因 continue 被抹成 0。
