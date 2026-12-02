# 本地开发步骤追踪

这是独立的只读历史 App，观察 RLL 的真实轮次，并保存开发者主动登记的中间结果。
不启动另一套任务引擎，不把 Lisa PASS 转成任务完成。

在本目录运行（Python 3.10+，标准库 SQLite）。`--root` 是顶层参数，须写在子命令之前；
省略时脚本从自身位置向上找最近的 `.dual-agent` / `.rll` / `.git` 作为项目根：

```bash
python3 ./tracker.py --root <项目根> serve --port 8878
```

打开 http://127.0.0.1:8878/ 。Ctrl-C 停止；用同一命令启动会读回数据库。
页面来取数据时（最多 5 秒一次；页面打开时每 15 秒取一次，标签页在后台时不取），服务读取固定的 history.md（含 history-archive 里压缩下来的部分）/work.md/review.md；页面定时刷新，支持任务、类别和全文搜索。
历史只剩摘要时，用轮次存档（`.dual-agent/rounds/`，sha256 与登记一致才用）补全文；没有存档或存档被改过就显示缺失，不补造原文。后续观察到全文会保留全文及原摘要版本。

时间线：同一个同步顺带按游标读 RLL 已写的记录——测试运行、门禁、收口、共识、发信号审计、受保护进程消失、`git log`——
与轮次、步骤开始、子任务排成一条。`GET /api/timeline?step=<任务>[&kind=<类型>][&limit=N]`，或命令行
`python3 ./tracker.py --root <项目根> timeline --step <任务> [--json]`。记录没写步骤的按时间归入并标明；
每个来源的状态（已读 / 不存在 / 文件变小 / 被替换 / 轮转丢失 / 坏行数）随结果返回。来源清单与数据边界见 SKILL.md。
`?task=<任务>` 打开页面即选中该任务。

文档：`GET /api/steps/<任务>` 的 `docs` 列出本步的文档（轮次提到的项目 docs/ 文档 + 登记为 doc/evaluation/decision 的文件，按路径合并），
每份带可见级别、记下的版本、评审状态；`GET /api/doc-version?sha=<sha256>` 打开某轮记下的版本（只限轮次记录过的哈希，读取时重算哈希）。
级别规则与 CLI 的 `cli/src/doc-visibility.ts` 相同（同一组 fixture 交叉断言）。
轮次更新由服务自动采集；每一步的非轮次结果由执行者在产生后登记，不声称自动理解所有工具动作。

登记步骤：

```json
{"id":"stable-step-id","task":"longrun-method-in-use","action":"执行接口测试","result":"返回值符合约定","validation":"真实命令和输出位置","next":"审查","status":"verified","artifacts":[".rll/records/longrun-method-in-use/record.md"]}
```

```bash
python3 ./tracker.py --root <项目根> note --file <note.json>
python3 ./tracker.py --root <项目根> sync
python3 ./tracker.py --root <项目根> export > <backup.json>
```

按步骤登记交付物（plan item D）：`deliver --task <任务> commit:<sha> record:<路径> test-report:<路径> graph-findings:<路径> file:<路径>`，
或在 note 输入里加 `"deliverables": [...]`。登记的是"这一步产出了它"的声明，所以不要求路径已存在；
`GET /api/steps` / `GET /api/steps/<任务>` 每次读取都重新检查：缺失、内容已变更（登记版本取不回）、无法检查的项都列出并标注，
`.dual-agent/test-reports/<任务>/run-*.html` 按切片目录一并列出。只有已登记的路径/提交可经 `/api/file`、`/api/commit` 打开；HTML 报告也可按路径经 `/file/<路径>` 打开（同一套登记规则），报告里指向 `<任务>/run-*.html` 的相对链接因此能直接点开。
每个任务带标题（取这一步第一轮 Ralph 提交的标题行，没有就用任务 id）和一句现状（最后一轮，或最近一次收口的结果）。
文档清单只列这一步自己提到的文档：提交附带的 `**Context**:` 行里提到的不算；早期记录（没有 `docs_basis`）按这一步的轮次存档重新判断，被排除的份数会写在清单上，记录本身不改。

相同 id 和内容重试不增加版本；改内容保留新旧版本。time 可显式给出；省略时同 id 沿用首次时间。
需要表示新发生的动作请使用新 id。status 是执行者提供的观察标签，不能替代证据。

数据保存在 `.dual-agent/dev-tracker/ledger.sqlite3`，不进 Git。export 是可读证据备份，不是导入命令；
完整备份使用 SQLite backup API，或停止服务后保存数据库及尚存在的 WAL 文件。不要只复制运行中的主 DB。

浏览器只有 GET，无任意路径查询、无写操作、无外部资源。下载只允许已登记 artifact ID；
登记/下载都校验根目录、扩展名、符号链接和文件版本。允许根：`docs/design`、`.rll/records`、
`.dual-agent/longrun-method-in-use`；允许 `.md/.txt/.json/.png/.jpg/.html`。HTML 在浏览器里就地显示，但带沙箱策略（`sandbox; default-src 'none'`）：脚本不执行、没有同源权限、不能连网，只用内联样式和本页图片；其他非文本类型仍作为附件下载。
禁止目录默认不读取，包括真实凭据。固定历史来源可能含任务正文，用户应按本地开发资料管理；
这不是对历史正文自动脱敏的承诺。修改后的产物不能冒充旧版本，需重新登记。

默认 Node 回归通过 `cli/src/test/dev-tracker.test.ts` 真实调用 Python 测试；缺解释器、零测试、非零退出均失败。
可用 `RLL_TRACKER_PYTHON=/absolute/python3` 指定解释器。独立运行：

```bash
python3 ./run_tests.py
```

这些脚本随 `dev-tracker` skill 一起打包分发（`templates/skills/dev-tracker/scripts/`），
`ralph-lisa init` 会把它们发布到每个 agent 席位。margay-graph **不**随包分发，需按下节自行安装。
未宣称完成平台 App/S09 产品化。

## margay-graph

margay-graph 是 RLL 的代码图提取器：https://github.com/YW1975/margay-graph （原 YW1975/graphify，来源 Graphify-Labs/graphify）。
固定提交 `9cf36d734fc1190db6b17c5163da1eb9c6cad10c`，隔离环境 `.dual-agent/tools/margay-graph-venv`
（改名前装在 `.dual-agent/tools/graphify-venv` 的仍会被识别）。
一步到位：`ralph-lisa graph install`（或 `ralph-lisa init --with-graph`）会装固定提交、建图、让 post-commit 钩子随提交重建图、并把选测 runner 写进 `.ralph-lisa.json`。
只想看命令：`ralph-lisa graph provision` 打印下面两条；用本地 uv 建 Python 3.12 venv，再安装固定提交；不要执行全局 install/hooks。

```bash
uv venv --python 3.12 .dual-agent/tools/margay-graph-venv
uv pip install --python .dual-agent/tools/margay-graph-venv/bin/python 'git+https://github.com/YW1975/margay-graph.git@9cf36d734fc1190db6b17c5163da1eb9c6cad10c'
python3 ./graphify-code.py --root <项目根> index
python3 ./graphify-code.py --root <项目根> watch
```

**git 工作树**：工作树里没有自己的 venv 时，`ralph-lisa graph …` 借用主检出已装好的 margay-graph，
前提是它记录的提交就是上面的固定提交；CLI 通过环境变量 `RLL_GRAPH_VENV` 把同一个 venv 交给本脚本
（声明在 `ADAPTER_FEATURES`）。工作树自己建自己的图（第一次 sync 是完整构建），不写主检出。
要在工作树里单独装一份：`ralph-lisa graph provision --local` 或 `graph install --local`。
同一个图目录同一时间只有一个 `graph sync` 在写（锁在 `~/.rll/locks/`；本脚本 index/update 时还对 `RLL_GRAPH_WRITER_LOCK` 加 flock 并交给 graphify，所以被杀掉的 sync 留下的 graphify 没退出前，下一个 sync 不会开始写）；钩子的后台 sync 用 `--if-idle`，
别的 sync 正在跑就放弃；查询前和手动的 sync 最多等 `RL_GRAPH_LOCK_WAIT_MS`（默认 300000 毫秒）。
绕过 `ralph-lisa graph sync` 直接运行 graphify 写图目录的进程不在协调范围内。

index 只做代码 AST；watch/update 复用原生变化检测和缓存。图放 `.dual-agent/graphify-code`，
排除生成物、记录、文档、嵌套发布包；当前范围也不包含 HTML/CSS，所以不是 UI 全依赖图。
watch 前台运行，由启动者保存进程句柄、Ctrl-C 停止；status 中 running 是最近启动记录，
进程崩溃后可能陈旧，不是活性或新鲜度证明。无自动重启守护进程。查询需显式设置 GRAPHIFY_OUT 指向此目录。
代码图用于导航，进度以历史和产物证据为准；不从图节点数计算完成度。

## FDE 消费与业务关系

`fde-import --file <batch.json> [--standard <standard.md>]` 消费显式最小批次，
`fde-analyze --project <id> --standard <ref> [--task <id>]` 取得同一有界分析请求。
程序不调用模型；当前 agent 按 fde-runtime-improvement 真正分析后，以
`fde-complete --request <id> --file .rll/records/<task>/analysis.md` 记录结果。
无人消费保持 pending，输入改版后旧请求 stale；analyzed 不是业务验收。

`fde-register --file <relations.json> [--read-ref <ref> ...]` 登记轻量旁记，
嵌套路径不自动授权，只有调用者显式 --read-ref 的原件能读取和在本机打开。
`fde-query [--project P] [--q 中文] [--object-id R7] [--depth 2]` 与
`GET /api/fde` 提供同一当前投影；`fde-revoke --ref <ref>` 立即停止查询展示，
`fde-rebuild` 只重建 fde_projection，绝不能删除 ledger.sqlite3。
完整消费格式、状态及权限说明见相邻 fde-runtime-improvement/references/consumer.md。

导入的最小观察仍保存在已有 observations；历史账本不是可随意删除的缓存。
查询每次核源哈希/可访问状态，不展示已撤销或已变更来源中的缓存摘要。
原件不可读时可继续其它获准资料；退回原件也必须沿用授权。既有 export 只导出
开发观察，业务元数据通过 fde-query 的访问过滤读取，不从 export 绕过撤销状态。
