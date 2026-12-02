---
name: test-exec-evidence
description: 回答“跑一下验证”“证据存哪了”“这个绿可信吗的执行部分”——按技术栈执行测试、记录结果、保存截图与日志。不负责：设计测什么走 test-plan-authoring；判断断言强弱走 test-review；浏览器交互走 playwright-test；终端交互走 wezterm-test；桌面应用走 desktop-test；daemon 生命周期走 daemon-test。
---

# Execution evidence

Keep the command, actual exit status and relevant output together. When available,
include run identity, task/slice identity and source revision so a later reviewer can
establish which execution the evidence supports. Missing artifacts may mean uncertainty;
a recorded failure is not an omission or a pass.

Use terminal, browser, device or service tooling appropriate to the behavior. Screenshots,
logs and traces can help when they show the relevant result; an image path alone does not
prove a UI works. No Visual-Evidence field is required. Do not fabricate missing metadata.

要看 CLI 或服务真实运行时的输出（日志、报错、启动信息），用 console-test 把输出采集到文件再读，不靠终端里一闪而过的内容下结论。

## 真实测试在隔离环境里跑

会起真实进程、调用外部依赖（真实 agent、浏览器、服务、压测）或改动系统状态的测试，在隔离环境里执行，不和正在工作的 loop 共用 tmux、终端窗格、状态目录或进程组：去掉 `TMUX`、`TMUX_PANE` 和 `RL_` 开头的会话变量，用这次运行自己的 tmux socket 和短路径的私有 `TMUX_TMPDIR`，只按自己记下的 pid 或进程组清理，跑前跑后核对本机正在运行的 loop 进程还在。预设里标了 `isolated` 的层级，`ralph-lisa test --auto` 默认就这样执行。做法见 workspace-isolation。

## Which tests to run after a change

Run what `ralph-lisa graph impact` selects for the working-tree change (or the gate's
selection runner, `selection: "impact"` / `"py-impact"` in `.ralph-lisa.json`, which also
writes a receipt the submit gate re-verifies). It lists each selected file with the reason.
A small change does not need the whole suite, and a hand-picked file list misses callers you
did not know about. When it says the layout is unsupported, choose by the risks of the change
and say so. How much the slice-end closeout runs is the user's choice (`ralph-lisa
closeout-scope`: full, needed by default, or skip); a full run there also logs any test the
selection missed. Do not repeat a whole-suite run the gate already made on the same tree.

For requested latency measurement or version comparison, use stack-performance with the same real functional run. Keep correctness and all failed/timeout outcomes; do not infer missing stages or start performance tests for ordinary functional acceptance.
