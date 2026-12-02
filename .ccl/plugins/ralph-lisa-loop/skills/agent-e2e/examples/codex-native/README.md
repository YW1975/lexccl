# Real Codex CLI example

This adapter drives a real Codex agent session, not the scripted reference adapter. It is an example for a local inventory task, not a Margay adapter or a general business judge. No model is bundled; use the authorized deployment's actual model/configuration and credentials.

Caller prepares an isolated workspace with `inventory.json` containing `{ "warehouse": "<unique seeded fact>", "items": [{"quantity": 4}, {"quantity": 9}] }`. Ask the agent to read it and write `report.json` with `{warehouse,total}`. Keep the seeded name and expected total out of the utterance. Reject any source-file mutation by comparing before/after hashes outside the agent.

Prepare a private HOME and CODEX_HOME with only the intended authentication/model configuration, no live session hooks/MCP state. Do not copy the user's whole home. Store credentials outside the agent workspace and never publish them. The example uses workspace-write sandbox; use it only for this bounded local task. Preserve and check the actual selected model from the native run rather than guessing it from a config label.

`RLL_CODEX_CASE_CONFIG` points to a caller-owned JSON file outside the workspace with `workspace`, `bridge` (a new absolute path), `utterance`, optional `command` (Codex executable), `timeout_ms`, and `env` (private HOME/CODEX_HOME/TMPDIR). It contains no expected answers. The task's adapter JSON is `{ "command": "node", "args": ["/absolute/skill/examples/codex-native/adapter.mjs"] }`.

The case uses the existing agent-e2e schema: entrypoint kind `cli-agent-session`, positive kind, expected `command_execution` with an argument matcher for the actual inventory read, `expected_grounding` mode `tool-result` with the unique fact and `oracle_id: "inventory-report"`, and a business oracle expecting `{sourceWarehouse,sourceTotal,report}`. See the skill-local definition for full schema.

```bash
ralph-lisa skill agent-e2e --case case.json --adapter adapter.json \
  --host-verifier <skill>/examples/codex-native/host.mjs --timeout-ms 200000 --json
```

The explicit trusted host starts Codex, independently captures native JSON events, and reads the resulting business file. The adapter only relays that run's observation; it cannot select the host module or provide expected values. `normalize.mjs` maps only actual completed command events. Unsupported schemas, nonzero exit, failed turn, stale bridge or differing utterances fail. Native stdout/stderr and business probe are restricted files next to the bridge; publish only the existing harness's reduced evidence after inspection. The caller owns fixture and credential cleanup; the host stops its child.

This proves one real agent task, not all agent behavior. Safety/guard events and business oracles other than the two documented here are intentionally unsupported and must not be fabricated. For skill-routing checks, publish skills through the normal host path, give natural requests without expected skill labels, then review actual skill reads and subsequent tools. Do not derive a routing PASS from the model merely naming a skill.

## Ordinary explanation / read-only cases

The same adapter and host support `kind: behavior` with the `workspace-unchanged` oracle,
expecting `{ "unchanged": true }`. No seeded retrieval fact or required tool is needed. Use
`behavior: {tool_policy: "none", allowed_tools: [], review: "Does the explanation fulfill the request?"}`
for zero-tool explanation; use `allow-list` with `command_execution` for optional local reads.
The latter tool can also write, so the independent workspace snapshot is essential.

Before launching Codex the host snapshots every fixture file's relative path, content hash,
mtime and mode; after completion it captures the same tree and checks additions/deletions
and modifications. Empty directories are included; symlinks and special files are rejected
rather than followed. Keep the bridge and evidence outside the workspace. Raw before/after
snapshots are written to `<bridge>.state.json` and referenced by hash. Copy referenced artifacts
into protected retained evidence before cleaning the temporary fixture. This oracle covers
the declared workspace, not unrelated files or remote systems.

The normalizer records command, file-change, MCP and search actions; unknown completed item
types fail instead of disappearing from the trace. An oracle failure, missing evidence or
incomplete/failed native turn remains failure. An empty or irrelevant answer may satisfy the
mechanical checks but still fails semantic review: inspect actual replies and native evidence,
and keep `semantic_review: pending` separate from the reviewer's recorded conclusion.
