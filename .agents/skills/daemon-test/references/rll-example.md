# cli-pty-daemon 实例

使用已构建的真实入口（源码构建 `cli-pty-daemon/dist/index.js`，或当前安装包对应路径）。脚本以 Node 启动入口，不 import 服务类，不 mock socket。

```bash
node <本skill目录>/scripts/rll-lifecycle.mjs \
  --daemon /absolute/path/cli-pty-daemon/dist/index.js \
  --evidence /absolute/path/task-evidence/daemon
```

只在 macOS/Linux 的 Unix socket 路径运行；Windows named-pipe 尚无此样例。需要该构建的 node-pty 原生依赖可用。运行时创建私有临时根与 stateRoot；证据目录必须在外面。脚本不连接默认 daemon、不启动模型，使用小型真实 PTY 程序计算输入结果，退出时回收所有本轮进程和数据。

结果：`result.json` 保存检查结果及失败原因；`events.jsonl` 保存真实 RPC/生命周期记录；daemon stdout/stderr 按进程保存。失败退出非零，已通过的局部检查仍保留。用于本仓自测时放在 `scripts/rll-self-test.sh --detached --wait -- ...` 内运行，核对工作 loop 不受影响。

契约来自 cli-pty-daemon/src/daemon-server.ts 与 pty-manager.ts：客户端断开不终止 PTY；重新连接后可 attach/订阅后续输出；daemon 重启清空内存态，不保证历史重放或任务恢复。样例按该范围断言，不声明 crash recovery。

本指南参考 [Testcontainers 官方 skills](https://github.com/testcontainers/claude-skills/tree/5263fe47160c3ef187b93de4b21d2d7380bce12e) 的依赖隔离思路，但脚本为本仓协议编写，没有复制其实现或强制 Docker。
