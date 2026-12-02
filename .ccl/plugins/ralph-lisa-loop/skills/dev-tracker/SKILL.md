---
name: dev-tracker
description: 打开或更新本仓长程开发记录，回答“上次做到哪”“这一步产出了什么”“把结果记下来”。用于开发步骤、验证和交接追踪；不用于业务应用数据分析，也不把评审通过当作任务验收完成。不负责：查代码在哪实现走 codebase-navigation；跑测试取证据走 test-exec-evidence。
---

# 长程开发记录

先定位当前仓库。已有追踪服务可用就复用，不重复启动。

工具 `./scripts/tracker.py` 随本 skill 一同安装（路径相对本 SKILL.md 所在目录），使用
Python >=3.10（含 sqlite3），本地只读App。下面的命令在本 skill 目录下执行；`--root` 是顶层
参数，必须写在子命令**之前**：

```sh
python3 ./scripts/tracker.py --root <项目根> serve --port 8878
```

省略 `--root` 时，它从脚本位置向上找最近的 `.dual-agent` / `.rll` / `.git` 作为项目根——
三个 agent 席位的目录深度不同，所以不要假设固定层数。找不到标记时它报错退出且不建任何目录，
此时显式传 `--root`。

它显示 `http://127.0.0.1:8878/`，只在本机可访问。HTTP不提供写操作；不将本地URL当作手机可访问地址。工具不存在时指出缺少源码工具，不安装来源不明软件。

轮次、测试、门禁、收口、提交等已由时间线自动记下（见下文）。CLI 记录不到的东西——一步的结论、阻塞原因、下一步打算——在完成有实质产物的动作、发生阻塞或切换工作前，写一个JSON临时输入，再执行：

```sh
python3 ./scripts/tracker.py --root <项目根> note --file <input.json>
```

输入示例（内容用实际证据替换，不填假通过）：

```json
{"id":"task-step-stable-id","task":"current-task","action":"修正接口错误路径","result":"实现已改，功能验证尚未运行","validation":"单元检查已跑；接口验证待执行","next":"启动隔离服务验证请求及数据变化","status":"running","artifacts":[".rll/records/current-task/record.md"]}
```

一步收口时，把这一步的交付物就地登记（提交、记录、测试报告、图 findings），App 选中该任务即列出清单并可点开：

```sh
python3 ./scripts/tracker.py --root <项目根> deliver --task <任务> commit:<sha> record:.rll/records/<任务>/x.md graph-findings:.dual-agent/graph-findings.md
```

登记不要求路径已存在；每次读取都重新检查，缺失、内容已变更、无法检查的项在清单里标出，不会被跳过。登记时就缺失的项会在 stderr 说明。

`status` 可为 recorded/running/blocked/failed/verified，表示这条步骤观察，不控制RLL任务。使用稳定id重试，改动是新观察版本。首次本地输入可带time；不得把补录时间冒充历史执行时间。

## 时间线（自动生成，不用 note）

选中一个任务，App 列出它的时间线：步骤开始、协作轮次、子任务、测试运行、门禁、收口、共识、发信号/关 tmux、受保护进程消失、提交、结论条目、文档发布与发布授权，按时间排列，每条可展开看原始记录并标明来源文件和行号。不开浏览器时：

```sh
python3 ./scripts/tracker.py --root <项目根> timeline --step <任务> [--kind test-run] [--json]
```

这些记录都是 RLL CLI 在事件发生时自己写下的，tracker 按游标只读新增部分，不需要 agent 记 `note`。记录里写了步骤的，归到那一步；没写的（提交、发信号、进程消失），归到时间上所在的那一步，并标“按时间归入”——这是展示规则，不写回任何状态。来源文件缺失、变小（可能被截断）、被替换、轮转后有记录可能丢失、有坏行时，都在来源状态里写明，不当作“没有发生”。压缩后只剩摘要的轮次，用轮次存档里的全文，存档在登记后被改过就标出来，不冒充原文。“进程消失”分两种：`live` 是测试期间活着的 loop 进程不见了，`test-owned` 是测试自己起的进程结束（预期内）。

读取的来源固定，不遍历目录：本仓 `.dual-agent` 下的 history（含 history-archive）、work、review、rounds/index.jsonl、test-execution-log.jsonl、gate-runs/runs、harness-results 里的收口文件、consensus-events.jsonl，项目的 test-reports/liveness 下的 `*.protected.jsonl`，本仓的 `git log`（最近 2000 个提交），以及唯一一个机器级文件：发信号审计日志（`RL_SIGNAL_AUDIT_FILE`，默认 `~/.rll/logs/signal-audit.jsonl`）。这个日志只按路径保留属于本项目的行（发送方工作目录在项目下，或发送方/目标的命令行里含项目路径，逻辑路径和真实路径都算）；跨项目的 kill 在两个项目里都会出现；其它项目的行不入库。

## 文档、评估、决定

选中一个任务，交付物下面列出它的文档：本步轮次里提到的项目文档（项目根 `docs/` 下的 .md；提交时 CLI 记下当时的 sha256 和内容，按哈希存在 `.dual-agent/doc-versions/`，不依赖 git），以及用 `deliver` 登记为 `doc:`、`evaluation:`、`decision:` 的文件——同一路径只列一行。类型由登记的人声明，不从文件名或正文猜。

每份显示可见级别和评审状态：与评审版一致 / 审后已改（和最近一次 Lisa PASS 或 CONSENSUS 那轮记下的版本不同）/ 未评审 / 评审时版本未记录（只登记过，没有轮次记下版本）/ 缺失。评审时的版本可以直接打开。Lisa 那一轮也会记下她评审的那份 Ralph 提交里提到的文档，所以"评审版"就是她提交那一刻的内容。

可见级别只看文档第一个 `# ` 标题里的【公开】/【仓内私有】/【仅本地】，没标的按仅本地；只有项目根 `docs/` 下的文件算文档，README、templates 里的 SKILL.md 这类产品文件不算。它管 RLL 自己的出口：`feishu-push --file` / `lark-push --file` 推非公开文档时只发标题、级别、版本、评审状态和本机路径，不发正文；公开源码镜像和发版打包遇到标了非公开的 .md（不管在哪），或镜像里 `docs/` 下没标【公开】的 .md，就拒绝并列出文件。要让一份文档能整篇发出去，把标题标成【公开】。

## 数据边界

数据来源仅上面列出的本仓记录、用户给的上下文与明确产物；不遍历用户目录、邮箱、密钥、其他项目。产物白名单为 docs/design、.rll/records、本片 .dual-agent/longrun-method-in-use 下的受支持文件；轮次记下的项目文档及其评审时版本只在本机打开。拒绝路径时保留引用说明，不复制敏感材料去白名单目录绕过限制。

已有日志直接读取，不让用户重复上传；文件只读相关段；工具结果沿用来源与状态；重复/乱序事件保留原时间与观察时间，不复写原结论；冲突或缺正文标注未知。需要新增外部访问时沿用已有授权，未授权就记录缺口。

用户说“上次做到哪”时先看App/持久记录，给最近结果、未验证点和下一步，不重启整套访谈。“单测过了，记一下”只记录单测证据，不代替业务验收。Graphify只跟代码变化，不生成开发进度。

## 业务运行与关系查询

FDE 项目有获准运行导出或关系旁记时，可用随包 tracker.py 的 fde-import/fde-register/fde-query/fde-analyze/fde-complete/fde-revoke/fde-rebuild。格式与有界消费见相邻 `fde-runtime-improvement/references/consumer.md`；分析由该技能负责。已有开发进度查询仍沿用本页命令，不要求导入业务数据。业务来源通过调用者显式文件登记，不扫描客户数据根；只读页面独立显示业务资料/关系，只有 --read-ref 明确获准的原件可打开。新增投影可重建，原 observations/人工记录不能当缓存删除。

部署/调度观察使用同一工具的 fde-observe；契约与实际分析职责见相邻 fde-runtime-improvement/references/observation.md。fde-query 的 observations 保留原操作/版本与来源状态，reported outcome 不等于本仓已验证部署。

## 从资料续接验收

用户问“这项标准对应谁、哪版、证据在哪”时，先查当前项目已有登记：
`python3 <本技能>/scripts/tracker.py --root <项目根> fde-query --project <业务项目> --task <任务> --version <精确版本> --kind <资料类型>`。
这些选项可省略；`unknown` 是未记录版本，不代表最新版。对象的任务只有显式登记的 `task` 才参与筛选，不从文件名推断。页面关系端点可继续聚焦；声明、实测和候选关系不能互相替代。浏览筛选不改变分析请求的来源集合。

沿返回的原件或分析报告链接核对来源哈希和版本；旧输入失效后的分析仅供历史追溯。缺失、撤销、冲突或截断要说明，按已有授权读取原件，不搬运受限资料绕过权限。部署健康、分析完成、业务确认和人工通过分开说明。

已有共同验收在 `guided-acceptance serve --session <ID>` 后会发布无凭据导航；本页只显示服务近期发布的入口及计数快照，停用或过期不称在线。打开原验收页后由用户输入本机凭据，不在 URL、tracker、日志或报告传播 token/binding/claim。`guided-acceptance archive --session <ID>` 发布历史归档；页面内归档在服务下一次心跳同步。未选共同验收时不创建 session 或催填。归档也可用既有 `deliver --task <任务> doc:<归档路径>` 关联开发步骤；不要把 docs 路径塞给白名单更窄的 note artifacts。

业务关系和代码关系分开：需要代码定位时用 code-graph-view 的实际 `render.py --project <根> --focus <符号或路径> --output docs/graphs/code.html`。该输出路径是目标项目生成产物，不随安装包提供；生成后将真实产物登记为交付物；不存在的图如实说明。页面不执行命令，不增加验收、部署或发布权限。
