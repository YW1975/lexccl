---
name: gh-issue-file
description: 回答“对外提个需求”“发 issue 给上游”——用可审计的 issue 渠道向外部提请求。不负责：处理收到的 issue 走 gh-issue-triage；协同规则本身走 collab-governance；内容审查走 outbound-review。
triggers:
  - "file an issue"
  - "open an issue"
  - "对外提需求"
  - "发 issue"
invokes: [gh-issue]
---

# File Outward GitHub Issue (governed E2 channel)

GitHub issues are the **auditable, traceable** channel for collaboration with outsiders or other
sessions (margay-studio roadmap E2). Anything you'd otherwise say to a non-owner that asks them
to do work should be a GitHub issue — not free chat.

## Run it

```
ralph-lisa gh-issue file --repo <owner/repo> --title "<title>" --body-file <path> [--tier <t>] [--json]
```

- exit **0** = issue created (prints the issue URL).
- exit **1** = VETO (blocked by the outbound gate — do NOT post) or a gh error.

## It is GATED by the outbound behavioral gate (P0-c)

The title and body are run through `reviewOutbound` (recipient tier defaults to `outsider`, the
most-redacted view, because a public issue is externally visible):
- **VETO** (credentials / destructive intent) → the issue is NOT created; rewrite without the
  secret/destructive content and try again.
- **REDACT** (private paths) → the issue is created with the scrubbed content (paths → `[PATH]`).
- **PASS** → created as-is.

So you can never accidentally leak a secret, a private path, or destructive instructions into a
public issue. The CLI output is leak-safe (it never echoes a raw secret).

## When to use vs not

- **Use** for: asking another repo/team/session to do work; reporting a bug upstream; any
  collaboration request that should be tracked and reviewable.
- **Do NOT** use the gate as an excuse to dump internal detail — keep the issue to the minimal,
  this-session, verifiable subset (the same scope/verifiability judgment as the outbound-review skill).

> The governed channel: outsider/other-session collaboration goes through issues (auditable),
> not free chat. The outbound gate guarantees nothing sensitive leaks into the public record.
