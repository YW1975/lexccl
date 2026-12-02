---
name: xplatform-smoke
description: 回答“各平台都能起来吗”“发版前的跨平台冒烟”——为每个发行平台准备自动化的启动与核心流程冒烟。不负责：发版本走 release-migration；浏览器交互走 playwright-test；终端交互走 wezterm-test。
triggers:
  - "cross-platform smoke / x64 / windows"
  - "release smoke test"
  - "x64 login blocker / windows ripgrep"
  - "smoke harness template"
invokes: [smoke-template]
---

# Cross-platform smoke template (X8 D)

margay R5: there was no automated x64/Windows smoke, so blockers (x64 `/login`, Windows bundled
`ripgrep`) only showed up in production logs. This provides a reusable per-platform smoke skeleton so
every shipped platform gets a launch → login → core-feature check before release.

## 真实测试在隔离环境里跑

会起真实进程、调用外部依赖（真实 agent、浏览器、服务、压测）或改动系统状态的测试，在隔离环境里执行，不和正在工作的 loop 共用 tmux、终端窗格、状态目录或进程组：去掉 `TMUX`、`TMUX_PANE` 和 `RL_` 开头的会话变量，用这次运行自己的 tmux socket 和短路径的私有 `TMUX_TMPDIR`，只按自己记下的 pid 或进程组清理，跑前跑后核对本机正在运行的 loop 进程还在。预设里标了 `isolated` 的层级，`ralph-lisa test --auto` 默认就这样执行。做法见 workspace-isolation。

## Generate the template

```
ralph-lisa smoke-template emit --platform <macos-arm64|macos-x64|linux|windows> [--json]
```

Copy the emitted skeleton into the project's e2e/smoke dir, fill the placeholders, and wire it into the
release gate per platform. Each template covers:

- **Launch** — cold-start without crash.
- **Login** — valid creds succeed; empty/invalid key shows a clear error (not a crash) — the x64
  `/login` blocker class.
- **Core feature** — e.g. ripgrep-backed search returns results; one end-to-end task completes.
- **Platform notes** — windows: `.exe` build + `rg.exe` on PATH; x64: verify `/login` on the x64 build.

## Why

A platform you ship but don't smoke is a blind spot — exactly how x64/Windows blockers escaped. This
template makes the per-platform launch/login/core checks the default, reusable across projects. Closes
the X8 governance batch (A registered=implemented · B skipped≠forgotten · C changed≠untested · D
platform≠unsmoked).
