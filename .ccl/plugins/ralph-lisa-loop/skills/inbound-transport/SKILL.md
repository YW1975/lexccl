---
name: inbound-transport
description: 回答“接上入站”“session 启动就自动连”——注册一个接收外部消息的传输并接入安全管道。不负责：飞书具体接法走 lark-inbound；收到后怎么判走 inbound-pipeline；推送时机走 remote-interaction。
triggers:
  - "inbound transport / auto-connect"
  - "receive external message on session start"
  - "register transport with the pipeline"
---

# Inbound transport registration (E1 auto-connect mechanism)

Each session can auto-connect to a transport that delivers external messages; every received message
flows through the p2a safety pipeline (`handleInboundMessage`: authenticate principal → tier →
outbound-gate / destructive-guard → action). This module is the credential-free MECHANISM; the
concrete lark-cli adapter is E1b.


## 注册传输时：连接信息进隔离的专用存储

**接 IM 的硬规则。** 一个传输的登录/连接信息必须放在本项目专用的那一份里，
不要放进 CLI 的全局共享配置。共享配置多为单例、且"初始化"是替换不是追加：
另一台 session 配一次自己的应用，这台的凭据就消失，反之亦然 —— 两个 agent
互相把对方踢下线，而双方都以为是网络问题。

注册完要确认**收和发两条路都用的是同一份专用存储**。只接一条，另一条仍骑在
共享配置上，表现成"能收不能发"，看起来像渠道故障。

具体做法(建 profile、secret 走 stdin、每次调用带上它)见 lark-inbound。

## Port

```ts
interface InboundTransport { id; available(); start(onMessage); stop(); }
```

A concrete adapter (e.g. lark-cli `event consume`) implements this. `MockTransport` is the in-memory
reference + test double (`deliver(msg)` simulates a received message).

## Wire it

- `loadInboundTransports(cfg, seams)` builds the configured transports (`seams.makeTransport` supplies
  the concrete adapter; default = none → inert).
- `registerInboundPipeline(transports, {stateDir, nowMs, repoRoot?, onDecision?})` starts each available
  transport and routes received messages through `handleInboundMessage`. Best-effort — a throwing
  `start()` is skipped, never crashes the session.
- `runSessionStartHooks()` (called by `cmdAutoEngine` at startup) runs the wecom lifecycle hook + the
  inbound transport hook, so registration happens automatically on session start.

## Anti-spoof

The pipeline takes the tier from the **authenticated transport principal**, never from message body
text. Outsiders get read-only redacted answers; destructive instructions need owner/boss confirm +
backup. Until a concrete adapter + config exist, the hook is inert (registers zero transports).
