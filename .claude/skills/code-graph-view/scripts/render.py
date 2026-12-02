#!/usr/bin/env python3
"""Render the project's verified code graph, or an explicitly labelled snapshot.

No network dependencies, server, source mutation or model calls. Output is a
point-in-time HTML artifact: reopening it does not recheck the working tree.
"""
import argparse
import datetime
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def status(project):
    result = subprocess.run(["ralph-lisa", "graph", "status", "--json"], cwd=project,
                            capture_output=True, text=True, timeout=60)
    if result.returncode not in (0, 1):
        raise ValueError("graph status failed: " + result.stderr.strip())
    data = json.loads(result.stdout)
    if not isinstance(data, dict) or not data.get("graphDir"):
        raise ValueError("graph status did not provide graphDir")
    if result.returncode != 0 and data.get("state") == "fresh":
        raise ValueError("graph status returned failure with fresh state")
    return data


def runtime_evidence(path, static_commit):
    """Read existing evidence only; never infer current symbols or trigger collection."""
    result = {"state": "missing", "source": str(path) if path else "未指定", "nodes": [], "links": []}
    if path is None:
        return {**result, "message": "未加载覆盖证据：快照模式需显式指定 --runtime-map；不读取当前目录的记录。"}
    try:
        with path.open("rb") as stream:
            data = stream.read(128 * 1024 * 1024 + 1)
        if len(data) > 128 * 1024 * 1024:
            raise ValueError("覆盖输入超过 128 MiB")
        record = json.loads(data)
        if not isinstance(record, dict) or type(record.get("v")) is not int or record["v"] not in (1, 2):
            raise ValueError("不支持的覆盖记录版本")
        tests, functions = record.get("tests"), record.get("fn")
        if not isinstance(tests, list) or not all(isinstance(t, str) and t for t in tests):
            raise ValueError("tests 必须是非空名称的数组")
        if len(set(tests)) != len(tests) or not isinstance(functions, dict):
            raise ValueError("重复测试标识或无效 fn 索引")
        for field in ("created_at", "built_at", "tree"):
            if record.get(field) is not None and not isinstance(record[field], str):
                raise ValueError("无效覆盖元数据：" + field)
        observations = record.get("observations") if record["v"] == 2 else None
        if record["v"] == 2 and (not isinstance(observations, dict) or any(not isinstance(observations.get(t), dict) or not isinstance(observations[t].get("functions"), list) for t in tests)):
            raise ValueError("v2 缺少逐测试观测")
        def provenance(test):
            if observations is None:
                return ""
            o = observations[test]
            return f"采集 {o.get('captured_at') or '未知'} · 提交 {o.get('built_at') or '未知'} · 树 {o.get('tree') or '未知'} · run {o.get('run_id') or 'legacy'} · {o.get('status', '未知')} · 历史证据，当前有效性须另行盘点"
        nodes = [{"observation": provenance(t), "id": "coverage:test:" + t, "label": t, "decl_kind": "test", "source_file": t} for t in tests]
        links = []
        for key, indices in functions.items():
            file, sep, name = key.rpartition("#")
            if not sep or not file or not name or not isinstance(indices, list):
                raise ValueError("fn 必须使用 文件#函数 → 测试索引数组")
            if any(type(i) is not int or not 0 <= i < len(tests) for i in indices):
                raise ValueError("函数覆盖含越界或无效测试索引")
            identity = "coverage:function:" + key
            nodes.append({"id": identity, "label": key, "source_file": file, "decl_kind": "function"})
            links.extend({"source": "coverage:test:" + tests[i], "target": identity,
                          "relation": "test_executed_function", "confidence": "历史执行覆盖", "observation": provenance(tests[i])}
                         for i in sorted(set(indices)))
        commit = record.get("built_at")
        comparison = "未知" if not commit or not static_commit else "相同" if commit == static_commit else "不同（旧版本或另一快照）"
        return {**result, "state": "available", "nodes": nodes, "links": links,
                "createdAt": record.get("created_at"), "builtAtCommit": commit, "tree": record.get("tree"),
                "comparison": comparison, "version": record["v"], "assembledAt": record.get("assembled_at"),
                "message": ("增量混合覆盖：每条测试保留自己的采集时间和版本" if observations is not None else "历史覆盖证据") if links else "记录内无覆盖关系；不能推出函数未执行。"}
    except FileNotFoundError:
        return {**result, "message": "未找到覆盖记录；尚无可用采集证据，不代表没有执行。"}
    except (ValueError, OSError) as exc:
        return {**result, "state": "invalid", "message": "覆盖证据不可用：" + str(exc)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--project", type=Path, default=None)
    source.add_argument("--snapshot", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--focus", default="")
    parser.add_argument("--no-sync", action="store_true")
    parser.add_argument("--runtime-map", type=Path, help="explicit historical test coverage snapshot")
    args = parser.parse_args()
    checked = None
    project = (args.project or Path.cwd()).resolve()
    if args.snapshot:
        graph_path = args.snapshot.resolve()
        freshness = "snapshot"
    else:
        checked = status(project)
        if checked.get("state") in ("stale", "absent") and not args.no_sync:
            result = subprocess.run(["ralph-lisa", "graph", "sync"], cwd=project,
                                    capture_output=True, text=True, timeout=600)
            if result.returncode:
                raise ValueError("graph sync failed; no new page generated: " +
                                 (result.stderr + result.stdout)[-1800:])
            checked = status(project)
        if checked.get("state") != "fresh":
            raise ValueError("graph is " + str(checked.get("state")) + ": " +
                             str(checked.get("reason", "run ralph-lisa graph status")) +
                             "; use --snapshot explicitly to view an unverified snapshot")
        graph_path = Path(checked["graphDir"]) / "graph.json"
        freshness = "fresh-at-render"
    graph_path = graph_path.resolve()
    # Bound input memory too; visible-node limits alone do not bound JSON parsing.
    if graph_path.stat().st_size > 128 * 1024 * 1024:
        raise ValueError("graph exceeds the 128 MiB input limit; select a smaller graph snapshot")
    graph_bytes = graph_path.read_bytes()
    graph = json.loads(graph_bytes)
    if not isinstance(graph, dict) or not isinstance(graph.get("nodes"), list):
        raise ValueError("graph must contain a nodes array")
    edges = graph.get("links", graph.get("edges"))
    if not isinstance(edges, list):
        raise ValueError("graph must contain a links or edges array")
    seen = set()
    nodes = []
    for n in graph["nodes"]:
        if not isinstance(n, dict) or not isinstance(n.get("id"), (str, int)):
            raise ValueError("each node must have a string or integer id")
        key = str(n["id"])
        if key in seen:
            raise ValueError("duplicate node id: " + key)
        seen.add(key)
        nodes.append({k: n[k] for k in ("id", "label", "source_file", "source_location",
                                      "file_type", "decl_kind", "role") if k in n})
    links = []
    for e in edges:
        if not isinstance(e, dict) or not all(isinstance(e.get(k), (str, int)) for k in ("source", "target")):
            raise ValueError("each edge must have string or integer source and target")
        links.append({k: e[k] for k in ("source", "target", "relation", "type", "confidence",
                                      "source_file", "source_location") if k in e})
    if checked:
        after = status(project)
        if after.get("state") != "fresh" or after.get("builtAtCommit") != checked.get("builtAtCommit"):
            raise ValueError("graph/worktree changed during rendering; retry after sync")
        if graph_path.read_bytes() != graph_bytes:
            raise ValueError("graph changed while being read; retry")
    meta = {"freshness": freshness, "builtAtCommit": graph.get("built_at_commit"),
            "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "source": str(graph_path), "focus": args.focus,
            "project": project.name if checked else graph_path.parent.name}
    runtime_path = args.runtime_map.resolve() if args.runtime_map else (project / ".dual-agent/impact/runtime-map.json" if checked else None)
    runtime = runtime_evidence(runtime_path, meta["builtAtCommit"])
    payload = json.dumps({"nodes": nodes, "links": links, "meta": meta, "runtime": runtime}, ensure_ascii=False,
                         separators=(",", ":")).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    here = Path(__file__).resolve().parent
    template = (here / "viewer.html").read_text(encoding="utf-8")
    html = template.replace("/* VIEWER_CSS */", (here / "viewer.css").read_text(encoding="utf-8"))
    html = html.replace("/* VIEWER_JS */", (here / "viewer.js").read_text(encoding="utf-8"))
    html = html.replace("/* GRAPH_DATA */", payload)
    output = (args.output or graph_path.parent / "CODE_GRAPH.html").resolve()
    if output == graph_path or output == runtime_path:
        raise ValueError("output must not overwrite graph or coverage input")
    if output.suffix.lower() != ".html":
        raise ValueError("output must have .html extension")
    output.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent,
                                         prefix=".code-graph-", delete=False) as f:
            temp = f.name
            f.write(html)
        os.replace(temp, output)
    finally:
        if temp and os.path.exists(temp):
            os.unlink(temp)
    print(json.dumps({"output": str(output), "nodes": len(nodes), "edges": len(links),
                      **meta}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        print("code-graph-view: " + str(exc), file=sys.stderr)
        sys.exit(1)
