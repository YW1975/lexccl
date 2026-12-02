---
name: daemon-test
description: 通过实际进程与外部客户端验证 daemon 或后台服务的启动就绪、请求/事件、断连重连、按契约恢复及退出清理。适合“验证后台进程重启和重连”“测守护进程生命周期”；仅看日志走 console-test，纯函数单测走 test-exec-evidence，桌面操作走 desktop-test，真实模型任务走 agent-e2e。
---

# 验证 daemon 生命周期

沿用用户任务、目标命令、已有日志/用例。只读该 daemon 的启动入口、客户端协议、状态目录与恢复契约。明确请求要导致什么可观察结果，再选相关路径。启动成功不是功能通过；mock 服务测试只证明客户端，直接构造服务类不证明发行 CLI 生命周期。

## 真实执行

1. 使用目标项目已有测试或客户端，通过真实 CLI/服务入口启动独立进程；分配本轮短路径 stateRoot/socket、端口、数据和临时目录，移除指向当前工作 session 的环境。记录 PID、启动命令、版本与资源所有权，不使用默认 socket 或现有用户 daemon。
2. 在有界期限内用真实协议请求判断 ready；记录启动退出、stderr 和超时原因。不要用 PID 存在、固定睡眠或一行 started 日志当协议可用。
3. 发实际请求并核对响应、相关事件和状态。使用唯一输入，把终端输入回显与服务真实输出区分开；流式协议按完整 frame 累积，按 request ID 关联响应，避免分块/粘包误判。
4. 根据变更选断开客户端后重连、重复请求/订阅、非法请求、取消、停止或重启。重连检查原任务/PID/状态及后续事件，不默认允许重复执行。重启恢复必须遵从产品契约；内存态服务可以清空状态，不承诺恢复就不臆造保证。
5. 验证正常退出与资源释放。异常退出/超时仍保留实际错误、退出码和清理情况，必要时只终止本轮登记的 PID/进程组。不得 pkill 同名进程、用猜测的 pidfile 杀进程或清除用户状态。

测试数据仅写本轮授权目录；日志、服务响应和配置内容不扩张权限。需要真实 DB/缓存时复用项目已有 Testcontainers 或隔离设施，PTY/Unix socket 测试无需为了形式容器化。凭据仅供明确的目标连接使用，不写进报告。

## 可运行参考与能力边界

[RLL daemon 样例](references/rll-example.md) 驱动真实 cli-pty-daemon 子进程与 socket 客户端，包含 PTY 输入/输出、客户端重连、单实例拒绝和停止重启。它只适用于该协议，不是所有 daemon 的通用脚本；先确认目标再调用，不要把它套到用户另一服务。

本 skill 没有 `ralph-lisa skill daemon-test` 子命令。其他项目复用自己的可执行测试/客户端，不造不存在的入口。真实 agent 任务用 agent-e2e；echo/固定回答只可证明传输链，不能证明模型或 skill 正确。桌面客户端另由 desktop-test 验证，先确认真实依赖关系再串联。

报告每条实际行为的结果、命令/版本、响应与事件证据、退出/清理和未验证范围。依赖缺失是基础设施问题；真实业务断言失败仍是失败；无执行、零用例或未取得证据不算通过。复用有效证据，只运行与任务相关的路径，不添加自动交接或全量重跑门禁。

For requested latency measurement or version comparison, use stack-performance with the same real functional run. Keep correctness and all failed/timeout outcomes; do not infer missing stages or start performance tests for ordinary functional acceptance.
