---
name: console-test
description: 回答“跑起来看看日志”“验证这个改动的运行输出”——把应用输出采集到文件再直接读。不负责：浏览器交互走 playwright-test；终端 TUI 走 wezterm-test；存证归档走 test-exec-evidence。
version: 0.2.0
argument-hint: "<command-or-scenario>"
---

# Console-Driven Manual Test

Verify runtime behavior by capturing application output to files and reading them directly.
Works with any application that produces console/terminal output.

## Capture Script

The script ships inside this skill dir, so it travels with the skill: `./scripts/capture.sh`
relative to wherever this SKILL.md is installed.

After `ralph-lisa init` that resolves to one path per agent seat —
`.claude/skills/console-test/scripts/capture.sh`,
`.agents/skills/console-test/scripts/capture.sh`, or
`.ccl/plugins/ralph-lisa-loop/skills/console-test/scripts/capture.sh`. Use the seat you are
running in rather than assuming a single location.

Modes:
- `capture.sh cli "command"` — foreground, captures stdout+stderr via tee, preserves exit code via pipefail
- `capture.sh init-run "command"` — create a timestamped run directory, print its path (for bg use)
- `capture.sh stop <run-dir>` — stop background run by recursive PID tree kill (SIGTERM then SIGKILL)
- `capture.sh clean` — retain last 5 runs, delete older

Run directory: `/tmp/console-test/run-{timestamp}-{pid}/`
Each run produces: `output.log`, `meta.json`, optionally `exit_code`.

## How to Launch Background Apps

Do NOT use `capture.sh` to launch background processes. Shell-level detach is unreliable across environments.
Instead, use Claude Code's built-in `Bash(run_in_background=true)`:

```
Step 1: Create run directory — capture the printed path as a literal string
  Bash: ./scripts/capture.sh init-run "npm start"
  Output example: /tmp/console-test/run-20260331T120000-12345
  -> Save this literal path. All subsequent steps use it directly (NOT as a shell variable).

Step 2: Launch app in background — paste the literal path from Step 1
  The app must run in the FOREGROUND of the background-managed shell so that
  Claude Code's tool runtime owns the process lifecycle. Do NOT use & to background it.
  Write the PID first, then exec the app:

  Bash(run_in_background=true):
    echo $$ > /tmp/console-test/run-20260331T120000-12345/pid && cd /path/to/app && exec npm start > /tmp/console-test/run-20260331T120000-12345/output.log 2>&1

Step 3: User interacts with the app, then says "done"

Step 4: Read the log — use the literal path
  Read: /tmp/console-test/run-20260331T120000-12345/output.log

Step 5: Stop and clean up — use the literal path
  Bash: ./scripts/capture.sh stop /tmp/console-test/run-20260331T120000-12345
```

IMPORTANT: Shell variables do NOT persist across separate tool calls. The agent must
extract the literal run directory path from Step 1's output and paste it into
Steps 2/4/5 as a hardcoded string. Do not use $RUN_DIR or any shell variable reference.

## Log Source Tiers

Not all output is capturable through stdout redirection. Use the right collection method:

### Tier 1 — Guaranteed (file-based capture)
- Main process stdout/stderr -> captured by capture.sh or redirect
- `DEBUG=*` output -> goes to stderr, captured automatically
- Application log files the app writes itself -> read directly with Read tool

### Tier 2 — Best-effort (inherited stdio)
- Child processes spawned with inherited stdio (fork, spawn with `stdio: 'inherit'`)
- May appear in `output.log`, but not guaranteed for all child process types

### Tier 3 — Requires separate collection
- Electron `utilityProcess` with separate pipes -> read app's own log file instead
- Browser DevTools console -> use `chrome-devtools MCP` tools (list_console_messages)
- Renderer process logs -> use DevTools MCP or app-side file logging

When planning tests, identify which tier each expected log pattern falls in.
If a critical pattern is Tier 3, do NOT rely on stdout capture — use the appropriate alternative source.

## Workflow

### Phase 1: Plan

1. Read the code changes (git diff, staged files, or specific files the user points to)
2. Extract observable signals: console.log/warn/error patterns with identifiable prefixes
3. Classify each signal by tier (1/2/3) and determine the collection method
4. Identify additional log files the app may write to
5. Build test scenarios:

```
Scenario: <name>
  Trigger:     <user action or automated command>
  Expected:    <pattern(s) that MUST appear, with tier + source>
  Forbidden:   <pattern(s) that must NOT appear>
  Source:      output.log | app-log-file-path | devtools-console
```

6. Present a numbered step-by-step test plan

### Phase 2: Execute

**For CLI apps (short-lived):**
```bash
./scripts/capture.sh cli "node app.js --arg"
```
Read output.log directly after the command exits.

**For servers / GUI apps (long-lived):**
Use the background launch sequence described above (init-run + Bash run_in_background).
Tell the user what to do in the app, wait for "done", then read the log.

**For additional log sources:**
- Read app log files directly: `Read /path/to/app.log`
- Query DevTools: `mcp__chrome-devtools__list_console_messages` (Tier 3 only)

### Phase 3: Verify

For each test scenario, check the collected output:

1. **Pattern matching**: Search for each expected pattern in the appropriate log source
2. **Forbidden patterns**: Scan for Error, FATAL, Exception, panic, stack traces
3. **Ordering**: If pattern A must come before B, verify line order
4. **Exit code**: For CLI mode, read `exit_code` file — non-zero means failure
5. **Anomaly detection**: Flag unexpected warnings, duplicate signals, performance outliers

Output per-step verdicts:
```
Step N — <Name>: PASS / FAIL / PARTIAL
- [PASS] `[Tag] expected msg` found in output.log:42
- [FAIL] `[Tag] other msg` not found
- [WARN] Unexpected: `TypeError: ...` at output.log:87
```

### Phase 4: Report

```markdown
### Test Results: <Feature Name>

| Step | Scenario | Result | Source | Notes |
|------|----------|--------|--------|-------|
| 1 | ... | PASS | output.log | ... |
| 2 | ... | FAIL | app.log | Pattern missing |

**Overall: N/M passed**
**Issues found:** ...
**Recommendations:** ...
```

### Cleanup

- For background runs: `capture.sh stop <run-dir>`
- Periodic: `capture.sh clean` to retain only the last 5 runs
- Verify no orphans: `ps aux | grep <app-name>`

## Rules

- Use `capture.sh cli` for foreground capture — do not improvise shell pipelines
- Use `Bash(run_in_background=true)` for background apps — do not use capture.sh to launch bg processes
- Default to snapshot verification (read log after done), not real-time tail
- Never claim Tier 2/3 output is guaranteed — be explicit about what may be missing
- If a step fails, diagnose before moving on — do not silently skip
- Keep test plans short — max 5-6 steps for a single feature
