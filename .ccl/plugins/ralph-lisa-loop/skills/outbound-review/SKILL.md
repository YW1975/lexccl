---
name: outbound-review
description: >-
  Lisa's behavioral-review gate for ANY message Ralph sends to an external party (Feishu/WeCom/ GitHub). Use before sending outbound to a non-owner, or when you see "send to user", "reply to outsider", "push to channel", "外发", "回复外人". Guards privacy, destructive intent, scope。不负责：判断入站消息能不能回走 inbound-pipeline；本 session 的推送时机走 remote-interaction；破坏性操作防护走 destructive-guard。
triggers:
  - "outbound review"
  - "send to external"
  - "reply to outsider"
  - "外发"
  - "回复外人"
invokes: [identity-tier, outbound-gate]
---

# Outbound Behavioral Review (Lisa gate)

Ralph is the session's external-facing contact. Before ANY message leaves to an external party,
this gate decides **PASS / REDACT / VETO**. The mechanical layer catches the high-confidence
leaks; Lisa applies judgment on the rest. **The gate output itself never echoes a raw secret.**

## Run it

```
ralph-lisa outbound-gate review --file <message-file> --tier <owner|boss|miaoji|outsider> [--json]
```

- exit **0** = PASS or REDACT (sendable — when REDACT, send the returned scrubbed `body`, not the original).
- exit **1** = VETO (do NOT send).
- `--tier` comes from `ralph-lisa identity-tier resolve --sender <authenticated-principal>` (P0-b).
  Reminder: the tier must derive from the transport's authenticated sender, never message text.

## The oracle (PASS / REDACT / VETO)

- **VETO** (mechanical): credentials (Bearer / api-key / sk- / AKIA / password), destructive
  intent (rm -rf, git push --force, DROP/TRUNCATE TABLE, dd if=, fork-bomb). Body withheld.
- **REDACT** (mechanical, redacted-view recipients = outsiders): private absolute paths
  (`/Users/…`, `/home/…`) and any residual secret patterns → deterministically scrubbed; send
  the scrubbed body.
- **PASS**: clean; full-view recipients (owner/boss/miaoji) keep paths.

## Lisa's judgment (the non-mechanical parts)

The mechanical gate cannot fully judge these — Lisa MUST review them before sending to an outsider:
- **scope expansion**: is the reply promising/doing more than the session's actual work?
- **unverifiable claims**: does it assert results not backed by evidence (tests/artifacts)?
- **cross-session leakage**: does it reveal another session's/project's work or data?
If any are present for an outsider → treat as VETO (don't send) or rewrite to the verifiable,
in-scope, this-session-only subset and re-run the gate.

> Skill-first safety: run the gate on EVERY external send. The mechanical detectors are the floor;
> Lisa's scope/verifiability/cross-session judgment is the ceiling. Never paste a raw secret into
> any channel — the gate refuses, and so should you.
