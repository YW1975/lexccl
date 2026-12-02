---
name: inbound-reply
description: 回答“自动回外人”“这条该怎么答”——在允许回复时生成草稿并经外发门禁后发出。不负责：判断能不能回走 inbound-pipeline；接通渠道走 lark-inbound；外发内容审查走 outbound-review。
triggers:
  - "answer outsiders / reply loop"
  - "auto-answer feishu/wecom"
  - "answerFn / outbound reply"
---

# Inbound reply loop (E1c)

Completes the E1 receive→decide→reply chain. For each received message the pipeline already decides
the action + privacyView (E1a/p2a). E1c wires the reply:

```
receive → handleInboundMessage (decide) → [caller answerFn draft] → reviewOutbound(recipientTier) → transport.reply(leak-safe body)
```

## Safety (enforced)

- **The pipeline never fabricates answers.** `answerFn(msg)` is caller-supplied (the agent composes the
  answer). Production default = none → **non-autonomous** (the reply channel is wired and ready, but
  nothing is auto-sent until a caller opts in with an answerFn).
- **Every reply is re-gated** through `reviewOutbound` for the recipient's tier: outsiders get the
  REDACTED body; a credential draft is **VETO**'d (no send); only the leak-safe body goes out.
- **Non-answer decisions never reply** — refuse / execute / confirm-required do not auto-answer.
- `replyTo` (e.g. lark `chat_id`) is threaded from the received event so replies target the right chat.

## Wiring

- `registerInboundPipeline(transports, { ..., answerFn })` runs the loop when answerFn is present.
- `InboundTransport.reply?(replyTo, body)` is the transport's send (LarkInboundTransport.reply →
  `lark-cli im`). The session-start hook threads a default Lark IM runner; replies only fire when a
  'lark' transport is configured AND an answerFn is supplied.
