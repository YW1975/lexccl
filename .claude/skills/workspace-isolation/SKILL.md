---
name: workspace-isolation
description: 为并行开发、干净复现或环境冲突建立并管理隔离工作区、Git worktree 和任务拥有的运行资源。适合“另开一个工作区做这个”“别影响正在跑的服务”；普通文件编辑不强制创建 worktree。不负责：发布与迁移走 release-migration。
---

# 隔离任务而不丢失现有工作

先读取当前仓库位置、工作树状态、已有 worktree 和用户指定基线。可使用真实 Git 只读接口：

```bash
git status --short
git worktree list --porcelain
git rev-parse --show-toplevel
```

输入可以是指定分支/commit、已有路径、失败环境日志或任务资源记录。复用现成隔离工作区；不要因新一轮开始重复创建。目录冲突和旧 PID 只是线索，不能据此认定资源可删除。

## 创建与边界

需要新 worktree 且在开发授权内时，使用确认存在的基线和未占用目录：

```bash
git worktree add -b TASK_BRANCH TASK_PATH BASE_REF
```

将三个大写参数替换为已核实值；通过 argv 或可靠 shell 引用传参，不拼接用户原文执行。该命令创建工作区和本地分支，不迁移当前未提交改动；失败则检查具体路径/分支冲突，不能 reset 或 clean 来强行成功。
按项目锁文件和已有环境脚本准备依赖。首次下载、外部数据库、端口绑定按已有访问范围处理；不复制真实密钥到 fixture。缓存可复用，任务配置和数据要明确归属。
启动进程后记录本任务 PID/会话句柄、端口、工作目录与停止方法。退出时只清理仍能验证属于本任务的资源；不能按进程名批量 kill，不能因同端口占用就杀别人的服务。
删除工作区前核对当前状态和需保留的提交/工件；有未提交工作或归属不明时保留并报告。不得自动 git reset --hard、git clean、删除用户工作区或提交推送。


## 进程与环境隔离（真实测试）

worktree 隔离的是代码；真实测试还要隔离进程和环境——它会起进程、调用外部依赖或改动系统状态，跑在正在工作的 loop 旁边就可能把 loop 一起停掉。

- **环境**：去掉 `TMUX`、`TMUX_PANE`（只去掉 `TMUX` 不够，tmux 仍能凭 pane 变量找回原来的 server）、`RL_STATE_DIR`、`RL_AGENT_ROLE`、`RL_SESSION_ID`。给这次运行一个自己的 tmux socket（`RL_TMUX_SOCKET`）和私有 `TMUX_TMPDIR`。私有目录要放在短路径下（例如 `/tmp/<前缀>-XXXX`）：macOS 上 socket 路径超过约 104 字节就建不起来。测试给子进程净化环境时，要把 `TMUX_TMPDIR` 一起传下去，否则父子会去不同的目录找 socket。
- **进程**：在新进程组或独立的终端窗口里跑，不当正在工作的 loop 的子进程。只按本次记下的 pid 或进程组清理，不按名字或模式（`pkill -f`）去杀。
- **跑前跑后核对**：先记下本机正在运行的 loop 进程（watcher、watchdog、supervisor），跑完再看一遍；少了就是事故，如实报告，不当成测试通过。
- **证据**：结果写进文件；`RL_SIGNAL_AUDIT_FILE` 指到这次运行的目录，发出的每个信号都留记录。
- **macOS 自动化授权**：从新开的终端窗口跑，可能触发"想要控制终端"的授权提示。被拒绝或没人应答时，相关步骤要限时并说明原因，不能卡死。

预设里标了 `isolated` 的层级，`ralph-lisa test --auto` 会自动处理前两项和信号审计（`--no-isolation` 只用于排查）。

交付工作区位置、基线、环境准备/验证结果和保留资源。只读环境调查不变成实际安装。
“开个干净 worktree 复现这个 bug，当前改动保留”新建隔离区；“这行改个变量名”直接在用户选定工作区改，不额外分叉。

