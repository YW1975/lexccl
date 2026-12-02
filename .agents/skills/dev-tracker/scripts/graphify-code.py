#!/usr/bin/env python3
"""Isolated native margay-graph adapter; no custom change detector or task engine."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tracker import ROOT, now

# Pins the fork branch carrying the agent-instruction extractor. The previous
# pin predates it, so provisioning from that commit installed a graphify that
# cannot see skills/presets/personas at all — the capability the skill promises
# would have been silently absent on every fresh install.
# margay-graph is that fork (YW1975/margay-graph, formerly YW1975/graphify). The CLI's
# templates/margay-graph.json is the source of these values; a test holds them equal.
PIN='9cf36d734fc1190db6b17c5163da1eb9c6cad10c'
SOURCE='https://github.com/YW1975/margay-graph'
# The venv moved with the rename; a project provisioned before it keeps its old one.
VENVS=['.dual-agent/tools/margay-graph-venv','.dual-agent/tools/graphify-venv']

# What this adapter understands beyond the original contract; the CLI reads this line.
# venv-env: RLL_GRAPH_VENV names the venv to run (the CLI's resolution: this checkout's own,
# or the main checkout's when this is a linked git worktree), so both name one install.
# writer-lock: RLL_GRAPH_WRITER_LOCK names a lock file; index/update hold flock on it for as long
# as graphify runs — graphify inherits the descriptor, so a sync whose CLI or adapter died still
# holds it until graphify itself exits, and no second writer starts on the same graph meanwhile.
# Every change to the graph directory happens inside that lock: with RLL_GRAPH_REBUILD=1 (the CLI
# found the extractor changed) the AST cache is discarded and graph.json set aside only after the
# lock is taken, and restored or dropped before it is released; a busy exit changes nothing.
# Without fcntl (Windows) the rebuild, its no-graph check and its restore run the same, unlocked.
ADAPTER_FEATURES=['venv-env','writer-lock']

BUSY=75  # another writer holds the graph (RLL_GRAPH_LOCK_WAIT_MS elapsed)

def take_writer_lock():
    """An open, flock-held descriptor on RLL_GRAPH_WRITER_LOCK; None when not asked (or no fcntl: Windows); BUSY when held elsewhere."""
    path=os.environ.get('RLL_GRAPH_WRITER_LOCK')
    if not path:return None
    try:import fcntl,time
    except ImportError:return None
    fd=os.open(path,os.O_RDWR|os.O_CREAT,0o600)
    try:wait=max(0.0,float(os.environ.get('RLL_GRAPH_LOCK_WAIT_MS','0'))/1000)
    except ValueError:wait=0.0
    deadline=time.monotonic()+wait
    while True:
        try:
            fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB);return fd
        except OSError:
            if time.monotonic()>=deadline:
                os.close(fd);return BUSY
            time.sleep(0.2)

def venv(root):
    named=os.environ.get('RLL_GRAPH_VENV')
    if named:return Path(named)
    for rel in VENVS:
        if (root/rel/'bin/graphify').is_file():return root/rel
    return root/VENVS[0]
EXCLUDES=['node_modules/','.dual-agent/','.rll/','graphify-out/','.git/',
          # `plugin/skills/` is a byte-identical mirror of
          # `cli/templates/skills/`. Indexing both splits every skill into two
          # definition nodes (the pipeline namespaces a definition id by its
          # file), and the collision pass then kept the MIRROR and dropped the
          # original — so the graph showed 52 skills, none of them the shipped
          # source. A negative control editing the template could not turn red.
          # The mirror carries no information the original lacks, and their
          # byte-equality already has its own test.
          'plugin/skills/',
          '.dual-agent-backup*/','.dual-agent-pre-*/','rll-release-*/','rll-stack*/','rll-core/',
          'rll-team-platform/','TigerHill/','codex-global/','margay-studio-v*/','site/',
          '**/dist/','**/build/','**/__pycache__/','**/*.jsonl','**/*.log','**/*.txt',
          # `**/*.md` is NOT excluded: agent-instruction artifacts (SKILL.md,
          # roles/*.md, *-prompt.md) must reach the extractor. Any other .md
          # still classifies as DOCUMENT and --code-only skips it, so dropping
          # the blanket exclusion does not pull design docs into the graph.
          '**/*.pdf','**/*.png','**/*.jpg','**/*.svg','**/*.html','**/*.css']

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root',type=Path,default=ROOT)
    p.add_argument('--graph-dir',type=Path)
    p.add_argument('action',choices=['status','index','update','watch','scope'])
    args=p.parse_args()
    if args.root is None:
        print('No project root found above this script: pass --root <project> explicitly.',file=sys.stderr);return 2
    root=args.root.resolve()
    binary=venv(root)/'bin/graphify'
    if args.action=='scope':
        # "Which of these changed paths can alter the graph?" — answered by
        # graphify's own ignore predicate and classifier with THIS file's
        # EXCLUDES, so freshness and extraction share one scope. --code-only
        # keeps only CODE-classified files; a deleted path keeps its
        # extension-based class, and an unclassifiable one is counted (safe).
        py=venv(root)/'bin/python'
        if not py.is_file():
            print('margay-graph unavailable: cannot decide scope',file=sys.stderr);return 2
        snippet=('import json,sys\n'
                 'from pathlib import Path\n'
                 'from graphify.detect import ignored_predicate, classify_file, FileType\n'
                 'root=Path(sys.argv[1]); pred=ignored_predicate(root, extra_excludes=json.loads(sys.argv[2]))\n'
                 'out=[]\n'
                 'for rel in json.load(sys.stdin):\n'
                 '    p=root/rel\n'
                 '    if pred(p): continue\n'
                 '    try: ft=classify_file(p)\n'
                 '    except Exception: ft=None if p.exists() else FileType.CODE\n'
                 '    if ft is None and not p.exists() and not p.suffix: ft=FileType.CODE\n'
                 '    if ft==FileType.CODE: out.append(rel)\n'
                 'print(json.dumps({"in_scope":out}))\n')
        child=subprocess.run([str(py),'-c',snippet,str(root),json.dumps(EXCLUDES)],
                             input=sys.stdin.read(),text=True,capture_output=True)
        if child.returncode!=0:
            print(child.stderr,file=sys.stderr);return 2
        sys.stdout.write(child.stdout);return 0
    graph=args.graph_dir.resolve() if args.graph_dir else root/'.dual-agent/graphify-code'
    state=graph/'rll-command.json'
    if args.action=='status':
        report={'installed':binary.is_file(),'pin':PIN,'source':SOURCE,
                'graph_exists':(graph/'graph.json').is_file(),'graph_dir':str(graph),
                'freshness':'not inferred from process exit or commit alone'}
        if state.is_file():report['last_command']=json.loads(state.read_text())
        print(json.dumps(report,ensure_ascii=False,indent=2));return 0
    if not binary.is_file():
        print(f'margay-graph unavailable: install the pinned fork in {VENVS[0]} (ralph-lisa graph provision)',file=sys.stderr);return 2
    graph.mkdir(parents=True,exist_ok=True)
    env=os.environ.copy();env['GRAPHIFY_OUT']=str(graph)
    if args.action in ('index','update'):
        # One argv builder for both, because the scope cannot be expressed twice
        # and stay equal. `update` takes neither --code-only nor --exclude (it
        # inherits scope from .graphify_build.json written by the last extract),
        # so running it after an extract that stopped excluding .md ran the
        # document pass and pulled 4,002 design-document nodes into a graph the
        # extract had deliberately kept them out of. `extract` is itself
        # incremental — it merges with the existing graph and re-extracts only
        # changed files — so using it for both actions makes the scopes identical
        # by construction rather than by two lists agreeing.
        # --directed: an undirected graph keeps one edge per node pair, so mutual calls
        # collapse and a reverse walk loses a caller (symbol-level impact design §3.1).
        argv=[str(binary),'extract',str(root),'--code-only','--directed']
        for pattern in EXCLUDES:argv+=['--exclude',pattern]
    else:
        if not (graph/'graph.json').is_file():
            print('Run index before update/watch; no graph exists.',file=sys.stderr);return 2
        argv=[str(binary),args.action,str(root)]
    writer=take_writer_lock() if args.action in ('index','update') else None
    if writer==BUSY:
        print('another graph writer still runs on this graph (an earlier sync\'s graphify has not exited)',file=sys.stderr);return BUSY
    started=now();report={'action':args.action,'state':'running','started':started,'pin':PIN,'pid':os.getpid()}
    def save():
        temp=state.with_suffix('.tmp');temp.write_text(json.dumps(report,ensure_ascii=False,indent=2));temp.replace(state)
    save()
    # A rebuild for a changed extractor must not inherit what the old one produced: `extract`
    # merges with an existing graph.json even when forced, and the AST cache is keyed by package
    # version, which two fork commits share. Done here, under the writer lock, not by the caller.
    # Whether to rebuild is the caller's (extractor drift), never whether a lock could be taken:
    # without fcntl (Windows) there is no writer lock, and the rebuild and its checks still run.
    rebuild=os.environ.get('RLL_GRAPH_REBUILD')=='1'
    graph_file=graph/'graph.json';aside=graph/'graph.json.previous-extractor'
    if rebuild:
        shutil.rmtree(graph/'cache'/'ast',ignore_errors=True)
        if graph_file.is_file():graph_file.replace(aside)
    try:
        child=subprocess.Popen(argv,env=env,pass_fds=(writer,) if writer is not None else ())
        try:code=child.wait()
        except KeyboardInterrupt:
            child.terminate()
            try:code=child.wait(timeout=5)
            except subprocess.TimeoutExpired:child.kill();code=child.wait()
            report['interrupted']=True
    except OSError:
        code=2
    if rebuild:
        if code==0 and not graph_file.is_file():
            print('the rebuild produced no graph.json',file=sys.stderr);code=1
        if aside.exists():
            if code==0 and graph_file.is_file():aside.unlink()
            else:aside.replace(graph_file)
    report.update({'state':'exited' if code==0 else 'failed','exit_code':code,'ended':now(),
                   'meaning':'command outcome only; graph completeness is separately verified'})
    save()
    if writer is not None:os.close(writer)  # last: everything above is written under the lock
    return code if code>=0 else 1
if __name__=='__main__':sys.exit(main())
