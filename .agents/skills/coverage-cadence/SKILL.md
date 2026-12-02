---
name: coverage-cadence
description: 回答“每 5 个任务盘点覆盖”“覆盖图太旧了”“补采覆盖数据”——设定覆盖缺口盘点频率，复用有效旧覆盖，提出有开销和价值说明的单次采集请求。执行须本次用户授权。只调本片测试范围走 closeout-scope；普通测试取证走 test-exec-evidence。
invokes: [coverage-cadence, impact-closeout]
---

# 覆盖盘点与授权刷新

使用当前或用户指定项目的 `.ralph-lisa.json`、测试清单、变更/选测证据和 `.dual-agent/impact/runtime-map.json`。已有用户裁定继续有效；用户要求每次执行前授权时，频率设置、方案批准、Lisa PASS 和历史同意都不能代替本次授权。普通“跑一下测试”不等于要求额外补采覆盖。

先只读检查当前 `ralph-lisa` 可执行文件实际指向的包：该包须包含 `scripts/coverage-refresh.mjs`。不要用 `impact-closeout --status` 探测旧版支持情况——旧版可能忽略参数并直接执行全量。本仓开发中若全局包未升级，用已构建的 `node cli/dist/cli.js` 代替下文 `ralph-lisa`；其它项目使用已升级的 CLI。运行前确认能力，不把新技能说明当成旧程序已具备授权防护。

```bash
ralph-lisa coverage-cadence             # 查看频率与周期计数
ralph-lisa coverage-cadence manual      # 默认：只手动盘点
ralph-lisa coverage-cadence 5           # 每 5 个代码任务收口盘点；不会执行采集
ralph-lisa impact-closeout              # 按现有影响分析提出增量请求，不执行测试
ralph-lisa impact-closeout --files test/a.test.js test/b.test.js
ralph-lisa impact-closeout --full       # 明确提出全量范围的请求，仍需授权
ralph-lisa impact-closeout --status
```

设定频率只修改项目的 `coverage.cadence`。`.dual-agent/coverage-cadence-state.json` 记录代码任务数；同一任务的重试/评审不重复计数，文档任务不计入。到期只盘点缺口，不执行配置里的 shell 覆盖命令，不因影响未知升级成全量。没有有价值的额外范围则不提执行请求；未知时请用户或结合源码明确范围。

向用户展示实际请求 ID、项目、输入版本、测试文件范围，以及可复用/必要运行顺带/额外补采/缺覆盖/历史不可判的数量。数量是测试文件数，不是断言数。开销只引用同范围、同运行条件的实测；没有则说耗时未知，CPU/内存/外部费用没测就不报零。价值是补充测试→函数正向执行证据以辅助选测和导航，不能证明完整动态调用链。

用户明确批准这次具体请求后，才执行：

```bash
ralph-lisa impact-closeout --approve <request-id>
# 使用当前 session 已收到的匹配决策回复（含混自由文本不是批准）：
ralph-lisa impact-closeout --from-decision
ralph-lisa impact-closeout --defer <request-id>
ralph-lisa impact-closeout --skip <request-id>
```

请求保存在 `.dual-agent/coverage-refresh/requests/`，最新状态在 `latest.json`，结果和逐测试数据在 `runs/`。待授权请求返回 exit 2，表示尚未完成测试，不能报绿。授权绑定项目、输入树、运行条件和测试范围，24 小时过期且只能消费一次；输入变化须新请求，失败/中断不能自动重跑。专用锁冲突时先看状态与所属进程；不能按锁的年龄盲删。稍后保留请求且周期不再次催促，可手动重新盘点；跳过重置周期但不伪造最近采集时间。

远程互动打开时走既有决策卡/可信回复渠道；其它决策占槽则保留请求，不覆盖。卡片只含路径、数量、输入哈希和开销说明，不含环境值、源码或凭据。只有用户已开启远程互动时才推送；否则保留本地请求。

## 有效旧覆盖与输出

执行通过不等于采过覆盖。逐测试覆盖的 run、输入树、Node/平台、配置、环境必须独立匹配；变更影响不能判定时只作历史。项目可在 `coverage.inputs` 声明环境契约：`{"environment":{"complete":true,"keys":["实际影响测试的环境变量"]},"externalState":"none"}`；只有确认测试不依赖可变外部状态且变量清单完整才能声明。没有声明也能采集，但不能把历史记录复用成当前有效证据。

目前增量执行只支持 Node test collector；Python/其它适配器说明“不支持增量”，继续保留原有工具，不静默改跑全量。先实现普通执行再补覆盖会增加重跑开销，优先在已经需要执行的测试上经授权顺带采集。缺覆盖默认留待下次必要执行，不强迫已跑过的测试重跑。

成功仅替换本次实际采集测试的观测，包括确实采到的空函数集合。未采到数据不能当空集合；失败/部分结果不替换有效 map。未重跑测试保留原日期和版本，已删除测试退出当前索引但留历史。旧 v1 只作历史正向证据；v2 装配日期不是全量采集日期。

同一次执行更新运行证据、覆盖 map、周期状态和既有查询页面；分别报告测试、采集、页面三个结果。全景和切换入口保留，浏览器需重新加载。页面失败不重跑测试，可单独重试：

```bash
ralph-lisa impact-closeout --refresh-page <completed-request-id>
```

真实 RLL 仓的采集经 `scripts/rll-self-test.sh` 隔离；普通项目在自身目录执行。页面没有生成过或图谱无法核实，明确说明采集完成但页面未更新，不把旧页面说成最新。完整动态调用链不在本流程范围。
