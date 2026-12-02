#!/usr/bin/env python3
"""Local, observational development ledger. No task control or model calls.

Read contract: rounds come from .dual-agent/history.md (and its history-archive/*.md
copies), work.md, review.md; notes are explicit CLI inputs. The timeline additionally
reads, by fixed path and never by walking directories, the records the RLL CLI already
appends: rounds/index.jsonl (full text of compacted rounds only), test-execution-log.jsonl,
gate-runs/runs/*.json, harness-results/cascade-*.json + post-consensus-*.status,
consensus-events.jsonl, the liveness *.protected.jsonl files, docs-publish/events.jsonl
(publish runs and authorizations), .rll/conclusions.jsonl, `git log` of the project,
and ONE machine-level file: the signal audit (RL_SIGNAL_AUDIT_FILE, else
~/.rll/logs/signal-audit.jsonl). Only its lines that name this project by path (sender
cwd under the root, or a sender/target command line containing the root) are stored; a
kill that crosses projects shows up in both. Store immutable observations in SQLite,
not inferred task states.
Browser contract: loopback GET only, registered artifacts with positive allowlist.
"""
from __future__ import annotations
import argparse
import bisect
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs, quote, unquote

HERE = Path(__file__).resolve().parent
PROJECT_MARKERS = ('.dual-agent', '.rll', '.git')

def _walk_boundaries() -> set:
    """Directories the upward search stops at without adopting them.

    These are never a project root, and — more importantly — nothing above them
    is either. Skipping them individually is not enough: a stray marker in ANY
    shared ancestor would still capture the walk. Observed concretely while
    testing this function, a wrong fixed-depth root created
    `.dual-agent/dev-tracker/ledger.sqlite3` in the OS temp root's parent, which
    a later run would then have happily adopted as "the project".
    """
    out = set()
    for probe in (lambda: Path('/'), Path.home, lambda: Path(tempfile.gettempdir())):
        try: out.add(probe().resolve())
        except Exception: pass
    return out

def find_project_root(start: Path):
    """Nearest ancestor carrying a project marker, or None.

    This file is published into seats of differing depth: `.claude/skills` and
    `.agents/skills` put it 4 levels below the project, while the CCL seat
    `.ccl/plugins/ralph-lisa-loop/skills` puts it 6. A fixed number of parent
    hops is therefore wrong for at least one seat. Returning None instead of
    guessing matters because Store() creates its directory tree: a wrong root
    would silently build an empty ledger under the seat rather than fail.
    """
    boundaries = _walk_boundaries()
    current = start.resolve()
    while True:
        if current in boundaries:
            return None
        if any((current / marker).exists() for marker in PROJECT_MARKERS):
            return current
        parent = current.parent
        if parent == current:
            return None
        current = parent

ROOT = find_project_root(HERE)
ALLOWED_ROOTS = ('docs/design', '.rll/records', '.dual-agent/longrun-method-in-use')
ALLOWED_SUFFIXES = {'.md', '.txt', '.json', '.png', '.jpg', '.html'}
LIMIT = 12 * 1024 * 1024
# Per-step deliverables (plan item D): a deliverable is a CLAIM that a step produced
# something, so it is recorded even when the path is missing and checked every time it
# is read. Refusing a missing path at registration (as `artifacts` does) is right for
# a fixed-content attachment but wrong for a claim: a file deleted after the step
# would otherwise vanish from the list instead of showing up as missing.
DELIVERABLE_KINDS = ('commit', 'record', 'test-report', 'graph-findings', 'file', 'doc', 'evaluation', 'decision')
# What a document / evaluation / decision is, is declared by whoever registers it — never guessed from
# a file name or its text. Documents a round names are found by the CLI (rounds/index.jsonl data.docs).
DOC_KINDS = ('doc', 'evaluation', 'decision')
OPEN_ROOTS = ALLOWED_ROOTS + ('.dual-agent/test-reports', '.dual-agent/rounds', 'docs')
OPEN_FILES = ('.dual-agent/graph-findings.md', '.dual-agent/graph-findings.json')
SHA_RE = re.compile(r'[0-9a-f]{7,40}')
TEXT_SUFFIXES = {'.md', '.txt', '.json'}
HTML_SUFFIXES = {'.html', '.htm'}
# A report opened here is shown, never run: no scripts, an opaque origin, nothing fetched but its own images.
HTML_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:"

# Which documents a round names — the same rule as cli/src/doc-visibility.ts referencedDocs (a test runs
# both on one text), after dropping the two `**Context**` lines cli/src/context-notes.ts writes: what
# standing context names is not the round's.
CONTEXT_LINE_RE = re.compile(r'^\*\*Context(?: not shown)?\*\*: ')
DOC_TOKEN_RE = re.compile(r"[^\s`'\"()<>\[\]（）【】，,；;：:、。]*docs/[^\s`'\"()<>\[\]（）【】，,；;：:、。]*?\.md(?![A-Za-z0-9_])")
def file_href(ref):
    """Where the page opens a file: an HTML report by path (its relative links then resolve), the rest by query."""
    return '/file/' + quote(ref) if PurePosixPath(ref).suffix.lower() in HTML_SUFFIXES else '/api/file?path=' + ref
def without_context_lines(text):
    return '\n'.join(l for l in text.split('\n') if not CONTEXT_LINE_RE.match(l))
def referenced_docs(root, text):
    base = os.path.normpath(str(root)); out = set()
    for m in DOC_TOKEN_RE.finditer(text):
        tok = m.group(0)
        if tok.startswith('./'): tok = tok[2:]
        rel = os.path.relpath(os.path.normpath(os.path.join(base, tok)), base).replace(os.sep, '/')
        if rel.startswith('docs/') and '..' not in rel.split('/'): out.add(rel)
    return sorted(out)

# Document visibility — the same rule as cli/src/doc-visibility.ts (a test runs both on one fixture set):
# the tag in the first level-1 `# ` title outside fenced code; the strictest when several; untagged is
# local-only. Only documents under the project root's docs/ have a default level.
VISIBILITY_TAGS = {'公开': 'public', '仓内私有': 'repo-private', '仅本地': 'local-only'}
VISIBILITY_LABEL = {'public': '公开', 'repo-private': '仓内私有', 'local-only': '仅本地'}
STRICTNESS = ('local-only', 'repo-private', 'public')

def doc_title(text):
    fence = None
    for line in text.split('\n'):
        line = line.rstrip('\r')
        m = re.match(r'^\s*(```|~~~)', line)
        if m:
            fence = m[1] if fence is None else (None if fence == m[1] else fence); continue
        if fence is None and re.match(r'^# \S', line): return line[2:].strip()
    return None

def doc_visibility(text):
    """{'visibility', 'tagged', 'title'} of a document's text."""
    title = doc_title(text)
    found = {VISIBILITY_TAGS[m] for m in re.findall(r'【(公开|仓内私有|仅本地)】', title or '')}
    level = next((v for v in STRICTNESS if v in found), None)
    return {'visibility': level or 'local-only', 'tagged': level is not None, 'title': title}

def now(): return datetime.now(timezone.utc).isoformat()
def digest(data): return hashlib.sha256(data.encode() if isinstance(data, str) else data).hexdigest()
def encoded(obj): return json.dumps(obj, ensure_ascii=False, sort_keys=True)

def safe_file(root: Path, name: str, allowed=ALLOWED_ROOTS) -> Path:
    """Validate a relative canonical path without reading unauthorized content."""
    if not isinstance(name, str) or '\\' in name or '\x00' in name:
        raise ValueError('artifact unavailable')
    parts = PurePosixPath(name).parts
    if not parts or name.startswith('/') or any(p in ('..', '.') for p in parts) or '/'.join(parts) != name:
        raise ValueError('artifact unavailable')
    if not any(name.startswith(prefix + '/') for prefix in allowed) or Path(name).suffix.lower() not in ALLOWED_SUFFIXES:
        raise ValueError('artifact unavailable')
    root = root.resolve(); candidate = root
    for part in parts:
        candidate = candidate / part
        if candidate.is_symlink(): raise ValueError('artifact unavailable')
    resolved = candidate.resolve(strict=True)
    if not resolved.is_relative_to(root) or not resolved.is_file() or resolved.stat().st_size > LIMIT:
        raise ValueError('artifact unavailable')
    return resolved

def canonical_ref(name) -> str:
    """A repo-relative canonical path, or ValueError. Existence is NOT required."""
    if not isinstance(name, str) or not name or '\\' in name or '\x00' in name or name.startswith('/'):
        raise ValueError('deliverable path must be repo-relative')
    parts = PurePosixPath(name).parts
    if any(p in ('..', '.') for p in parts) or '/'.join(parts) != name:
        raise ValueError('deliverable path must be canonical and stay inside the project')
    return name

def open_target(root: Path, name: str) -> Path:
    """The file to serve for a deliverable path, under the read allowlist, or ValueError."""
    if name in OPEN_FILES:
        return safe_file(root, name, ('.dual-agent',))
    return safe_file(root, name, OPEN_ROOTS)

def parse_deliverable(item) -> dict:
    """`kind:ref` or {"kind","ref"} → {"kind","ref"}; a bare path is kind `file`."""
    if isinstance(item, dict):
        kind, ref = item.get('kind'), item.get('ref')
    elif isinstance(item, str) and ':' in item and item.split(':', 1)[0] in DELIVERABLE_KINDS:
        kind, ref = item.split(':', 1)
    else:
        kind, ref = 'file', item
    if kind not in DELIVERABLE_KINDS:
        raise ValueError(f'unknown deliverable kind {kind!r}; use one of {", ".join(DELIVERABLE_KINDS)}')
    if kind == 'commit':
        if not isinstance(ref, str) or not SHA_RE.fullmatch(ref):
            raise ValueError('commit deliverable needs a hex sha (7-40 chars)')
    else:
        ref = canonical_ref(ref)
    return {'kind': kind, 'ref': ref}

def git_commit(root: Path, sha: str):
    """(full sha, subject) when the commit exists in this repo, None when it does not.

    Raises OSError when git itself cannot answer, so "unknown" is never shown as "missing".
    """
    try:
        r = subprocess.run(['git', '-C', str(root), 'log', '-1', '--format=%H%x00%s', f'{sha}^{{commit}}', '--'],
                           capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise OSError(f'git unavailable: {e}')
    if r.returncode != 0:
        if 'not a git repository' in r.stderr: raise OSError('not a git repository')
        return None
    full, _, subject = r.stdout.strip().partition('\x00')
    return full, subject

class Store:
    def __init__(self, root: Path):
        self.given_root = Path(os.path.abspath(root)); self.root = root.resolve()
        directory = self.root / '.dual-agent' / 'dev-tracker'
        directory.mkdir(parents=True, exist_ok=True)
        self.db = directory / 'ledger.sqlite3'
        self.lock = threading.RLock(); self.last_timeline_new = 0
        with self.connect() as con:
            con.executescript('''
              CREATE TABLE IF NOT EXISTS observations (
                id TEXT PRIMARY KEY, logical_id TEXT NOT NULL, observed_at TEXT NOT NULL,
                source TEXT NOT NULL, data TEXT NOT NULL);
              CREATE INDEX IF NOT EXISTS observations_logical ON observations(logical_id);
              CREATE TABLE IF NOT EXISTS artifacts (
                id TEXT PRIMARY KEY, path TEXT NOT NULL, sha256 TEXT NOT NULL,
                registered_at TEXT NOT NULL);
            ''' + TIMELINE_SCHEMA)
        os.chmod(self.db, 0o600)
    @contextmanager
    def connect(self):
        con = sqlite3.connect(self.db, timeout=10)
        con.execute('PRAGMA journal_mode=WAL')
        con.execute('PRAGMA busy_timeout=10000')
        try:
            with con: yield con
        finally: con.close()
    def record(self, logical, source, data):
        body = encoded(data); oid = digest(logical + '\n' + source + '\n' + body)
        with self.lock, self.connect() as con:
            cur = con.execute('INSERT OR IGNORE INTO observations VALUES (?,?,?,?,?)', (oid, logical, now(), source, body))
            return oid, cur.rowcount == 1
    def register(self, path):
        target = safe_file(self.root, path)
        sha = digest(target.read_bytes()); aid = digest(path + '\n' + sha)
        with self.lock, self.connect() as con:
            con.execute('INSERT OR IGNORE INTO artifacts VALUES (?,?,?,?)', (aid, path, sha, now()))
        return {'id': aid, 'path': path, 'sha256': sha}
    def artifact(self, aid):
        with self.connect() as con:
            row = con.execute('SELECT path,sha256 FROM artifacts WHERE id=?', (aid,)).fetchone()
        if not row: raise ValueError('artifact unavailable')
        target = safe_file(self.root, row[0])
        # Reject replacements after registration, including parent symlink swaps.
        fd = os.open(target, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0))
        try:
            # Revalidate while holding the file; catches changed parent symlinks.
            current = safe_file(self.root, row[0])
            stat = os.fstat(fd)
            if (stat.st_dev, stat.st_ino) != (current.stat().st_dev, current.stat().st_ino):
                raise ValueError('artifact unavailable')
            with os.fdopen(fd, 'rb', closefd=False) as f: content = f.read(LIMIT + 1)
        finally: os.close(fd)
        if len(content) > LIMIT or digest(content) != row[1]: raise ValueError('artifact version changed; register new version')
        return target.name, content
    def deliverable_state(self, d, registered_sha=None):
        """Check one deliverable NOW. Every outcome is listed; none is dropped."""
        out = dict(d)
        if d['kind'] == 'commit':
            try:
                found = git_commit(self.root, d['ref'])
            except OSError as e:
                out.update(state='unknown', exists=None, why=f'cannot check: {e}'); return out
            if not found:
                out.update(state='missing', exists=False, why='commit not found in this repository')
            else:
                out.update(state='exists', exists=True, sha=found[0], subject=found[1],
                           href='/api/commit?sha=' + found[0])
            return out
        target = self.root / d['ref']
        if target.is_symlink() or not target.exists():
            out.update(state='missing', exists=False, why='path does not exist'); return out
        if not target.is_file():
            out.update(state='exists', exists=True, why='a directory, not a file; nothing to open'); return out
        try:
            open_target(self.root, d['ref'])
        except (ValueError, OSError):
            out.update(state='exists', exists=True, why='exists but is outside the app read allowlist; not served')
            return out
        out.update(state='exists', exists=True, href=file_href(d['ref']))
        if registered_sha:
            st = target.stat(); key = (d['ref'], st.st_mtime_ns, st.st_size)
            cache = self.__dict__.setdefault('_hash_cache', {})
            if key not in cache: cache[key] = digest(target.read_bytes())
            if cache[key] != registered_sha:
                out.update(state='changed', why='content changed since it was registered; '
                           'the link opens the CURRENT file, the registered version is not retrievable')
        return out
    def deliver(self, task, items, time_=None):
        if not isinstance(task, str) or not task.strip():
            raise ValueError('deliver requires a task')
        refs = [parse_deliverable(i) for i in items]
        if not refs: raise ValueError('deliver requires at least one deliverable')
        item = {'kind': 'deliverables', 'task': task, 'deliverables': refs, 'time': time_ or now(),
                'action': f'登记 {len(refs)} 项交付物', 'result': '交付物路径已登记；存在与否在每次读取时检查',
                'validation': '登记不代表存在：缺失项在 App 中标为缺失', 'next': '由原任务流程决定',
                'actor': 'Ralph', 'status': 'recorded', 'artifacts': [], 'body_available': True}
        oid = self.record('deliver:' + task + ':' + digest(encoded(refs)), 'deliver CLI', item)[0]
        return oid, [self.deliverable_state(r) for r in refs]
    def _rows(self):
        with self.connect() as con:
            return con.execute('SELECT observed_at,data FROM observations ORDER BY observed_at,id').fetchall()
    def step_deliverables(self, task):
        """Everything registered for one step, each checked now, missing ones included."""
        merged = {}
        for ts, raw in self._rows():
            item = json.loads(raw)
            if item.get('task') != task: continue
            for a in item.get('artifacts') or []:
                merged[('record', a['path'])] = ({'kind': 'record', 'ref': a['path'], 'source': 'note artifacts',
                                                  'registered_at': ts}, a.get('sha256'))
            for d in item.get('deliverables') or []:
                merged[(d['kind'], d['ref'])] = ({**d, 'source': 'registered deliverable', 'registered_at': ts}, None)
        reports = self.root / '.dual-agent' / 'test-reports' / task
        if not task.startswith('.') and '/' not in task and reports.is_dir() and not reports.is_symlink():
            for f in sorted(reports.glob('run-*.html')):
                ref = f'.dual-agent/test-reports/{task}/{f.name}'
                merged.setdefault(('test-report', ref), ({'kind': 'test-report', 'ref': ref,
                                  'source': 'evidence-index slice directory'}, None))
        out = [self.deliverable_state(d, sha) for d, sha in merged.values()]
        docs, docs_note = self.step_docs_noted(task)
        order = {'missing': 0, 'unknown': 1, 'changed': 2, 'exists': 3}
        out.sort(key=lambda d: (order.get(d['state'], 9), d['kind'], d['ref']))
        return {'task': task, 'meta': self.step_meta(task), 'deliverables': out, 'docs': docs, 'docs_note': docs_note,
                'missing': sum(1 for d in out if d['state'] == 'missing'),
                'changed': sum(1 for d in out if d['state'] == 'changed'),
                'unknown': sum(1 for d in out if d['state'] == 'unknown')}
    def step_named_docs(self, task):
        """The documents this step's round archives name, Context lines left out; None when the step has
        no readable archive (then the recorded list cannot be told apart and is shown as recorded)."""
        with self.connect() as con:
            arch = con.execute('SELECT path,sha256 FROM round_archives WHERE step=?', (task,)).fetchall()
        cache = self.__dict__.setdefault('_named_cache', {})
        names, seen = set(), False
        for p, sha in arch:
            key = (p, sha)
            if key not in cache:
                f = self.root / p
                if f.is_symlink() or not f.is_file(): continue
                cache[key] = referenced_docs(self.root, without_context_lines(f.read_text(encoding='utf-8', errors='replace')))
            seen = True; names.update(cache[key])
        return names if seen else None
    def step_meta(self, task):
        """F4: what a person reads first — the step's title (the first line of its first Ralph round, the
        tag dropped; else the step id) and one status line (the last round, or the closeout result when
        the closeout is the latest thing that happened). Read from the archives and closeout files."""
        with self.connect() as con:
            arch = con.execute('SELECT path,round,seat,tag FROM round_archives WHERE step=? ORDER BY ts,path', (task,)).fetchall()
        cache = self.__dict__.setdefault('_title_cache', {})
        title = None
        for p, _rnd, seat, _tag in arch:
            if seat != 'ralph': continue
            if p not in cache:
                f = self.root / p
                first = ''
                if not f.is_symlink() and f.is_file():
                    first = next((l.strip() for l in f.read_text(encoding='utf-8', errors='replace').splitlines() if l.strip()), '')
                cache[p] = re.sub(r'^\[[A-Z_]+\]\s*', '', first)
            if cache[p]:
                title = cache[p] if len(cache[p]) <= 80 else cache[p][:80] + '…'
                break
        last = max((r or 0 for _, r, _, _ in arch), default=0)
        status = None
        if arch:
            _, rnd, seat, tag = arch[-1]
            status = f"最后一轮 R{rnd} · {'Ralph' if seat == 'ralph' else 'Lisa'} [{tag}]"
        hr = self.root / '.dual-agent' / 'harness-results'
        prefix = f'post-consensus-{task}-'
        closeouts = []
        if '/' not in task and hr.is_dir() and not hr.is_symlink():
            for name in os.listdir(hr):
                m = re.fullmatch(re.escape(prefix) + r'(\d+)\.status', name)
                if m:
                    try: closeouts.append((int(m[1]), (hr / name).read_text(encoding='utf-8').strip()))
                    except OSError: pass
        if closeouts:
            n, st = max(closeouts)
            if n >= last:
                status = {'passed': f'已收口通过（R{n}）', 'failed': f'收口失败（R{n}）'}.get(st, f'收口 R{n}：{st}')
        return {'title': title or task, 'title_from': 'round' if title else 'step-id', 'status': status or '没有轮次记录'}
    def step_docs(self, task):
        return self.step_docs_noted(task)[0]
    def step_docs_noted(self, task):
        """C3: one step's documents — the ones its rounds named (versions recorded by the CLI at each
        submission) and the ones declared as doc / evaluation / decision — one row per path, the
        current file checked now. "changed-after-review": the file differs from the version recorded
        with the latest Lisa PASS / CONSENSUS round that named it."""
        with self.connect() as con:
            rows = con.execute('SELECT d.doc_path,d.round,d.seat,d.tag,d.ts,d.sha256,d.missing,b.basis FROM round_docs d '
                               'LEFT JOIN round_docs_basis b ON b.archive_path=d.archive_path WHERE d.step=? '
                               'ORDER BY d.ts', (task,)).fetchall()
        declared = {}
        for _, raw in self._rows():
            item = json.loads(raw)
            if item.get('task') != task: continue
            for d in item.get('deliverables') or []:
                if d.get('kind') in DOC_KINDS: declared.setdefault(d['ref'], set()).add(d['kind'])
        # A round recorded before docs_basis existed also counted every document its submission's Context
        # line named. For those rows: only what the step's own archives name is shown; the rest is
        # counted, and the record itself is left as it is. Rows with a basis are shown as recorded.
        old = [r for r in rows if not r[7]]
        note = None
        if old:
            named = self.step_named_docs(task)
            if named is None:
                note = '这一步有早期轮次没有可读的存档：这些轮次的文档按当时的记录列出，分不出哪些只在提交附带的 Context 里出现'
            else:
                keep = named | {r[0] for r in rows if r[7]}
                dropped = {r[0] for r in old if r[0] not in keep} - set(declared)
                rows = [r for r in rows if r[7] or r[0] in named]
                if dropped: note = f'另有 {len(dropped)} 份只在提交附带的 Context 里出现，不是这一步提到的，已不计（记录里仍在）'
        rows = [r[:7] for r in rows]
        registry = self.doc_registry_state()
        out = []
        for p in sorted({r[0] for r in rows} | set(declared)):
            mine = [r for r in rows if r[0] == p]
            versions, reviewed = {}, None
            for _, rnd, seat, tag, ts, sha, _missing in mine:
                if sha and sha not in versions:
                    versions[sha] = {'sha256': sha, 'first_seen': ts, 'round': rnd, 'seat': seat,
                                     'href': '/api/doc-version?sha=' + sha}
                if seat == 'lisa' and tag in ('PASS', 'CONSENSUS') and sha and (reviewed is None or (ts or '') >= reviewed['ts']):
                    reviewed = {'round': rnd, 'tag': tag, 'ts': ts or '', 'sha256': sha, 'href': '/api/doc-version?sha=' + sha}
            target = self.root / p
            current = {'exists': False}
            if not target.is_symlink() and target.is_file():
                body = target.read_bytes()
                current = {'exists': True, 'sha256': digest(body), 'href': '/api/file?path=' + p,
                           **doc_visibility(body.decode('utf-8', 'replace'))}
            if not current['exists']:
                state, why = 'missing', '文件现在不存在'
            elif reviewed:
                same = reviewed['sha256'] == current['sha256']
                state = 'unchanged' if same else 'changed-after-review'
                why = '与评审版一致' if same else f"评审后已改（评审版 {reviewed['sha256'][:8]}，现在 {current['sha256'][:8]}）"
            elif mine:
                state, why = 'unreviewed', '轮次记下了版本，但还没有 Lisa PASS / CONSENSUS 那一轮'
            else:
                state, why = 'review-version-unrecorded', '只是登记过；没有轮次记下它的版本，评审时是什么内容不知道'
            entry = registry.get(p)
            out.append({'path': p, 'declared': sorted(declared.get(p, ())), 'current': current,
                        'versions': list(versions.values()), 'reviewed': reviewed, 'state': state, 'why': why,
                        **({'registry': {'id': entry['id'], 'status': entry['status'], 'status_label': CONCLUSION_STATUS.get(entry['status']),
                                         'superseded_by': entry.get('superseded_by'), 'decided_by': entry.get('decided_by'),
                                         'landed': entry.get('landed', False)}} if entry else {})})
        return out, note
    def conclusions(self):
        """D: the record, folded, each source made openable when it is a file this app may serve."""
        f = self.root / '.rll' / 'conclusions.jsonl'
        records = []
        if f.is_file() and not f.is_symlink():
            for line in f.read_text(encoding='utf-8').splitlines():
                try:
                    r = json.loads(line)
                    if isinstance(r, dict): records.append(r)
                except ValueError: continue
        out = []
        for c in sorted(fold_conclusions(records).values(), key=lambda c: (list(CONCLUSION_TYPE).index(c['type']) if c['type'] in CONCLUSION_TYPE else 9, c['id'])):
            links = []
            for ref in ([c['doc']] if c.get('doc') else []) + [x for x in c['sources'] if x != c.get('doc')]:
                link = {'ref': ref}
                try:
                    canonical_ref(ref); open_target(self.root, ref); link['href'] = '/api/file?path=' + ref
                except (ValueError, OSError): link['why'] = 'not served by this app (outside docs/, .rll/records, the round archive …) or missing'
                links.append(link)
            out.append({**c, 'links': links, 'status_label': CONCLUSION_STATUS.get(c['status'], c['status']),
                        'type_label': CONCLUSION_TYPE.get(c['type'], c['type'])})
        return out
    def doc_registry_state(self):
        """doc path → its entry in the record (status, successor), for the docs view."""
        return {c['doc']: c for c in self.conclusions() if c.get('type') == 'doc' and c.get('doc')}
    def is_conclusion_source(self, ref):
        return any(ref == c.get('doc') or ref in c.get('sources', []) for c in self.conclusions())
    def is_round_doc(self, ref):
        with self.connect() as con:
            return con.execute('SELECT 1 FROM round_docs WHERE doc_path=?', (ref,)).fetchone() is not None
    def doc_version(self, sha):
        """A document version the CLI stored by hash, only when a round recorded that hash; re-hashed on read."""
        if not re.fullmatch('[0-9a-f]{64}', sha or ''): raise ValueError('bad sha')
        with self.connect() as con:
            if con.execute('SELECT 1 FROM round_docs WHERE sha256=?', (sha,)).fetchone() is None:
                raise ValueError('not a recorded version')
        f = self.root / '.dual-agent' / 'doc-versions' / f'{sha}.md'
        if f.is_symlink() or not f.is_file(): raise ValueError('version file missing')
        body = f.read_bytes()
        if digest(body) != sha: raise ValueError('version file does not match its hash')
        return body
    def steps(self):
        tasks = []
        for _, raw in self._rows():
            t = json.loads(raw).get('task')
            if isinstance(t, str) and t not in tasks: tasks.append(t)
        out = []
        for t in tasks:
            s = self.step_deliverables(t)
            out.append({'task': t, **s['meta'], 'deliverables': len(s['deliverables']), 'missing': s['missing'],
                        'changed': s['changed'], 'unknown': s['unknown']})
        return {'steps': out}
    def registered_ref(self, kind_set, ref):
        """Only a ref some step registered may be opened: the browser has no arbitrary path query."""
        for _, raw in self._rows():
            item = json.loads(raw)
            if 'record' in kind_set and any(a.get('path') == ref for a in item.get('artifacts') or []): return True
            if any(d.get('ref') == ref and d.get('kind') in kind_set for d in item.get('deliverables') or []): return True
        if 'test-report' in kind_set:
            m = re.fullmatch(r'\.dual-agent/test-reports/([^/]+)/run-[^/]+\.html', ref)
            if m and any(json.loads(raw).get('task') == m[1] for _, raw in self._rows()): return True
        return False
    def is_round_archive(self, ref):
        with self.connect() as con:
            return con.execute('SELECT 1 FROM round_archives WHERE path=?', (ref,)).fetchone() is not None
    def round_archives(self):
        """(step, round, seat) → [(path, tag, ts, sha256)], read once per snapshot."""
        out = {}
        with self.connect() as con:
            for path, step, rnd, seat, tag, ts, sha in con.execute('SELECT path,step,round,seat,tag,ts,sha256 FROM round_archives'):
                out.setdefault((step, rnd, seat), []).append((path, tag, ts, sha))
        return out
    def attach_round_archive(self, e, archives):
        """B4: the round's archived full text (rounds/index.jsonl), checked against the sha256 it was
        archived with. A history entry compacted to a summary gets that text instead of "summary only";
        an archive that changed since is named, never passed off as the original."""
        rows = list(archives.get((e.get('task'), e.get('round'), str(e.get('actor', '')).lower()), []))
        if not rows: return
        when = norm_ts(e.get('time')) or ''
        rows.sort(key=lambda r: (r[1] != e.get('tag'), abs(_ts_seconds(r[2]) - _ts_seconds(when)) if when else 0))
        path, _, _, sha = rows[0]
        target = self.root / path
        if target.is_symlink() or not target.is_file():
            e['archive'] = {'path': path, 'state': 'missing', 'why': '轮次存档文件不存在'}; return
        body = target.read_bytes()
        if digest(body) != sha:
            e['archive'] = {'path': path, 'state': 'changed', 'why': '存档内容与登记时的 sha256 不一致'}
            if not e.get('body_available'):
                e['missing'] = f'历史仅留摘要；轮次存档 {path} 在登记后被改过，未当作原文'
            return
        e['archive'] = {'path': path, 'state': 'exists', 'href': '/api/file?path=' + path}
        if not e.get('body_available'):
            e.update(body=body.decode('utf-8', 'replace'), body_available=True, missing='',
                     body_source=f'全文取自轮次存档 {path}（sha256 与登记一致）')
    def registered_commit(self, full_sha):
        for _, raw in self._rows():
            for d in json.loads(raw).get('deliverables') or []:
                if d.get('kind') == 'commit' and full_sha.startswith(d.get('ref', '-')): return True
        return False
    def snapshot(self):
        with self.connect() as con:
            rows = con.execute('SELECT id,logical_id,observed_at,source,data FROM observations ORDER BY observed_at,id').fetchall()
        groups = {}
        for oid, logical, ts, src, raw in rows:
            item = json.loads(raw)
            if item.get('kind') == 'fde': continue  # business metadata has its own access-filtered view
            event = groups.setdefault(logical, {'id': logical, 'revisions': [], 'observed_at': ts})
            event['revisions'].append({'id': oid, 'observed_at': ts, 'source': src, **item})
            # Preserve full bodies acquired earlier when a summary is re-observed.
            if not event.get('body_available') or item.get('body_available'):
                event.update(item)
            event['last_observed_at'] = ts
        events = list(groups.values())
        archives = self.round_archives()
        for e in events:
            # Same check as the per-step list: a registered artifact that is gone or
            # changed says so here too, instead of a link that 404s when clicked.
            e['artifacts'] = [{**a, **{k: v for k, v in self.deliverable_state(
                {'kind': 'record', 'ref': a['path']}, a.get('sha256')).items() if k in ('state', 'why')}}
                for a in e.get('artifacts') or []]
            if e.get('kind') == 'round': self.attach_round_archive(e, archives)
        events.sort(key=lambda e: (e.get('time') or e['observed_at'], e['id']), reverse=True)
        return {'schema_version': 1, 'project': self.root.name, 'events': events,
                'authority': 'observations only; review PASS is not business acceptance',
                'generated_at': now()}
    def note(self, data):
        for key in ('task', 'action', 'result', 'validation', 'next'):
            if not isinstance(data.get(key), str) or not data[key].strip():
                raise ValueError('note requires task, action, result, validation, next')
        if data.get('status', 'recorded') not in ('recorded', 'running', 'blocked', 'failed', 'verified'):
            raise ValueError('unknown observation status')
        refs = [self.register(p) for p in data.get('artifacts', [])]
        deliverables = [parse_deliverable(d) for d in data.get('deliverables', [])]
        item = {k: data[k] for k in ('task', 'action', 'result', 'validation', 'next')}
        if deliverables: item['deliverables'] = deliverables
        stamp = data.get('time')
        if not stamp and data.get('id'):
            with self.connect() as con:
                prior = con.execute('SELECT data FROM observations WHERE logical_id=? ORDER BY observed_at,id LIMIT 1',
                                    ('note:' + data['id'],)).fetchone()
            if prior: stamp = json.loads(prior[0])['time']
        item.update({'kind': 'checkpoint', 'status': data.get('status', 'recorded'), 'actor': data.get('actor', 'Ralph'),
                     'time': stamp or now(), 'artifacts': refs, 'body_available': True})
        # Explicit ID allows idempotent retries; altered notes become revisions.
        key = data.get('id') or digest(encoded(item))
        return self.record('note:' + key, 'checkpoint CLI', item)[0]

HEADER = re.compile(r'^## \[(?P<first>[^\]]+)\](?: \[(?P<tag>[^\]]*)\])? Round (?P<round>\d+) \| Step: (?P<task>[^\n]+)\n', re.M)

def parse_entries(text, source):
    matches = list(HEADER.finditer(text))
    for i, m in enumerate(matches):
        block = text[m.end():matches[i+1].start() if i+1<len(matches) else len(text)].strip()
        meta = re.search(r'^\*\*(?:Time|Updated)\*\*: (.+)$', block, re.M)
        summary = re.search(r'^\*\*Summary\*\*: (.*)$', block, re.M)
        first = m['first']; actor = first if m['tag'] is not None else ('Lisa' if source.endswith('review.md') else 'Ralph')
        tag = m['tag'] if m['tag'] is not None else first
        stamp = meta[1].strip() if meta else ''
        if not stamp: continue  # Do not import incomplete writes as fabricated rounds.
        full = '(Full content in ' not in block
        body = block.rstrip().removesuffix('---').rstrip()
        yield (f"round:{m['task']}:{m['round']}:{actor}:{stamp}", {
            'kind': 'round', 'task': m['task'].strip(), 'round': int(m['round']), 'actor': actor,
            'tag': tag, 'status': 'source:' + tag, 'time': stamp,
            'action': summary[1] if summary else f'{actor} {tag}',
            'result': '来源结论：' + (tag or '记录'), 'validation': '参见来源正文；不是自动验收判定',
            'next': '由原任务流程决定', 'body': body, 'body_available': full,
            'missing': '' if full else '历史仅留摘要；没有恢复原始全文', 'artifacts': [],
        })

def round_sources(root: Path):
    """history.md, its compaction copies (history-archive/*.md: the part compaction cut from
    history.md, so a fresh ledger still sees every round), work.md, review.md."""
    archive = root / '.dual-agent' / 'history-archive'
    copies = []
    if archive.is_dir() and not archive.is_symlink():
        copies = sorted(f'.dual-agent/history-archive/{f.name}' for f in archive.glob('history-*.md'))
    return copies + ['.dual-agent/history.md', '.dual-agent/work.md', '.dual-agent/review.md']

def sync(store):
    """Rounds into observations, then the timeline sources. Returns the new round observations."""
    count = 0
    for source in round_sources(store.root):
        path = store.root / source
        # These fixed sources are authorized; no recursive reading of .dual-agent.
        if path.is_symlink() or path.parent.is_symlink() or not path.is_file(): continue
        if path.stat().st_size > 32 * 1024 * 1024: raise ValueError('history source exceeds supported size')
        text = path.read_text(encoding='utf-8')
        for logical, entry in parse_entries(text, source):
            count += store.record(logical, source, entry)[1]
    store.last_timeline_new = sync_timeline(store)
    return count

# ---------------------------------------------------------------------------------------------
# Timeline (slice B): one chronological line per step, read from records the CLI already
# writes. Nothing here is written back anywhere but this ledger; nothing is a verdict.
#
# Cursors: an append-only jsonl is read from the byte offset where the last read stopped, and
# only up to its last complete line (a half-written line waits). A file that got smaller or was
# replaced (new inode) is read again from the start — event ids are content digests, so that
# never duplicates — and the source says so: "truncated" (smaller, nothing explains it),
# "replaced", or for the signal audit "rotated" (the rest of the old file read from `.1`) /
# "rotated-lost" (`.1` is not the file we were reading either: records in between may be gone).
# Files rewritten in place (gate runs, closeout) are re-read when (mtime, size) changes.
# ---------------------------------------------------------------------------------------------
TIMELINE_SCHEMA = '''
  CREATE TABLE IF NOT EXISTS cursors (
    source TEXT PRIMARY KEY, path TEXT, ident TEXT, offset INTEGER NOT NULL DEFAULT 0,
    line INTEGER NOT NULL DEFAULT 0, state TEXT, note TEXT, noted_at TEXT,
    records INTEGER NOT NULL DEFAULT 0, malformed INTEGER NOT NULL DEFAULT 0, checked_at TEXT);
  CREATE TABLE IF NOT EXISTS filestate (path TEXT PRIMARY KEY, mtime_ns INTEGER, size INTEGER);
  CREATE TABLE IF NOT EXISTS timeline (
    id TEXT PRIMARY KEY, ts TEXT NOT NULL, step TEXT, kind TEXT NOT NULL, title TEXT NOT NULL,
    status TEXT, source TEXT NOT NULL, ref TEXT, line INTEGER, data TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS timeline_ts ON timeline(ts);
  CREATE TABLE IF NOT EXISTS step_starts (step TEXT NOT NULL, started TEXT NOT NULL, source TEXT NOT NULL,
    PRIMARY KEY (step, started));
  CREATE TABLE IF NOT EXISTS round_archives (path TEXT PRIMARY KEY, step TEXT, round INTEGER, seat TEXT,
    tag TEXT, ts TEXT, sha256 TEXT);
  CREATE TABLE IF NOT EXISTS round_docs (archive_path TEXT NOT NULL, doc_path TEXT NOT NULL, step TEXT,
    round INTEGER, seat TEXT, tag TEXT, ts TEXT, sha256 TEXT, visibility TEXT, title TEXT, missing INTEGER,
    PRIMARY KEY (archive_path, doc_path));
  CREATE TABLE IF NOT EXISTS round_docs_basis (archive_path TEXT PRIMARY KEY, basis TEXT NOT NULL);
'''
TIMELINE_KINDS = ('step-start', 'round', 'subtask', 'test-run', 'gate', 'closeout', 'consensus',
                  'signal', 'tmux-kill', 'protected-gone', 'commit', 'doc-version', 'conclusion', 'docs-publish')
CONCLUSION_TYPE = {'goal': '目标', 'decision': '决定', 'conclusion': '结论', 'doc': '文档'}
CONCLUSION_STATUS = {'current': '当前有效', 'superseded': '已被取代', 'pending': '待定'}
PUBLISH_OUTCOME = {'verified': '已核对', 'pushed-unverified': '已推送，未核对上线', 'unauthorized': '未授权，没发',
                   'blocked': '检查没过，没发', 'push-failed': '推送失败', 'not-configured': '未配置目标，没发'}

def fold_conclusions(records):
    """D: the same folding as cli/src/conclusions.ts (a test runs both on one record set): records in
    order, a later field wins, sources accumulate, the history is kept; supersedes is computed."""
    out = {}
    for r in records:
        d = r.get('data') or {}
        if r.get('kind') != 'conclusion' or not d.get('id'): continue
        c = out.get(d['id']) or {'id': d['id'], 'type': 'conclusion', 'subject': '', 'statement': '', 'status': 'pending',
                                  'decided_by': 'agents', 'landed': False, 'sources': [], 'supersedes': [],
                                  'first_ts': r.get('ts'), 'step': r.get('step'), 'round': r.get('round'), 'records': 0}
        for k, v in d.items():
            if v is None or k == 'id': continue
            if k == 'sources': c['sources'] = list(dict.fromkeys(c['sources'] + list(v)))
            else: c[k] = v
        if d.get('decided_by') == 'agents' and 'user_ref' not in d: c.pop('user_ref', None)
        c['last_ts'] = r.get('ts'); c['records'] += 1
        out[d['id']] = c
    for c in out.values():
        if c.get('superseded_by') in out: out[c['superseded_by']]['supersedes'].append(c['id'])
    return out
COMMIT_CAP = 2000
BIG_VALUE = 600

def norm_ts(value):
    """Any timestamp the records use (ISO with Z or offset, 'YYYY-MM-DD HH:MM:SSZ', epoch s/ms)
    as one sortable UTC form 'YYYY-MM-DDTHH:MM:SS.mmmZ'; None when it is not a time."""
    try:
        if isinstance(value, bool): return None
        if isinstance(value, (int, float)):
            dt = datetime.fromtimestamp(value / 1000 if value > 1e11 else value, timezone.utc)
        elif isinstance(value, str) and value.strip():
            s = value.strip().replace(' ', 'T', 1)
            if s.endswith('Z'): s = s[:-1] + '+00:00'
            dt = datetime.fromisoformat(s)
            if dt.tzinfo is None: dt = dt.replace(tzinfo=timezone.utc)  # RLL writes UTC
        else:
            return None
    except (ValueError, OverflowError, OSError):
        return None
    dt = dt.astimezone(timezone.utc)
    return dt.strftime('%Y-%m-%dT%H:%M:%S.') + f'{dt.microsecond // 1000:03d}Z'

def _ts_seconds(ts):
    try: return datetime.fromisoformat(ts.replace('Z', '+00:00')).timestamp()
    except (ValueError, AttributeError): return 0.0

def compact(value):
    """The record as stored with the event: long values shortened, never silently dropped."""
    if isinstance(value, dict): return {k: compact(v) for k, v in value.items()}
    if isinstance(value, list):
        out = [compact(v) for v in value[:50]]
        if len(value) > 50: out.append(f'…另 {len(value) - 50} 项，见来源行')
        return out
    if isinstance(value, str) and len(value) > BIG_VALUE:
        return value[:BIG_VALUE] + f'…（共 {len(value)} 字符，全文见来源行）'
    return value

def _ident(st): return f'{st.st_dev}:{st.st_ino}'

def describe(kind, data):
    """(title, status) of a stored timeline record — derived on every read."""
    d = data if isinstance(data, dict) else {}
    inner = d.get('data') if isinstance(d.get('data'), dict) else {}
    if kind == 'step-start': return f"进入步骤 {d.get('step', '?')}", 'started'
    if kind == 'test-run':
        status = d.get('outcome') or d.get('status') or (f"exit {d.get('exit_code')}" if 'exit_code' in d else None)
        return str(d.get('cmd') or '(无命令)')[:300], status
    if kind == 'consensus':
        return f"双方共识：{d.get('total_rounds', '?')} 轮，{d.get('narrows_count', '?')} 次收窄", 'consensus'
    if kind == 'signal':
        target = inner.get('target') if isinstance(inner.get('target'), dict) else {}
        return f"{inner.get('signal', '?')} → pid {target.get('pid', '?')}：{inner.get('reason', '')}"[:300], inner.get('result')
    if kind == 'tmux-kill':
        return f"tmux {inner.get('subcommand', '?')} {inner.get('target') or ''}：{inner.get('reason', '')}"[:300], inner.get('result')
    if kind == 'gate': return f"门禁 {d.get('source_path', '')} {d.get('gate_run_id', '')}", d.get('outcome')
    if kind == 'closeout': return f"收口 R{d.get('round', '?')}：{d.get('status')}", d.get('status')
    if kind == 'protected-gone':
        # `live`: a running loop's process vanished while a test ran; `test-owned`: a process the
        # test itself started went away (expected). Both are listed; the category says which.
        cat = inner.get('category')
        what = '活 loop 进程消失' if cat == 'live' else '测试自己起的进程结束' if cat == 'test-owned' else '受保护进程消失'
        return f"{what}：{inner.get('kind', '?')} pid {inner.get('pid', '?')}", cat or 'unknown'
    if kind == 'commit': return str(d.get('subject', ''))[:300], 'commit'
    if kind == 'conclusion':
        changed = ', '.join(k for k in inner if k != 'id') or '—'
        return (f"{CONCLUSION_TYPE.get(inner.get('type'), '条目')} {inner.get('id')}"
                f"{'：' + str(inner.get('subject')) if inner.get('subject') else ''}（记下：{changed}）")[:300], \
            CONCLUSION_STATUS.get(inner.get('status'), inner.get('status'))
    if kind == 'docs-publish':
        v = inner.get('version') or '—'
        if d.get('kind') == 'docs-publish-authorization':
            return (f"文档发布授权 · 版本 {v} → {inner.get('destination', '?')}：{inner.get('by', '?')}"
                    f"（{inner.get('channel', '?')}；出处 {inner.get('user_ref', '?')}）")[:300], 'authorized'
        outcome = inner.get('outcome')
        label = PUBLISH_OUTCOME.get(outcome, outcome)
        if outcome == 'verified' and inner.get('target_type') == 'local': label = '本地输出已核对（未上线）'
        live = inner.get('live') if isinstance(inner.get('live'), dict) else {}
        why = live.get('reason') if outcome in ('verified', 'pushed-unverified') else inner.get('reason')
        return (f"文档发布 · {inner.get('target_type') or '?'} · 版本 {v} · {label}"
                f"{'（' + str(why) + '）' if why else ''}")[:300], outcome
    if kind == 'doc-version':
        return f"文档版本 {d.get('path')} {str(d.get('sha256', ''))[:8]}（{d.get('seat', '?')} R{d.get('round', '?')} 记下）", \
            VISIBILITY_LABEL.get(d.get('visibility'), d.get('visibility'))
    return kind, None

class Timeline:
    """Reads the timeline sources of one store into its `timeline` table."""
    def __init__(self, store, con, env):
        self.store, self.con, self.env = store, con, env
        self.root = str(store.root); self.new = 0
        # The same project under every spelling a record may use: shell writers record $PWD (the
        # logical path, through symlinks such as macOS /tmp → /private/tmp), Node records the
        # physical one. Matching only one spelling silently drops the other's records.
        names = {self.root, str(getattr(store, 'given_root', self.root))}
        if self.root.startswith('/private/'): names.add(self.root[len('/private'):])
        self.roots = sorted(names, key=len, reverse=True)
    # -- cursor bookkeeping ------------------------------------------------------------------
    def cursor(self, source):
        row = self.con.execute('SELECT ident,offset,line,records,malformed FROM cursors WHERE source=?', (source,)).fetchone()
        return row or (None, 0, 0, 0, 0)
    def set_cursor(self, source, path, ident, offset, line, state, note=None, records=0, malformed=0):
        stamp = now()
        prev = self.con.execute('SELECT note,noted_at FROM cursors WHERE source=?', (source,)).fetchone()
        # An anomaly stays visible after later normal reads: it is replaced only by a newer one.
        note_v, noted = (note, stamp) if note else (prev or (None, None))
        self.con.execute('INSERT OR REPLACE INTO cursors VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                         (source, path, ident, offset, line, state, note_v, noted, records, malformed, stamp))
    @staticmethod
    def complete_lines(path, offset, line):
        """[(line_no, bytes)] of the complete lines after `offset`, the new offset and line count."""
        with open(path, 'rb') as f:
            f.seek(offset); data = f.read()
        end = data.rfind(b'\n')
        if end < 0: return [], offset, line
        out = []
        for raw in data[:end].split(b'\n'):
            line += 1; out.append((line, raw))
        return out, offset + end + 1, line
    def appended(self, source, path: Path, rotated: Path = None):
        """New complete JSON-object lines of an append-only file: [(line_no, record, label)]."""
        ident, offset, line, records, malformed = self.cursor(source)
        try:
            if path.is_symlink(): raise OSError('a symlink; not followed')
            st = path.stat()
        except FileNotFoundError:
            self.set_cursor(source, str(path), ident, offset, line, 'absent', None, records, malformed); return []
        except OSError as e:
            self.set_cursor(source, str(path), ident, offset, line, 'unreadable', f'无法读取：{e}', records, malformed); return []
        chunks, note, state = [], None, 'read'
        if ident is not None and _ident(st) != ident:
            old = None
            if rotated is not None:
                try:
                    if not rotated.is_symlink() and _ident(rotated.stat()) == ident: old = rotated
                except OSError: pass
            if old is not None:
                got, _, _ = self.complete_lines(old, offset, line)
                chunks += [(n, raw, rotated.name) for n, raw in got]
                note = f'文件已轮转；旧文件剩余部分已从 {rotated.name} 补读'
            elif rotated is not None:
                state = 'rotated-lost'
                note = '文件已轮转且旧文件不在 .1：上次读取之后到轮转之间的记录可能丢失，范围未知'
            else:
                note = '文件被替换（新 inode）；已从头重读，重复记录不会入库'
            offset = line = 0
        elif st.st_size < offset:
            state = 'truncated'
            note = f'文件变小（{offset} → {st.st_size} 字节），可能有记录被截断；已从头重读'
            offset = line = 0
        got, offset, line = self.complete_lines(path, offset, line)
        chunks += [(n, raw, path.name) for n, raw in got]
        out = []
        for n, raw, label in chunks:
            if not raw.strip(): continue
            try:
                rec = json.loads(raw)
                if not isinstance(rec, dict): raise ValueError
            except ValueError:
                malformed += 1; continue
            records += 1; out.append((n, rec, label))
        self.set_cursor(source, str(path), _ident(st), offset, line, state, note, records, malformed)
        return out
    def changed(self, path: Path):
        """True when a rewritten-in-place file differs from the last time it was read."""
        try: st = path.stat()
        except OSError: return False
        key = (st.st_mtime_ns, st.st_size)
        row = self.con.execute('SELECT mtime_ns,size FROM filestate WHERE path=?', (str(path),)).fetchone()
        if row and tuple(row) == key: return False
        self.con.execute('INSERT OR REPLACE INTO filestate VALUES (?,?,?)', (str(path), *key))
        return True
    def add(self, kind, ts, step, source, ref, line, data, key=None):
        """Store the record itself; its title and status are derived when read (`describe`), so a
        wording change reaches events already in the ledger."""
        ts = norm_ts(ts)
        if not ts: return
        oid = digest('\n'.join([kind, source, key if key is not None else encoded(data)]))
        title, status = describe(kind, data)
        cur = self.con.execute('INSERT OR IGNORE INTO timeline VALUES (?,?,?,?,?,?,?,?,?,?)',
                               (oid, ts, step if isinstance(step, str) and step else None, kind, title,
                                status, source, ref, line, encoded(compact(data))))
        self.new += cur.rowcount
    # -- sources -----------------------------------------------------------------------------
    def state_dir(self): return self.store.root / '.dual-agent'
    def rel(self, p: Path):
        try: return p.relative_to(self.store.root).as_posix()
        except ValueError: return str(p)
    def jsonl(self, source, path, adapter, rotated=None):
        for n, rec, label in self.appended(source, path, rotated):
            adapter(rec, n, self.rel(path.parent / label))
    def run(self):
        d = self.state_dir()
        self.step_starts()
        self.jsonl('rounds-index', d / 'rounds' / 'index.jsonl', self.round_archive)
        self.jsonl('test-execution-log', d / 'test-execution-log.jsonl', self.test_run)
        self.jsonl('consensus-events', d / 'consensus-events.jsonl', self.consensus)
        self.jsonl('conclusions', self.store.root / '.rll' / 'conclusions.jsonl', self.conclusion)
        self.jsonl('docs-publish', d / 'docs-publish' / 'events.jsonl', self.docs_publish)
        audit = Path(self.env.get('RL_SIGNAL_AUDIT_FILE') or Path(self.env.get('HOME') or Path.home()) / '.rll' / 'logs' / 'signal-audit.jsonl')
        self.jsonl('signal-audit', audit, self.signal, rotated=audit.with_name(audit.name + '.1'))
        self.gates(); self.closeouts(); self.liveness(); self.commits()
    def step_starts(self):
        """`# Step: X` + `Started:` blocks of history.md and its compaction copies."""
        found = 0
        for source in round_sources(self.store.root)[:-2]:
            p = self.store.root / source
            if p.is_symlink() or not p.is_file(): continue
            for m in re.finditer(r'^# Step: (?P<step>[^\n]+)\n+Started: (?P<ts>[^\n]+)$', p.read_text(encoding='utf-8'), re.M):
                ts = norm_ts(m['ts']); step = m['step'].strip()
                if not ts: continue
                found += 1
                self.con.execute('INSERT OR IGNORE INTO step_starts VALUES (?,?,?)', (step, ts, source))
                self.add('step-start', ts, step, source, source, None,
                         {'step': step, 'started': m['ts'].strip()}, key=step + '@' + ts)
        self.set_cursor('step-starts', 'history.md + history-archive/*.md', None, 0, 0,
                        'read' if found else 'absent', None, found, 0)
    def round_archive(self, rec, n, src):
        data = rec.get('data') or {}
        path = data.get('path')
        try: path = canonical_ref(path)
        except ValueError: return
        if rec.get('kind') != 'round' or not path.startswith('.dual-agent/rounds/'): return
        seat, ts = str(data.get('seat', '')).lower(), norm_ts(rec.get('ts'))
        self.con.execute('INSERT OR REPLACE INTO round_archives VALUES (?,?,?,?,?,?,?)',
                         (path, rec.get('step'), rec.get('round'), seat, data.get('tag'), ts, data.get('sha256')))
        if isinstance(data.get('docs_basis'), str):
            self.con.execute('INSERT OR REPLACE INTO round_docs_basis VALUES (?,?)', (path, data['docs_basis']))
        for d in data.get('docs') or []:
            if not isinstance(d, dict): continue
            try: doc = canonical_ref(d.get('path'))
            except ValueError: continue
            if not doc.startswith('docs/'): continue
            sha = d.get('sha256') if isinstance(d.get('sha256'), str) and re.fullmatch('[0-9a-f]{64}', d.get('sha256')) else None
            self.con.execute('INSERT OR REPLACE INTO round_docs VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                             (path, doc, rec.get('step'), rec.get('round'), seat, data.get('tag'), ts, sha,
                              d.get('visibility'), d.get('title'), 1 if d.get('missing') else 0))
            if sha:
                self.add('doc-version', rec.get('ts'), rec.get('step'), src, doc, n,
                         {'path': doc, 'sha256': sha, 'visibility': d.get('visibility'), 'title': d.get('title'),
                          'seat': seat, 'tag': data.get('tag'), 'round': rec.get('round')}, key=doc + '@' + sha)
    def test_run(self, rec, n, src):
        if rec.get('lifecycle') == 'running': return
        self.add('test-run', rec.get('started_at'), rec.get('step'), src, src, n, rec)
    def consensus(self, rec, n, src):
        self.add('consensus', rec.get('captured_at'), rec.get('step'), src, src, n, rec)
    def conclusion(self, rec, n, src):
        if rec.get('kind') != 'conclusion' or not (rec.get('data') or {}).get('id'): return
        self.add('conclusion', rec.get('ts'), rec.get('step'), src, src, n, rec)
    def docs_publish(self, rec, n, src):
        """G: each publish run and each recorded authorization (`docs-publish` events.jsonl)."""
        if rec.get('kind') not in ('docs-publish', 'docs-publish-authorization'): return
        self.add('docs-publish', rec.get('ts'), rec.get('step'), src, src, n, rec)
    def mentions_root(self, text):
        return isinstance(text, str) and any(re.search(re.escape(r) + r'(?![^/\s])', text) for r in self.roots)
    def under_root(self, path):
        if not isinstance(path, str) or not path.startswith('/'): return False
        for p in {path, os.path.realpath(path)}:
            if any(p == r or p.startswith(r + '/') for r in self.roots): return True
        return False
    def belongs(self, rec):
        """Path containment only: this project's root as the record's project, the sender's cwd,
        or inside the sender's / a target's command line."""
        project = rec.get('project')
        if isinstance(project, str) and (project in self.roots or os.path.realpath(project) == self.root): return True
        data = rec.get('data') or {}
        sender = data.get('sender') or {}
        if self.under_root(sender.get('cwd')): return True
        target = data.get('target') if isinstance(data.get('target'), dict) else {}
        cmds = [sender.get('cmd'), target.get('cmd')] + [m.get('cmd') for m in target.get('members') or [] if isinstance(m, dict)]
        return any(self.mentions_root(c) for c in cmds)
    def signal(self, rec, n, src):
        kind = rec.get('kind')
        if kind not in ('signal', 'tmux-kill') or not self.belongs(rec): return
        self.add(kind, rec.get('ts'), rec.get('step'), src, src, n, rec)
    def gates(self):
        runs = self.state_dir() / 'gate-runs' / 'runs'
        if runs.is_symlink() or not runs.is_dir():
            self.set_cursor('gate-runs', self.rel(runs), None, 0, 0, 'absent'); return
        count = 0
        for f in sorted(runs.glob('*.json')):
            count += 1
            if f.is_symlink() or not self.changed(f): continue
            try: rec = json.loads(f.read_text(encoding='utf-8'))
            except (OSError, ValueError): continue
            if not isinstance(rec, dict) or rec.get('lifecycle') != 'terminal': continue
            keep = {k: rec.get(k) for k in ('gate_run_id', 'generation', 'lifecycle', 'outcome', 'published_at',
                                             'source_path', 'planned_runners', 'step') if k in rec}
            keep.setdefault('gate_run_id', f.stem)
            self.add('gate', rec.get('published_at'), rec.get('step'), self.rel(f), self.rel(f), None, keep,
                     key=f"{keep['gate_run_id']}:{rec.get('outcome')}")
        self.set_cursor('gate-runs', self.rel(runs), None, 0, 0, 'read', None, count, 0)
    def closeouts(self):
        hr = self.state_dir() / 'harness-results'
        if hr.is_symlink() or not hr.is_dir():
            self.set_cursor('closeout', self.rel(hr), None, 0, 0, 'absent'); return
        count = 0
        for f in sorted(hr.glob('post-consensus-*.status')):
            m = re.fullmatch(r'post-consensus-(.+)-(\d+)\.status', f.name)
            if not m or f.is_symlink(): continue
            count += 1
            cascade = hr / f'cascade-{m[1]}-{m[2]}.json'
            if not (self.changed(f) | self.changed(cascade)): continue
            try: status = f.read_text(encoding='utf-8').strip(); st = f.stat()
            except OSError: continue
            if status not in ('passed', 'failed', 'deferred'): continue  # still running
            data = {'step': m[1], 'round': int(m[2]), 'status': status, 'time_basis': '状态文件的修改时间'}
            try:
                if cascade.is_file() and not cascade.is_symlink():
                    data['cascade'] = json.loads(cascade.read_text(encoding='utf-8')); data['cascade_file'] = self.rel(cascade)
            except (OSError, ValueError):
                data['cascade'] = '无法读取'
            self.add('closeout', st.st_mtime, m[1], self.rel(f), self.rel(f), None, data, key=f'{m[1]}:{m[2]}:{status}')
        self.set_cursor('closeout', self.rel(hr), None, 0, 0, 'read' if count else 'absent', None, count, 0)
    def liveness(self):
        env = self.env
        d = Path(env['RL_LIVENESS_DIR']) if env.get('RL_LIVENESS_DIR') else (
            Path(env['RL_LIVENESS_STATE_ROOT']) / 'liveness' if env.get('RL_LIVENESS_STATE_ROOT')
            else self.store.root / 'test-reports' / 'liveness')
        if d.is_symlink() or not d.is_dir():
            self.set_cursor('liveness', str(d), None, 0, 0, 'absent'); return
        files = sorted(d.glob('*.protected.jsonl'))
        for f in files:
            self.jsonl('liveness:' + f.name, f, self.protected_gone)
        self.set_cursor('liveness', self.rel(d), None, 0, 0, 'read', None, len(files), 0)
    def protected_gone(self, rec, n, src):
        if rec.get('kind') != 'protected-gone': return
        self.add('protected-gone', rec.get('ts'), rec.get('step'), src, src, n, rec)
    def commits(self):
        state = getattr(self.store, '_commit_head', None)
        try:
            head = subprocess.run(['git', '-C', self.root, 'rev-parse', 'HEAD'], capture_output=True, text=True, timeout=10)
        except (OSError, subprocess.TimeoutExpired) as e:
            self.set_cursor('git', self.root, None, 0, 0, 'unreadable', f'git 不可用：{e}'); return
        if head.returncode != 0:
            self.set_cursor('git', self.root, None, 0, 0, 'absent'); return
        sha = head.stdout.strip()
        if state == sha: return
        r = subprocess.run(['git', '-C', self.root, 'log', '-n', str(COMMIT_CAP), '--format=%H%x00%cI%x00%s', 'HEAD', '--'],
                           capture_output=True, text=True, timeout=30)
        if r.returncode != 0:
            self.set_cursor('git', self.root, None, 0, 0, 'unreadable', 'git log 失败'); return
        lines = [l for l in r.stdout.splitlines() if l]
        for l in lines:
            full, when, subject = (l.split('\x00') + ['', ''])[:3]
            self.add('commit', when, None, 'git log', None, None,
                     {'sha': full, 'committed_at': when, 'subject': subject}, key=full)
        self.store._commit_head = sha
        self.set_cursor('git', self.root, sha, 0, 0, 'read',
                        f'只读最近 {COMMIT_CAP} 个提交' if len(lines) >= COMMIT_CAP else None, len(lines), 0)

def sync_timeline(store, env=None):
    with store.lock, store.connect() as con:
        t = Timeline(store, con, env if env is not None else getattr(store, 'env', os.environ))
        t.run()
        return t.new

def source_states(store):
    with store.connect() as con:
        rows = con.execute('SELECT source,path,state,note,noted_at,records,malformed,checked_at FROM cursors '
                           "WHERE source NOT LIKE 'liveness:%' ORDER BY source").fetchall()
    keys = ('source', 'path', 'state', 'note', 'noted_at', 'records', 'malformed', 'checked_at')
    return [dict(zip(keys, r)) for r in rows]

def timeline_events(store, step=None, kind=None, limit=None):
    """Events in time order. A record that names its step is filed there (`step_basis: record`); one
    that does not (commit, kill, protected-process loss, an old test row) is filed under the step
    whose `Started:` is the latest at or before its time (`step_basis: time`) — a display rule,
    never written back. Before any step started: `step_basis: none`."""
    with store.connect() as con:
        starts = con.execute('SELECT step,started FROM step_starts ORDER BY started').fetchall()
        rows = con.execute('SELECT id,ts,step,kind,title,status,source,ref,line,data FROM timeline').fetchall()
    stamps = [s[1] for s in starts]
    def by_time(ts):
        i = bisect.bisect_right(stamps, ts) - 1
        return starts[i][0] if i >= 0 else None
    events = []
    for oid, ts, st, k, _title, _status, source, ref, line, data in rows:
        if st: eff, basis = st, 'record'
        else:
            eff = by_time(ts); basis = 'time' if eff else 'none'
        data = json.loads(data); title, status = describe(k, data)
        events.append({'id': oid, 'ts': ts, 'step': eff, 'step_basis': basis, 'kind': k, 'title': title,
                       'status': status, 'source': source, 'ref': ref, 'line': line, 'data': data})
    for e in store.snapshot()['events']:
        if e.get('kind') != 'round': continue
        ts = norm_ts(e.get('time'))
        if not ts: continue
        sub = e.get('tag') == '' and str(e.get('action', '')).startswith('[SUBTASK]')
        arch = e.get('archive') or {}
        events.append({'id': e['id'], 'ts': ts, 'step': e.get('task'), 'step_basis': 'record',
                       'kind': 'subtask' if sub else 'round',
                       'title': e.get('action') if sub else f"{e.get('actor')} [{e.get('tag')}] R{e.get('round')}：{e.get('action')}",
                       'status': e.get('tag'), 'source': e['revisions'][0]['source'], 'ref': arch.get('path'),
                       'href': arch.get('href'), 'line': None,
                       'data': {'actor': e.get('actor'), 'tag': e.get('tag'), 'round': e.get('round'),
                                'seat': str(e.get('actor', '')).lower(), 'body_available': e.get('body_available'),
                                'body_source': e.get('body_source'), 'missing': e.get('missing'), 'archive': arch}})
    if step: events = [e for e in events if e['step'] == step]
    if kind: events = [e for e in events if e['kind'] == kind]
    readable(store, events)
    events.sort(key=lambda e: (e['ts'], e['kind'], e['id']))
    counts = {}
    for e in events: counts[e['kind']] = counts.get(e['kind'], 0) + 1
    total = len(events)
    if limit is None: limit = 0 if step else 500  # one step: all of it; every step: the latest 500
    if limit and total > limit: events = events[-limit:]
    return {'step': step, 'kind': kind, 'total': total, 'shown': len(events), 'counts': counts, 'events': events,
            'steps': [{'step': s, 'started': t} for s, t in starts], 'sources': source_states(store),
            'authority': 'observations only; filed by record or by time, never a verdict', 'generated_at': now()}

def plan_rows(store, step):
    """The step's check table as the CLI last persisted it (`auto-tdd-plan-<step>.json`) and when:
    ([], None) when there is none."""
    f = store.root / '.dual-agent' / f'auto-tdd-plan-{step}.json'
    if '/' in step or f.is_symlink() or not f.is_file(): return [], None
    try: j = json.loads(f.read_text(encoding='utf-8'))
    except (OSError, ValueError): return [], None
    rows = [r for r in j.get('rows') or [] if isinstance(r, dict) and isinstance(r.get('command'), str)]
    return rows, norm_ts(j.get('parsedAt'))

def readable(store, events):
    """Readable titles use the definition saved with the physical run and its frozen plan hash.
    A current command match is not proof of the old criterion; missing definitions stay missing."""
    for e in events:
        if e['kind'] == 'subtask' and isinstance(e.get('title'), str) and len(e['title']) > 80:
            e['full_title'] = e['title']; e['title'] = e['title'][:80] + '…'
        if e['kind'] != 'test-run': continue
        d = e.get('data') or {}
        vi = d.get('verification_input') if isinstance(d.get('verification_input'), dict) else {}
        cid = vi.get('runner_name')
        saved = d.get('check_definition')
        valid = (isinstance(saved, dict) and saved.get('id') == cid and bool(d.get('plan_hash'))
                 and saved.get('plan_hash') == d.get('plan_hash') and e.get('step_basis') == 'record')
        e['subtitle'] = str(d.get('cmd') or '').strip()
        e['check'] = {'id': cid, 'basis': 'record' if valid else 'missing',
                      'oracle': saved.get('oracle') if valid else None,
                      'tier': saved.get('tier') if valid else None,
                      'required': saved.get('required') if valid else None}
        purpose = str(saved.get('oracle') or '') if valid else '当时未记录验证目的与场景'
        e['title'] = f"{cid or '未关联检查'} · {purpose[:100]}"

KIND_LABEL = {'step-start': '步骤开始', 'round': '轮次', 'subtask': '子任务', 'test-run': '测试', 'gate': '门禁',
              'closeout': '收口', 'consensus': '共识', 'signal': '发信号', 'tmux-kill': '关 tmux',
              'protected-gone': '进程消失', 'commit': '提交'}

def format_timeline(data):
    per = '，'.join(f"{KIND_LABEL.get(k, k)} {n}" for k, n in sorted(data['counts'].items(), key=lambda x: -x[1]))
    head = f"时间线{' · ' + data['step'] if data['step'] else ''}：{data['shown']}/{data['total']} 条（{per}）"
    lines = [head]
    for e in data['events']:
        basis = {'time': ' [按时间归入]', 'none': ' [未归入步骤]'}.get(e['step_basis'], '')
        where = f"{e['source']}{':' + str(e['line']) if e.get('line') else ''}"
        lines.append(f"{e['ts']}  {KIND_LABEL.get(e['kind'], e['kind'])}  {e.get('status') or ''}  {e['title']}{basis}  ({where})")
    odd = [s for s in data['sources'] if s['state'] != 'read' or s['note'] or s['malformed']]
    if odd:
        lines.append('来源状态：')
        for s in odd:
            extra = f"；坏行 {s['malformed']}" if s['malformed'] else ''
            lines.append(f"  {s['source']}: {s['state']}{extra}{'；' + s['note'] + '（' + str(s['noted_at']) + '）' if s['note'] else ''}")
    return '\n'.join(lines)

SYNC_MIN_INTERVAL = 5.0

def prefixed(value, base):
    """`href` values that are paths of this server, with the base path in front. Other values untouched."""
    if not base: return value
    if isinstance(value, dict):
        return {k: (base + v if k == 'href' and isinstance(v, str) and v.startswith('/') and not v.startswith('//') else prefixed(v, base))
                for k, v in value.items()}
    if isinstance(value, list): return [prefixed(v, base) for v in value]
    return value

def exit_with_parent(pid):
    """End this process when the process that started it is gone, however it went."""
    import threading
    def watch():
        while True:
            time.sleep(1)
            try: os.kill(pid, 0)
            except ProcessLookupError: os._exit(0)
            except PermissionError: pass
            if os.getppid() != pid: os._exit(0)
    threading.Thread(target=watch, daemon=True).start()

class TrackerServer(ThreadingHTTPServer):
    base_path = ''
    nav_html = ''
    daemon_threads = True
    def __init__(self, store, port=0):
        self.store = store; self.sync_error = ''; self.last_sync = 0.0
        self.sync_lock = threading.Lock()
        super().__init__(('127.0.0.1', port), Handler)
    def fresh(self):
        """Sync when someone asks for data, at most every SYNC_MIN_INTERVAL seconds. Nobody looking
        means no work: development events are minutes apart, a background loop every 2 s only burnt
        CPU. A request that arrives while another sync runs is answered from what is stored."""
        if time.monotonic() - self.last_sync < SYNC_MIN_INTERVAL or not self.sync_lock.acquire(blocking=False): return
        try:
            sync(self.store); self.sync_error = ''
        except Exception:
            self.sync_error = '同步失败；上次记录仍保留，请检查本地来源与数据库'
        finally:
            self.last_sync = time.monotonic(); self.sync_lock.release()

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def reply(self, status, body, mime='application/json; charset=utf-8', attachment=False, csp=None):
        # Every link this server hands out goes through here: under a base path (serve --base-path,
        # when the tracker is one page of the local console) each one is given that prefix.
        if not isinstance(body, bytes): body = encoded(prefixed(body, self.server.base_path)).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', csp or ("default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'" if not attachment else "sandbox; default-src 'none'"))
        if attachment: self.send_header('Content-Disposition', 'attachment; filename="artifact"')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers(); self.wfile.write(body)
    def serve_file(self, raw):
        """A file some step registered (or a round archive / document / conclusion source), never another."""
        ref = canonical_ref(raw)
        store = self.server.store
        if not (store.registered_ref({'record', 'test-report', 'graph-findings', 'file', *DOC_KINDS}, ref)
                or store.is_round_archive(ref) or store.is_round_doc(ref) or store.is_conclusion_source(ref)):
            raise ValueError('not a registered deliverable')
        target = open_target(store.root, ref)
        body = target.read_bytes()
        suffix = target.suffix.lower()
        if suffix in TEXT_SUFFIXES: self.reply(200, body, 'text/plain; charset=utf-8')
        elif suffix in HTML_SUFFIXES:
            from fde_graph import graph_csp
            self.reply(200, body, 'text/html; charset=utf-8', csp=graph_csp(body) or HTML_CSP)
        elif suffix in ('.png', '.jpg'): self.reply(200, body, 'image/png' if suffix == '.png' else 'image/jpeg')
        else: self.reply(200, body, 'application/octet-stream', attachment=True)
    def do_GET(self):
        allowed = (f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}')
        if self.headers.get('Host') not in allowed:
            self.reply(403, {'error': 'local host required'}); return
        url = urlsplit(self.path)
        try:
            if url.path in ('/', '/app.js', '/style.css'):
                filename = {'/':'index.html','/app.js':'app.js','/style.css':'style.css'}[url.path]
                mime = {'/':'text/html','/app.js':'text/javascript','/style.css':'text/css'}[url.path]
                body = (HERE/filename).read_bytes()
                if filename == 'index.html': body = body.replace(b'<!--RLL-NAV-->', self.server.nav_html.encode())
                self.reply(200, body, mime + '; charset=utf-8')
            elif url.path == '/favicon.ico':
                # Browsers ask for it on every page; a 404 is a console error on a page that has none.
                self.send_response(204); self.send_header('Cache-Control', 'max-age=86400'); self.end_headers()
            elif url.path == '/api/fde':
                from fde_runtime import Runtime
                q = parse_qs(url.query)
                self.reply(200, Runtime(self.server.store).query(**{k: q[k][0] for k in ('project','q','task','object_id','depth','limit','version','kind') if k in q}))
            elif url.path == '/api/fde/navigation':
                from fde_navigation import navigation
                self.reply(200, navigation(self.server.store.root, parse_qs(url.query).get('project',[''])[0]))
            elif url.path == '/api/fde/archive':
                from fde_navigation import archive_file
                q = parse_qs(url.query)
                self.reply(200, archive_file(self.server.store.root,q.get('session',[''])[0],q.get('ref',[''])[0],q.get('sha',[''])[0]), 'text/plain; charset=utf-8', csp=HTML_CSP)
            elif url.path == '/api/fde/result':
                from fde_runtime import Runtime
                q = parse_qs(url.query)
                self.reply(200, Runtime(self.server.store).result_file(q.get('project',[''])[0],q.get('id',[''])[0],q.get('sha',[''])[0]), 'text/plain; charset=utf-8', csp=HTML_CSP)
            elif url.path == '/api/fde/file':
                from fde_runtime import Runtime
                q = parse_qs(url.query)
                body = Runtime(self.server.store).file(q.get('project',[''])[0],q.get('id',[''])[0],q.get('sha',[''])[0])
                self.reply(200, body, 'text/plain; charset=utf-8', csp=HTML_CSP)
            elif url.path == '/api/events':
                self.server.fresh()
                data = self.server.store.snapshot(); data['sync_error'] = self.server.sync_error
                store = self.server.store
                data['steps_meta'] = {t: store.step_meta(t) for t in dict.fromkeys(e.get('task') for e in data['events']) if isinstance(t, str)}
                self.reply(200, data)
            elif url.path == '/api/timeline':
                self.server.fresh()
                q = parse_qs(url.query)
                kind = q.get('kind', [''])[0] or None
                if kind and kind not in TIMELINE_KINDS: raise ValueError('unknown kind')
                limit = q.get('limit', [''])[0]
                if limit and not limit.isdigit(): raise ValueError('bad limit')
                data = timeline_events(self.server.store, q.get('step', [''])[0] or None, kind, int(limit) if limit else None)
                data['sync_error'] = self.server.sync_error
                self.reply(200, data)
            elif url.path == '/api/timeline-event':
                oid = parse_qs(url.query).get('id', [''])[0]
                if not re.fullmatch('[a-f0-9]{64}', oid): raise ValueError('invalid event id')
                with self.server.store.connect() as con:
                    row = con.execute('SELECT kind,source,ref,line,data FROM timeline WHERE id=?', (oid,)).fetchone()
                if not row: raise ValueError('unknown event')
                self.reply(200, {'id': oid, 'kind': row[0], 'source': row[1], 'ref': row[2],
                                 'line': row[3], 'data': json.loads(row[4])})
            elif url.path == '/api/conclusions':
                self.server.fresh()
                self.reply(200, {'conclusions': self.server.store.conclusions(),
                                 'authority': 'the record as written; who decided is shown, nothing is judged here'})
            elif url.path == '/api/steps':
                self.reply(200, self.server.store.steps())
            elif url.path.startswith('/api/steps/'):
                self.reply(200, self.server.store.step_deliverables(unquote(url.path[len('/api/steps/'):])))
            elif url.path == '/api/file':
                self.serve_file(parse_qs(url.query).get('path', [''])[0])
            elif url.path.startswith('/file/'):
                # The same file by path, so a report's relative links (run-N.html next to index.html) resolve.
                self.serve_file(unquote(url.path[len('/file/'):]))
            elif url.path == '/api/doc-version':
                self.reply(200, self.server.store.doc_version(parse_qs(url.query).get('sha', [''])[0]), 'text/plain; charset=utf-8')
            elif url.path == '/api/commit':
                sha = parse_qs(url.query).get('sha', [''])[0]
                if not SHA_RE.fullmatch(sha): raise ValueError('bad sha')
                found = git_commit(self.server.store.root, sha)
                if not found or not self.server.store.registered_commit(found[0]):
                    raise ValueError('not a registered commit')
                r = subprocess.run(['git', '-C', str(self.server.store.root), 'show', '--stat', '--no-color', found[0], '--'],
                                   capture_output=True, timeout=10)
                if r.returncode != 0: raise OSError('git show failed')
                self.reply(200, r.stdout[:LIMIT], 'text/plain; charset=utf-8')
            elif url.path == '/api/artifact':
                aid = parse_qs(url.query).get('id', [''])[0]
                if not re.fullmatch('[a-f0-9]{64}', aid): raise ValueError('artifact unavailable')
                name, body = self.server.store.artifact(aid)
                if Path(name).suffix.lower() in HTML_SUFFIXES: self.reply(200, body, 'text/html; charset=utf-8', csp=HTML_CSP); return
                mime = 'image/png' if name.endswith('.png') else 'image/jpeg' if name.endswith('.jpg') else 'application/octet-stream'
                self.reply(200, body, mime, attachment=not mime.startswith('image/'))
            else: self.reply(404, {'error': 'not found'})
        except (ValueError, OSError): self.reply(404, {'error':'artifact unavailable'})
        except Exception: self.reply(500, {'error':'local read failed'})
    def do_POST(self): self.reply(405, {'error':'read-only application'})
    do_PUT = do_POST
    do_PATCH = do_POST
    do_DELETE = do_POST

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    sub = parser.add_subparsers(dest='cmd', required=True)
    sub.add_parser('sync'); sub.add_parser('export')
    note = sub.add_parser('note'); note.add_argument('--file', required=True, type=Path)
    deliver = sub.add_parser('deliver', help='register per-step deliverables: commit:<sha> record:<path> '
                             'test-report:<path> graph-findings:<path> file:<path>')
    deliver.add_argument('--task', required=True); deliver.add_argument('items', nargs='+')
    tl = sub.add_parser('timeline', help='the timeline without a browser: rounds, tests, gates, closeout, '
                        'kills, protected-process losses and commits of a step, in time order')
    tl.add_argument('--step'); tl.add_argument('--kind', choices=TIMELINE_KINDS)
    tl.add_argument('--limit', type=int, help='latest N (default: all of one step, the latest 500 across steps)')
    tl.add_argument('--json', action='store_true')
    for name in ('fde-import', 'fde-register'):
        f = sub.add_parser(name); f.add_argument('--file', required=True)
        if name == 'fde-import':
            f.add_argument('--standard'); f.add_argument('--context', action='append', default=[])
        else: f.add_argument('--read-ref', action='append', default=[])
    f = sub.add_parser('fde-query')
    for key in ('project','q','task','object_id','version','kind'): f.add_argument('--'+key.replace('_','-'), default='')
    f.add_argument('--depth', type=int, default=2); f.add_argument('--limit', type=int, default=200)
    f = sub.add_parser('fde-analyze'); f.add_argument('--project', required=True); f.add_argument('--standard', required=True); f.add_argument('--task', default=''); f.add_argument('--context', action='append', default=[])
    f = sub.add_parser('fde-complete'); f.add_argument('--request', required=True); f.add_argument('--file', required=True)
    f = sub.add_parser('fde-observe', help='record an authorized deployment/schedule observation and resume bounded analysis; executes no deployment')
    f.add_argument('--file', required=True); f.add_argument('--standard'); f.add_argument('--batch'); f.add_argument('--context', action='append', default=[])
    f = sub.add_parser('fde-revoke'); f.add_argument('--ref', required=True)
    sub.add_parser('fde-rebuild')
    serve = sub.add_parser('serve'); serve.add_argument('--port', type=int, default=8878)
    # For the local console, which serves this app under a path of its own address:
    serve.add_argument('--base-path', default='', help='path prefix the pages are served under, e.g. /tracker')
    serve.add_argument('--nav-file', type=Path, help='HTML put at the top of the page (the console\'s navigation)')
    serve.add_argument('--port-file', type=Path, help='write the port actually bound here (with --port 0)')
    serve.add_argument('--parent-pid', type=int, help='end when this process is gone')
    args = parser.parse_args()
    if args.root is None:
        print('No project root found above this script: pass --root <project> explicitly. '
              f'Looked for {"/".join(PROJECT_MARKERS)} starting at {HERE}.', file=sys.stderr)
        return 2
    store = Store(args.root)
    if args.cmd.startswith('fde-'):
        from fde_runtime import Runtime
        rt = Runtime(store)
        try:
            if args.cmd == 'fde-import': result = rt.import_file(args.file, args.standard, args.context)
            elif args.cmd == 'fde-register': result = rt.register_file(args.file, args.read_ref)
            elif args.cmd == 'fde-query': result = rt.query(**{k:getattr(args,k) for k in ('project','q','task','object_id','depth','limit','version','kind')})
            elif args.cmd == 'fde-analyze': result = rt.request(args.project, args.standard, args.task, context=args.context)
            elif args.cmd == 'fde-complete': result = rt.complete(args.request, args.file)
            elif args.cmd == 'fde-observe': result = rt.observe_file(args.file, args.standard, args.batch, args.context)
            elif args.cmd == 'fde-revoke': result = rt.revoke(args.ref)
            else: result = rt.rebuild()
            print(encoded(result)); return 0
        except (ValueError, OSError) as e:
            print(encoded({'error':str(e),'state':'unverified'}), file=sys.stderr); return 2
    if args.cmd == 'note': print(store.note(json.loads(args.file.read_text())))
    elif args.cmd == 'deliver':
        oid, states = store.deliver(args.task, args.items)
        print(oid)
        for d in states:
            if d['state'] != 'exists':
                # Recorded either way; said out loud rather than skipped.
                print(f"deliverable {d['kind']}:{d['ref']} is {d['state']}: {d.get('why', '')}", file=sys.stderr)
    elif args.cmd == 'sync':
        n = sync(store); print(encoded({'new_observations': n, 'new_timeline_events': store.last_timeline_new}))
    elif args.cmd == 'timeline':
        sync(store); data = timeline_events(store, args.step, args.kind, args.limit)
        if args.json: print(encoded(data))
        else: print(format_timeline(data))
    elif args.cmd == 'export': print(encoded(store.snapshot()))
    else:
        if args.base_path and not re.fullmatch(r'(/[A-Za-z0-9_-]+)+', args.base_path):
            print('--base-path must look like /name', file=sys.stderr); return 2
        sync(store); server = TrackerServer(store, args.port)
        server.base_path = args.base_path
        if args.nav_file: server.nav_html = args.nav_file.read_text()
        if args.parent_pid: exit_with_parent(args.parent_pid)
        if args.port_file: args.port_file.write_text(str(server.server_port))
        print(f'Development tracker: http://127.0.0.1:{server.server_port}/', flush=True)
        try: server.serve_forever()
        except KeyboardInterrupt: pass
        finally: server.server_close()
if __name__ == '__main__': sys.exit(main())
