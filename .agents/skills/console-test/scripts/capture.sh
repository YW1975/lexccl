#!/usr/bin/env bash
# console-test capture script — captures stdout+stderr to a log file.
# Bash-specific: requires pipefail, PIPESTATUS.
#
# Usage:
#   capture.sh cli      "node app.js"      # foreground, wait for exit
#   capture.sh init-run                     # create a run dir, print its path
#   capture.sh stop     <run-dir>           # stop a background run by PID tree kill
#   capture.sh clean                        # remove runs older than last 5
#
# For background/server/GUI apps, do NOT use this script to launch.
# Instead, use Claude Code's Bash(run_in_background=true) with output
# redirected to the run dir created by `capture.sh init-run`.

set -euo pipefail

RUN_BASE="/tmp/console-test"

# ── helpers ──────────────────────────────────────────────────────────────────

create_run_dir() {
  local ts
  ts=$(date +%Y%m%dT%H%M%S)
  local run_dir="${RUN_BASE}/run-${ts}-$$"
  mkdir -p "$run_dir"
  echo "$run_dir"
}

write_meta() {
  local run_dir="$1" mode="$2" cmd="$3" pid="${4:-}"
  cat > "${run_dir}/meta.json" <<METAEOF
{
  "mode": "${mode}",
  "command": $(printf '%s' "$cmd" | python3 -c 'import sys,json; print(json.dumps(sys.stdin.read()))'),
  "cwd": "$(pwd)",
  "start_time": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "pid": ${pid:-null},
  "platform": "$(uname -s)"
}
METAEOF
}

# ── cli mode: foreground with pipefail ───────────────────────────────────────

run_cli() {
  local cmd="$1"
  local run_dir
  run_dir=$(create_run_dir)
  local log_file="${run_dir}/output.log"

  write_meta "$run_dir" "cli" "$cmd"

  # Run command; pipefail ensures tee does not mask failures
  set +e
  eval "$cmd" 2>&1 | tee "$log_file"
  local exit_code="${PIPESTATUS[0]}"
  set -e

  echo "$exit_code" > "${run_dir}/exit_code"

  # Update meta with end time
  python3 -c "
import json, pathlib, datetime
p = pathlib.Path('${run_dir}/meta.json')
m = json.loads(p.read_text())
m['end_time'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
m['exit_code'] = ${exit_code}
p.write_text(json.dumps(m, indent=2))
"

  echo ""
  echo "[console-test] Run complete. exit_code=${exit_code}"
  echo "[console-test] Log: ${log_file}"
  echo "[console-test] Run dir: ${run_dir}"
  return "$exit_code"
}

# ── init-run: create a run directory for external use ────────────────────────

run_init() {
  local run_dir
  run_dir=$(create_run_dir)
  touch "${run_dir}/output.log"
  write_meta "$run_dir" "bg" "${1:-unknown}" ""
  echo "$run_dir"
}

# ── stop: kill PID tree ──────────────────────────────────────────────────────

run_stop() {
  local run_dir="$1"

  if [[ ! -f "${run_dir}/pid" ]]; then
    echo "[console-test] ERROR: No pid file found in ${run_dir}"
    return 1
  fi

  local pid
  pid=$(tr -d ' \n' < "${run_dir}/pid")

  echo "[console-test] Stopping PID ${pid} and descendants..."

  # Recursively collect all descendant PIDs (depth-first)
  collect_descendants() {
    local parent="$1"
    local children
    children=$(pgrep -P "$parent" 2>/dev/null || true)
    for child in $children; do
      collect_descendants "$child"
    done
    echo "$parent"
  }

  local all_pids
  all_pids=$(collect_descendants "$pid")

  # SIGTERM all (leaf-first due to depth-first collect)
  for p in $all_pids; do
    kill "$p" 2>/dev/null || true
  done

  sleep 1

  # Check survivors and SIGKILL if needed
  local survivors=""
  for p in $all_pids; do
    if kill -0 "$p" 2>/dev/null; then
      survivors="$survivors $p"
    fi
  done

  if [[ -n "$survivors" ]]; then
    echo "[console-test] WARN: Survivors after SIGTERM:${survivors}, sending SIGKILL..."
    for p in $survivors; do
      kill -9 "$p" 2>/dev/null || true
    done
    sleep 0.5
  fi

  # Record end time
  python3 -c "
import json, pathlib, datetime
p = pathlib.Path('${run_dir}/meta.json')
m = json.loads(p.read_text())
m['end_time'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
m['stopped_by'] = 'user'
p.write_text(json.dumps(m, indent=2))
"

  echo "[console-test] Stopped. Log preserved at: ${run_dir}/output.log"
}

# ── clean: retain last 5 runs ───────────────────────────────────────────────

run_clean() {
  if [[ ! -d "$RUN_BASE" ]]; then
    echo "[console-test] Nothing to clean."
    return 0
  fi

  local count=0
  for dir in $(ls -dt "${RUN_BASE}"/run-* 2>/dev/null); do
    count=$((count + 1))
    if [[ $count -gt 5 ]]; then
      rm -rf "$dir"
      echo "[console-test] Cleaned: $dir"
    fi
  done

  echo "[console-test] Retained ${count} run(s) (max 5)."
}

# ── main ─────────────────────────────────────────────────────────────────────

case "${1:-}" in
  cli)
    shift
    run_cli "$*"
    ;;
  init-run)
    shift
    run_init "$*"
    ;;
  stop)
    run_stop "$2"
    ;;
  clean)
    run_clean
    ;;
  *)
    echo "Usage: capture.sh {cli|init-run|stop|clean} [args...]"
    echo ""
    echo "  cli      <command>     Run in foreground, capture to log"
    echo "  init-run [command]     Create a run directory, print its path"
    echo "  stop     <run-dir>     Stop a background run by PID tree kill"
    echo "  clean                  Remove runs beyond the latest 5"
    echo ""
    echo "For background apps, use Claude Code's Bash(run_in_background=true):"
    echo "  RUN_DIR=\$(capture.sh init-run \"npm start\")"
    echo "  # Then in Bash tool with run_in_background=true:"
    echo "  #   npm start > \$RUN_DIR/output.log 2>&1 & echo \$! > \$RUN_DIR/pid"
    exit 1
    ;;
esac
