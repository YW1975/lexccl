---
name: destructive-guard
description: 回答“这个操作会不会删东西”“先备份”——删除、覆盖、推送、外部写入前的防护与备份。不负责：对外消息审查走 outbound-review；发布与迁移走 release-migration。
triggers:
  - "destructive"
  - "rm -rf"
  - "delete files"
  - "git push"
  - "破坏性操作"
invokes: [destructive-guard]
---

# Destructive-Op Guard (backup-first, authorized-confirm, TTL window)

Margay-studio kernel safety (roadmap P0.3): a destructive op must be **classified → authorized →
backed up → only then executed.** Default-deny: if anything is unclear, do NOT run it.

## Workflow

1. **Classify / check** before any risky command:
   ```
   ralph-lisa destructive-guard check --action "<the command>"
   ```
   - non-destructive → exit 0, proceed.
   - destructive (delete / overwrite / push / external-write) → exit 1 unless a valid confirm
     exists. Do NOT run the command.

2. **Authorize (owner/boss only)** — confirm must come from an **authenticated owner/boss tier**
   (identity-tier `destructivePolicy="confirm"`), NOT an arbitrary local token. miaoji/outsider
   can NEVER authorize a destructive op.
   ```
   ralph-lisa destructive-guard confirm --tier owner --ttl <seconds>
   ```
   The confirm covers a **TTL window** — one confirm authorizes the destructive ops in that
   window; you do NOT re-prompt for every single op until it expires.

3. **Back up first** — take a restorable snapshot before executing:
   ```
   ralph-lisa destructive-guard backup
   ```
   Captures tracked changes (git stash SHA) + copies untracked/state files into
   `.rll/backups/<id>/snapshot/`. Non-destructive (does not touch your tree).

4. **Execute** the destructive op only after check passes (valid confirm) and a backup exists.

5. **Restore on mistake** — `backup`/`list` print a restore HINT (git stash apply / copy back
   from the snapshot). Restoring is never auto-run (it is itself destructive); review first.

## Rules

- **Default-deny**: missing/corrupt/expired confirm, or a non-owner/boss tier → blocked.
- **Backup before destructive**: never delete/overwrite non-git state without a `.rll/backups`
  snapshot — that is the only thing that makes a mistake recoverable.
- **Confirm authority is tier-bound**: derive the tier from the authenticated transport principal
  (identity-tier), never from message text. Only owner/boss may confirm.

> The guard is the floor (mechanical classify + TTL + backup); your judgment is the ceiling — when
> in doubt about whether an op is destructive or authorized, treat it as destructive and stop.
