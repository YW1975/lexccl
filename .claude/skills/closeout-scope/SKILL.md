---
name: closeout-scope
description: 回答“这次收口别跑全量”“收口跳过测试”“大仓库每片都全量太慢”“收口只跑必要的就行”——设定一片结束时收口跑多少测试（全量 / 只跑必要的 / 跳过），作为项目默认或只对这一片。不负责：现在就跑测试取证走 test-exec-evidence；设计这一片测什么走 test-plan-authoring；任务范围与简单/严格模式走 task-intake；覆盖缺口多久盘点、何时经授权采集走 coverage-cadence。
invokes: [closeout-scope, closeout]
---

# Closeout scope

How much the slice-end closeout runs is the user's choice. Record the choice they state; do not pick one yourself, and never choose `skip` to save time unless the user asked for it.

| Scope | What the closeout does |
|---|---|
| `full` | every planned check runs again; the whole-suite check reuses nothing |
| `needed` (default) | the planned checks run; the whole-suite check runs only affected files and reuses unchanged passing evidence |
| `skip` | nothing runs; every check is recorded as unverified ("用户选择跳过"), never as a pass |

## Commands

```bash
ralph-lisa closeout-scope                         # show the current scope and where it comes from
ralph-lisa closeout-scope <full|needed|skip>      # set the project default
ralph-lisa closeout-scope <full|needed|skip> --this-slice   # only for the current slice
```

- **Where it is stored**: the project default is `closeout.scope` in the project's `.ralph-lisa.json` (only that key changes); a slice override is `.dual-agent/closeout-scope-<step>.json`. A slice override wins, then the project default, then `needed`.
- **Output**: the line `收口范围：<全量|只跑必要的|跳过>（<这一片，用户设置|项目默认|缺省>）`. Show it to the user as the confirmation.
- **Errors**: a value other than the three exits 2 and writes nothing. A stored value that is not one of the three makes the next closeout run nothing and say why; fix it with the command rather than editing the files by hand.

## Choosing project default or this slice

Use `--this-slice` when the user speaks about the current work ("这次先跳过", "这一片就跑必要的"). Set the project default when they speak about the project or every slice ("这个仓库以后都别全量", "大仓库每片都全量太慢"). If it is unclear and the difference matters, ask once which they mean.

## Who reads it

`ralph-lisa closeout` explicitly runs the current slice closeout using this scope. Submission and next-step do not run it automatically; the first line of its summary and of the closeout push states the scope and its source, so the user and Lisa can see how much actually ran. Before submitting, do not add a whole-suite run out of habit; when the gate already ran the whole suite on the same tree, cite that run.

The explicit command exits 0 only for a passing closeout, 1 for failure, and 2 for incomplete, deferred or blocked verification. Existing acceptance and physical evidence checks still apply.
