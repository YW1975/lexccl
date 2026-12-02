# 本地共同验收接口

在目标项目运行 `ralph-lisa guided-acceptance`，可加 `--project DIR` 明确定位。默认 cwd，不跟随其它项目的 loop 环境。这里只创建本地记录/提供本机页面，不安装或部署应用。

`create --file spec.json` 的最小输入：
```json
{"scope":"提醒功能","version":"candidate-1","environment":"测试员工/隔离实例","authorization":"用户允许读所列合成现场文件，本次只分析不修复","sources":["input/reminder.json"],"items":[{"id":"reminder","title":"提醒送达","action":"在测试应用提交一条提醒并查看投递","expected":"约定时间收到且内容正确；未知投递不可说成功","source":"docs/requirements.md#reminder","window":"2026-10-09 18:00–18:10 Asia/Shanghai"}]}
```
示例仅格式，实际动作/日期/文件用本项目来源，不照搬。sources 必须是已有授权的项目内文件，可为空表示缺采集入口；不接受绝对路径、软链和遍历。每文件最多 256 KiB，清单最多 200 项；超限缩小获准输入而非读取整个目录。

create 返回 session 和 credentialsFile；本地文件含 token（网页凭据）及 binding（本地消费者绑定），不要把它们复制进报告/聊天。
- `serve --session ID [--port N]`：复用报告服务，只开 127.0.0.1；URL 无 token，用户在页面输入凭据。退出停止所属服务。
- `show --session ID`：清单/状态/历史，输出不含 token/binding/claim。
- `act --session ID --file action.json`：本地操作，字段为 `operation` 唯一 ID、`revision` 当前修订、`kind`。observe 加 item/outcome（pass/fail/unknown/skipped）/note；request 加 item/note；cancel 加 request；attempt 可加同一读取范围的新版 spec。重试保留同一 operation 和原输入；冲突返回非零，比较后用新 operation。
- `notify --session ID`：重试已保存请求的通知。written 不等于已接收，只有 claim 才是 collecting。agent 离线继续保留，15 分钟过期显示 timed_out；可按实际需要新建请求，旧请求仍保留。
- `claim --session ID --request ID --binding BINDING`：返回 claim；不把会话本地凭据当外部用户身份。
- `read --session ID --request ID --claim CLAIM --ref input/reminder.json`：返回实际 content、sha256，或 missing；越界/取消/超时拒绝。
- `complete --session ID --request ID --claim CLAIM --file report.md`：保存实际报告和先前 read 证据，完成≠业务验收通过；不重复完成，不改人的判定。
- `archive --session ID`：返回项目文档 ref，保留原修订。用本项目既有 tracker `deliver --task TASK doc:返回的路径` 登记；授权的文件才入库/外发。

失败均非零并给理由。未保存/缺源/超时/未接线如实显示，不能把通知入队当真实 agent 已运行。原测试报告页 GET-only 语义保持；只打开旧报告服务不会开启验收写入。
