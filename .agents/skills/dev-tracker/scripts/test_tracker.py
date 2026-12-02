import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time
import unittest
import urllib.request
import urllib.error
from tracker import Store, sync, safe_file, TrackerServer, sync_timeline, timeline_events, digest, norm_ts

STAMP = '2026-09-28 13:00:00Z'
def entry(actor='Ralph', tag='CODE', body='(Full content in work.md)', task='sample'):
    return f'## [{actor}] [{tag}] Round 1 | Step: {task}\n**Time**: {STAMP}\n**Summary**: example\n\n{body}\n'

class StoreFixture(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve(); self.store = Store(self.root)
        # The timeline reads a machine-level signal audit and the liveness dir: never the real ones here.
        self.audit = self.root / 'home' / '.rll' / 'logs' / 'signal-audit.jsonl'
        self.store.env = {'HOME': str(self.root / 'home'), 'RL_SIGNAL_AUDIT_FILE': str(self.audit),
                          'RL_LIVENESS_DIR': str(self.root / 'liveness')}
    def write(self, name, text):
        p = self.root/name; p.parent.mkdir(parents=True,exist_ok=True); p.write_text(text); return p

class LedgerTests(StoreFixture):
    def test_note_retry_without_explicit_time_and_revision(self):
        data={'id':'retry','task':'sample','action':'check','result':'pending','validation':'none yet','next':'verify'}
        first=self.store.note(data)
        self.assertEqual(Store(self.root).note(data), first)
        self.assertEqual(len(self.store.snapshot()['events'][0]['revisions']),1)
        data['result']='verified response'
        self.assertNotEqual(self.store.note(data),first)
        self.assertEqual(len(self.store.snapshot()['events'][0]['revisions']),2)
    def test_history_idempotent_restart_and_full_body_preserved(self):
        self.write('.dual-agent/history.md', entry())
        self.assertEqual(sync(self.store), 1); self.assertEqual(sync(self.store), 0)
        old = self.store.snapshot()['events'][0]
        self.assertFalse(old['body_available']); self.assertIn('仅留摘要',old['missing'])
        self.write('.dual-agent/work.md',f'## [CODE] Round 1 | Step: sample\n**Updated**: {STAMP}\n**Summary**: example\n\nActual implementation evidence\n')
        sync(self.store)
        restarted = Store(self.root); events = restarted.snapshot()['events']
        self.assertEqual(len(events),1); self.assertTrue(events[0]['body_available'])
        self.assertEqual(len(events[0]['revisions']),2)
        self.assertIn('Full content',events[0]['revisions'][0]['body'])
        self.write('.dual-agent/work.md','waiting for new round')
        sync(restarted)
        self.assertIn('Actual implementation',restarted.snapshot()['events'][0]['body'])
    def test_pass_is_source_verdict_not_acceptance(self):
        self.write('.dual-agent/review.md',f'## [PASS] Round 2 | Step: sample\n**Updated**: {STAMP}\n**Summary**: looks good\nreview body')
        sync(self.store); event=self.store.snapshot()['events'][0]
        self.assertEqual(event['status'],'source:PASS'); self.assertNotIn('acceptance',event)
    def test_note_roundtrip_with_registered_artifact(self):
        p=self.write('.rll/records/example/result.md','real artifact')
        data={'id':'case','time':STAMP,'task':'sample','action':'check service','result':'HTTP checked','validation':'API response recorded','next':'review','artifacts':[str(p.relative_to(self.root))]}
        first=self.store.note(data); self.assertEqual(self.store.note(data),first)
        event=Store(self.root).snapshot()['events'][0]
        self.assertEqual(len(event['revisions']),1)
        aid=event['artifacts'][0]['id']; self.assertEqual(self.store.artifact(aid)[1],b'real artifact')
    def test_changed_artifact_does_not_silently_replace_evidence(self):
        p=self.write('docs/design/a.md','v1'); a=self.store.register('docs/design/a.md');p.write_text('v2')
        with self.assertRaises(ValueError): self.store.artifact(a['id'])
        b=self.store.register('docs/design/a.md'); self.assertNotEqual(a['id'],b['id'])
    def test_sensitive_names_traversal_and_symlink_rejected(self):
        secret='DO_NOT_EXPOSE_SENTINEL'
        for name in ('3rd_Party_LLM_Keys','.dual-agent/user.json','.dual-agent/.session-anchor'):
            self.write(name,secret)
            with self.assertRaises(ValueError): self.store.register(name)
        self.write('.rll/records/good.md','safe')
        for name in ('.rll/records/../../3rd_Party_LLM_Keys','.rll/records/../records/good.md','/etc/passwd'):
            with self.assertRaises(ValueError): safe_file(self.root,name)
        (self.root/'.rll/records/link.md').symlink_to(self.root/'3rd_Party_LLM_Keys')
        with self.assertRaises(ValueError): self.store.register('.rll/records/link.md')
        self.write('.rll/records/nested/a.md','okay'); a=self.store.register('.rll/records/nested/a.md')
        (self.root/'.rll/records/nested/a.md').unlink(); (self.root/'.rll/records/nested').rmdir()
        other=self.root/'private';other.mkdir();(other/'a.md').write_text(secret)
        (self.root/'.rll/records/nested').symlink_to(other,target_is_directory=True)
        with self.assertRaises(ValueError):self.store.artifact(a['id'])
    def test_invalid_note_has_no_observation(self):
        with self.assertRaises(ValueError):self.store.note({'task':'sample','action':'nothing'})
        self.assertEqual(self.store.snapshot()['events'],[])
    def test_incomplete_history_header_does_not_create_fake_round(self):
        self.write('.dual-agent/history.md','## [Ralph] [CODE] Round 1 | Step: sample\n**Time**:')
        self.assertEqual(sync(self.store),0)

class DeliverableTests(StoreFixture):
    """D: a step's deliverables are listed with their state; a missing one is shown, never skipped."""
    def states(self, task='step'):
        return {(d['kind'], d['ref']): d['state'] for d in self.store.step_deliverables(task)['deliverables']}
    def test_missing_path_is_recorded_and_reported_not_rejected(self):
        oid, states = self.store.deliver('step', ['record:.rll/records/step/never-written.md'])
        self.assertTrue(oid); self.assertEqual(states[0]['state'], 'missing')
        self.assertEqual(self.store.step_deliverables('step')['missing'], 1)
        self.assertEqual(self.states(), {('record', '.rll/records/step/never-written.md'): 'missing'})
        self.write('.rll/records/step/never-written.md', 'now it exists')
        self.assertEqual(self.states(), {('record', '.rll/records/step/never-written.md'): 'exists'})
    def test_registered_artifact_deleted_or_changed_later_is_flagged(self):
        a = self.write('.rll/records/step/a.md', 'v1'); b = self.write('.rll/records/step/b.md', 'v1')
        self.store.note({'id': 'n', 'task': 'step', 'action': 'x', 'result': 'x', 'validation': 'x', 'next': 'x',
                         'artifacts': ['.rll/records/step/a.md', '.rll/records/step/b.md']})
        a.unlink(); b.write_text('v2')
        self.assertEqual(self.states(), {('record', '.rll/records/step/a.md'): 'missing',
                                         ('record', '.rll/records/step/b.md'): 'changed'})
        art = {x['path']: x['state'] for x in self.store.snapshot()['events'][0]['artifacts']}
        self.assertEqual(art, {'.rll/records/step/a.md': 'missing', '.rll/records/step/b.md': 'changed'},
                         'the event detail must say so too, not offer a link that 404s')
    def test_deliverable_must_stay_inside_the_project(self):
        for bad in ('record:../outside.md', 'record:/etc/passwd', 'file:a/./b.md', 'commit:not-a-sha', {'kind': 'weird', 'ref': 'x'}):
            with self.assertRaises(ValueError): self.store.deliver('step', [bad])
        self.assertEqual(self.store.snapshot()['events'], [])
    @unittest.skipUnless(shutil.which('git'), 'git not installed')
    def test_commit_exists_or_missing_against_real_history(self):
        def g(*a):
            return subprocess.run(['git', '-C', str(self.root), '-c', 'user.email=t@t', '-c', 'user.name=t', *a],
                                  check=True, capture_output=True, text=True).stdout.strip()
        g('init', '-q'); self.write('x.txt', 'x'); g('add', 'x.txt'); g('commit', '-q', '-m', 'first')
        sha = g('rev-parse', 'HEAD')
        self.store.deliver('step', ['commit:' + sha[:7], 'commit:0000000deadbeef'])
        self.assertEqual(self.states(), {('commit', sha[:7]): 'exists', ('commit', '0000000deadbeef'): 'missing'})
    def test_test_reports_of_the_slice_are_listed(self):
        self.write('.dual-agent/test-reports/step/run-3.html', '<p>r</p>')
        self.store.deliver('step', ['graph-findings:.dual-agent/graph-findings.md'])
        self.assertEqual(self.states(), {('test-report', '.dual-agent/test-reports/step/run-3.html'): 'exists',
                                         ('graph-findings', '.dual-agent/graph-findings.md'): 'missing'})

class HttpTests(StoreFixture):
    def setUp(self):
        super().setUp(); self.server=TrackerServer(self.store)
        self.worker=threading.Thread(target=self.server.serve_forever,daemon=True);self.worker.start()
        self.addCleanup(self.close_server)
        self.url=f'http://127.0.0.1:{self.server.server_port}'
    def close_server(self):
        self.server.shutdown();self.server.server_close();self.worker.join(timeout=3)
    def request(self,path,method='GET',headers=None):
        req=urllib.request.Request(self.url+path,method=method,headers=headers or {})
        try:
            with urllib.request.urlopen(req) as r:return r.status,r.read(),r.headers
        except urllib.error.HTTPError as e:return e.code,e.read(),e.headers
    def test_event_evidence_opens_only_an_ingested_record_by_id(self):
        self.write('.dual-agent/test-execution-log.jsonl', jl(log_row('verify a feature', '2026-10-06T09:00:00Z')))
        sync(self.store)
        event = next(e for e in timeline_events(self.store)['events'] if e['kind']=='test-run')
        code, body, _ = self.request('/api/timeline-event?id=' + event['id'])
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(body)['data']['cmd'], 'verify a feature')
        self.assertEqual(self.request('/api/timeline-event?id=' + '0'*64)[0], 404)
        self.assertEqual(self.request('/api/timeline-event?id=../../private')[0], 404)

    def test_http_real_artifact_and_sensitive_errors(self):
        self.write('.rll/records/report.html','<script>alert(1)</script>');a=self.store.register('.rll/records/report.html')
        status,body,headers=self.request('/api/artifact?id='+a['id'])
        # shown in place (2026-10-07: it used to download), but as a sandboxed page: no scripts, no same origin
        self.assertEqual(status,200);self.assertIsNone(headers['Content-Disposition']);self.assertTrue(headers['Content-Type'].startswith('text/html'))
        csp=headers['Content-Security-Policy'];self.assertTrue(csp.startswith('sandbox;'),csp);self.assertNotIn('allow-',csp);self.assertIn("default-src 'none'",csp)
        self.write('.rll/records/data.json','{}');b=self.store.register('.rll/records/data.json')
        status,_,headers=self.request('/api/artifact?id='+b['id']);self.assertEqual(status,200);self.assertIn('attachment',headers['Content-Disposition'])
        self.assertEqual(headers['X-Content-Type-Options'],'nosniff')
        for name in ('3rd_Party_LLM_Keys','.dual-agent/user.json','.dual-agent/.session-anchor'):
            self.write(name,'PRIVATE_SENTINEL')
            for request in ('/'+name,'/api/artifact?path='+name,'/api/artifact?id='+name):
                status,body,_=self.request(request);self.assertEqual(status,404);self.assertNotIn(b'PRIVATE_SENTINEL',body)
        self.assertEqual(self.request('/api/events','POST')[0],405)
        self.assertEqual(self.request('/api/events',headers={'Host':'evil.example'})[0],403)
    def test_api_reflects_persisted_step_without_task_mutation(self):
        self.store.note({'id':'api','task':'demo','action':'measured','result':'result','validation':'actual','next':'review'})
        code,body,headers=self.request('/api/events')
        self.assertEqual(code,200);data=json.loads(body);self.assertEqual(data['events'][0]['action'],'measured')
        self.assertNotIn('Access-Control-Allow-Origin',headers)
        for path in ('/','/app.js','/style.css'):self.assertEqual(self.request(path)[0],200)
    def test_step_deliverables_endpoint_lists_missing_and_opens_only_registered(self):
        self.write('.rll/records/step/ok.md', 'deliverable body')
        self.write('3rd_Party_LLM_Keys', 'PRIVATE_SENTINEL')
        self.store.deliver('step', ['record:.rll/records/step/ok.md', 'record:.rll/records/step/gone.md',
                                    'file:3rd_Party_LLM_Keys'])
        code, body, _ = self.request('/api/steps/step'); data = json.loads(body)
        self.assertEqual(code, 200); self.assertEqual(data['missing'], 1)
        by = {d['ref']: d for d in data['deliverables']}
        self.assertEqual(by['.rll/records/step/gone.md']['state'], 'missing')
        self.assertNotIn('href', by['3rd_Party_LLM_Keys'], 'outside the allowlist: listed, never served')
        code, body, headers = self.request(by['.rll/records/step/ok.md']['href'])
        self.assertEqual((code, body), (200, b'deliverable body')); self.assertIn('text/plain', headers['Content-Type'])
        self.write('.rll/records/step/unregistered.md', 'x')
        for path in ('/api/file?path=.rll/records/step/unregistered.md', '/api/file?path=3rd_Party_LLM_Keys',
                     '/api/file?path=../x', '/api/commit?sha=abcdef1'):
            code, body, _ = self.request(path); self.assertEqual(code, 404, path); self.assertNotIn(b'PRIVATE_SENTINEL', body)
        steps = json.loads(self.request('/api/steps')[1])['steps']
        self.assertEqual(steps, [{'task': 'step', 'title': 'step', 'title_from': 'step-id', 'status': '没有轮次记录', 'deliverables': 3, 'missing': 1, 'changed': 0, 'unknown': 0}])
    def test_html_report_opens_in_place_sandboxed_and_its_relative_links_resolve(self):
        page = '<html><head><title>T0</title></head><body><table><tr><td>row</td></tr></table><a href="step/run-1.html">run</a><script>document.title="RAN"</script></body></html>'
        self.write('.dual-agent/test-reports/index.html', page)
        self.write('.dual-agent/test-reports/step/run-1.html', '<p>run one</p>')
        self.write('.dual-agent/test-reports/other.html', 'PRIVATE_SENTINEL')
        self.write('.dual-agent/test-reports/elsewhere/run-1.html', 'PRIVATE_SENTINEL')
        self.store.deliver('step', ['test-report:.dual-agent/test-reports/index.html'])
        by = {d['ref']: d for d in json.loads(self.request('/api/steps/step')[1])['deliverables']}
        href = by['.dual-agent/test-reports/index.html']['href']
        self.assertEqual(href, '/file/.dual-agent/test-reports/index.html', 'by path, so "step/run-1.html" resolves next to it')
        code, body, headers = self.request(href)
        self.assertEqual((code, body), (200, page.encode()))
        self.assertTrue(headers['Content-Type'].startswith('text/html')); self.assertIsNone(headers['Content-Disposition'])
        csp = headers['Content-Security-Policy']
        self.assertTrue(csp.startswith('sandbox;') and 'allow-' not in csp and "default-src 'none'" in csp, csp)
        code, body, _ = self.request('/file/.dual-agent/test-reports/step/run-1.html')
        self.assertEqual((code, body), (200, b'<p>run one</p>'), "the step's own run page (the run-page rule)")
        self.assertEqual(self.request('/api/file?path=.dual-agent/test-reports/index.html')[2]['Content-Security-Policy'], csp, 'the query form: same policy')
        for path in ('/file/.dual-agent/test-reports/other.html', '/file/.dual-agent/test-reports/elsewhere/run-1.html',
                     '/file/../x', '/file/.dual-agent/test-reports/%2e%2e/%2e%2e/3rd_Party_LLM_Keys', '/file/'):
            code, body, _ = self.request(path); self.assertEqual(code, 404, path); self.assertNotIn(b'PRIVATE_SENTINEL', body)
        self.assertEqual(by and self.request('/api/file?path=.rll/records/step/x.md')[0], 404)

def jl(*rows): return ''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows)
def env_rec(kind, ts, data, project=None, source='signal-audit'):
    return {'v': 1, 'ts': ts, 'source': source, 'project': project, 'step': None, 'round': None, 'kind': kind, 'data': data}
def log_row(cmd, ts, step='S', **kw): return {'cmd': cmd, 'exit_code': 0, 'started_at': ts, 'step': step, 'status': 'green', 'lifecycle': 'terminal', 'outcome': 'passed', **kw}
STEPS = '# Step: S1\n\nStarted: 2026-10-06 09:00:00Z\n\n---\n\n# Step: S2\n\nStarted: 2026-10-06 10:00:00Z\n\n---\n'

class TimelineTests(StoreFixture):
    """B: the CLI's own records, read by cursor into one timeline per step."""
    LOG = '.dual-agent/test-execution-log.jsonl'
    def events(self, **kw): return timeline_events(self.store, **kw)
    def cursor(self, source):
        with self.store.connect() as con:
            return con.execute('SELECT offset,line,state,note,records,malformed FROM cursors WHERE source=?', (source,)).fetchone()
    def sig(self, ts, cwd=None, cmd='node x', member=None, project=None, reason='r'):
        target = {'pid': 7, 'group': bool(member), 'members': [{'pid': 7, 'cmd': member}] if member else []}
        return env_rec('signal', ts, {'sender': {'pid': 1, 'ppid': 0, 'cmd': cmd, 'cwd': cwd or '/elsewhere'},
                                      'target': target, 'signal': 'SIGTERM', 'reason': reason, 'result': 'sent'}, project)

    def test_cursor_reads_only_new_complete_lines(self):
        a, b = log_row('a', '2026-10-06T09:10:00.000Z'), log_row('b', '2026-10-06T09:11:00.000Z')
        c = json.dumps(log_row('c', '2026-10-06T09:12:00.000Z'))
        p = self.write(self.LOG, jl(a, b) + c[:20])  # third line half-written
        self.assertEqual(sync_timeline(self.store), 2)
        offset, line, state, *_ = self.cursor('test-execution-log')
        self.assertEqual((offset, line, state), (len(jl(a, b).encode()), 2, 'read'), 'a half line is not consumed')
        # Rewrite line 1 in place (same length, same inode): a reader that starts over would ingest it.
        raw = p.read_bytes(); first = jl(a).encode(); swapped = first.replace(b'"a"', b'"z"')
        with open(p, 'r+b') as f: f.write(swapped)
        with open(p, 'ab') as f: f.write(c[20:].encode() + b'\n')
        self.assertEqual(sync_timeline(self.store), 1, 'only the completed third line is new')
        cmds = [e['data']['cmd'] for e in self.events(step='S')['events']]
        self.assertEqual(cmds, ['a', 'b', 'c'], 'already-read bytes are not read again')
        self.assertEqual([e['line'] for e in self.events(step='S')['events']], [1, 2, 3])

    def test_truncated_or_replaced_file_is_reread_and_said_so(self):
        rows = [log_row(x, f'2026-10-06T09:1{i}:00.000Z') for i, x in enumerate('abc')]
        p = self.write(self.LOG, jl(*rows)); sync_timeline(self.store)
        with open(p, 'r+') as f: f.truncate(len(jl(rows[0])))  # same inode, smaller
        self.assertEqual(sync_timeline(self.store), 0, 'the surviving line is not duplicated')
        _, _, state, note, *_ = self.cursor('test-execution-log')
        self.assertEqual(state, 'truncated'); self.assertIn('文件变小', note)
        with open(p, 'a') as f: f.write(jl(log_row('d', '2026-10-06T09:20:00.000Z')))
        self.assertEqual(sync_timeline(self.store), 1)
        _, _, state, note, *_ = self.cursor('test-execution-log')
        self.assertEqual(state, 'read'); self.assertIn('文件变小', note, 'the anomaly stays visible after a normal read')
        new = self.root / 'new.jsonl'; new.write_text(jl(log_row('e', '2026-10-06T09:30:00.000Z')))
        os.replace(new, p)
        self.assertEqual(sync_timeline(self.store), 1)
        self.assertIn('被替换', self.cursor('test-execution-log')[3])
        self.assertEqual(sorted(e['data']['cmd'] for e in self.events(step='S')['events']), ['a', 'b', 'c', 'd', 'e'])

    def test_signal_audit_rotation_reads_the_rest_of_dot1_or_says_lost(self):
        root = str(self.root); a = self.audit; a.parent.mkdir(parents=True)
        a.write_text(jl(self.sig('2026-10-06T09:01:00.000Z', cwd=root, reason='A')))
        sync_timeline(self.store)
        with open(a, 'a') as f: f.write(jl(self.sig('2026-10-06T09:02:00.000Z', cwd=root, reason='B')))
        os.replace(a, a.with_name(a.name + '.1'))  # rotated before B was read
        a.write_text(jl(self.sig('2026-10-06T09:03:00.000Z', cwd=root, reason='C')))
        self.assertEqual(sync_timeline(self.store), 2)
        self.assertIn('补读', self.cursor('signal-audit')[3])
        with open(a, 'a') as f: f.write(jl(self.sig('2026-10-06T09:04:00.000Z', cwd=root, reason='D')))
        a.with_name(a.name + '.1').unlink(); os.replace(a, self.root / 'gone.jsonl')  # neither file is ours any more
        a.write_text(jl(self.sig('2026-10-06T09:05:00.000Z', cwd=root, reason='E')))
        sync_timeline(self.store)
        _, _, state, note, *_ = self.cursor('signal-audit')
        self.assertEqual(state, 'rotated-lost'); self.assertIn('可能丢失', note)
        reasons = [e['title'].rsplit('：', 1)[1] for e in self.events()['events'] if e['kind'] == 'signal']
        self.assertEqual(reasons, ['A', 'B', 'C', 'E'], 'D was lost with the rotation — and the source says so')

    def test_signal_audit_kept_only_when_it_names_this_project_by_path(self):
        root = str(self.root); self.audit.parent.mkdir(parents=True)
        self.audit.write_text(jl(
            self.sig('2026-10-06T09:01:00.000Z', cwd=root + '/cli', reason='cwd-inside'),
            self.sig('2026-10-06T09:02:00.000Z', cwd=root + '-other', reason='sibling-prefix'),
            self.sig('2026-10-06T09:03:00.000Z', member=f'bash {root}/.dual-agent/watcher.sh', reason='target-cmd'),
            self.sig('2026-10-06T09:04:00.000Z', cmd=f'node {root}-other/x.js', reason='other-cmd'),
            self.sig('2026-10-06T09:05:00.000Z', project=root, reason='project-field'),
            self.sig('2026-10-06T09:06:00.000Z', reason='unrelated')))
        sync_timeline(self.store)
        reasons = [e['title'].rsplit('：', 1)[1] for e in self.events()['events']]
        self.assertEqual(reasons, ['cwd-inside', 'target-cmd', 'project-field'])
        with self.store.connect() as con:
            self.assertEqual(con.execute("SELECT COUNT(*) FROM timeline WHERE kind='signal'").fetchone()[0], 3,
                             'lines of other projects are not stored at all')

    def test_signal_audit_matches_the_project_under_its_logical_spelling_too(self):
        # Shell writers record $PWD — the path as reached, through symlinks (macOS /tmp is one) —
        # while the tracker knows the physical root. Both spellings are the same project.
        other = tempfile.TemporaryDirectory(); self.addCleanup(other.cleanup)
        alias = Path(other.name) / 'alias'; alias.symlink_to(self.root, target_is_directory=True)
        store = Store(alias); store.env = self.store.env
        self.audit.parent.mkdir(parents=True)
        recs = [self.sig('2026-10-06T09:01:00.000Z', cwd=f'{alias}/cli', reason='cwd-via-symlink'),
                self.sig('2026-10-06T09:02:00.000Z', cmd=f'bash {alias}/.dual-agent/watcher.sh', reason='cmd-via-given-root')]
        if str(self.root).startswith('/private/'):
            recs.append(self.sig('2026-10-06T09:03:00.000Z', member=f"bash {str(self.root)[len('/private'):]}/x.sh", reason='without-private'))
        self.audit.write_text(jl(*recs))
        sync_timeline(store)
        got = [e['title'].rsplit('：', 1)[1] for e in timeline_events(store)['events']]
        self.assertEqual(got, [r['data']['reason'] for r in recs])

    def test_step_filed_by_record_else_by_time_with_the_boundary_going_to_the_next_step(self):
        root = str(self.root); self.write('.dual-agent/history.md', STEPS); self.audit.parent.mkdir(parents=True)
        self.audit.write_text(jl(self.sig('2026-10-06T08:59:59.000Z', cwd=root, reason='before'),
                                 self.sig('2026-10-06T09:30:00.000Z', cwd=root, reason='inside-S1'),
                                 self.sig('2026-10-06T10:00:00.000Z', cwd=root, reason='exactly-S2')))
        self.write(self.LOG, jl(log_row('t', '2026-10-06T10:30:00.000Z', step='S1')))
        sync(self.store)
        by = {(e['data']['cmd'] if e['kind']=='test-run' else e['title'].rsplit('：', 1)[-1]): (e['step'], e['step_basis']) for e in self.events()['events'] if e['kind'] in ('signal', 'test-run')}
        self.assertEqual(by, {'before': (None, 'none'), 'inside-S1': ('S1', 'time'), 'exactly-S2': ('S2', 'time'),
                              't': ('S1', 'record')}, 'a record that names its step keeps it, whatever its time')
        self.assertEqual([e['kind'] for e in self.events(step='S1')['events']], ['step-start', 'signal', 'test-run'])

    def test_malformed_lines_counted_and_absent_sources_listed(self):
        self.write(self.LOG, 'not json\n[1,2]\n' + jl(log_row('ok', '2026-10-06T09:00:00.000Z')))
        sync_timeline(self.store)
        _, _, state, _, records, malformed = self.cursor('test-execution-log')
        self.assertEqual((state, records, malformed), ('read', 1, 2))
        states = {s['source']: s['state'] for s in self.events()['sources']}
        for src in ('signal-audit', 'consensus-events', 'rounds-index', 'gate-runs', 'closeout', 'liveness'):
            self.assertEqual(states[src], 'absent', src)

    def test_gate_and_closeout_only_when_terminal_and_reread_when_rewritten(self):
        g = self.write('.dual-agent/gate-runs/runs/g1.json', json.dumps({'gate_run_id': 'g1', 'lifecycle': 'running', 'step': 'S', 'published_at': '2026-10-06T09:00:00Z'}))
        st = self.write('.dual-agent/harness-results/post-consensus-my-step-3.status', 'running')
        sync_timeline(self.store); self.assertEqual(self.events()['events'], [])
        g.write_text(json.dumps({'gate_run_id': 'g1', 'lifecycle': 'terminal', 'outcome': 'failed', 'step': 'S', 'published_at': '2026-10-06T09:01:00Z', 'source_path': 'p1_gate'}))
        self.write('.dual-agent/harness-results/cascade-my-step-3.json', json.dumps({'overall_passed': True, 'tiers_run': ['unit']}))
        st.write_text('passed')
        sync_timeline(self.store)
        ev = {e['kind']: e for e in self.events()['events']}
        self.assertEqual((ev['gate']['status'], ev['gate']['step']), ('failed', 'S'))
        self.assertEqual((ev['closeout']['status'], ev['closeout']['step'], ev['closeout']['data']['round']), ('passed', 'my-step', 3))
        self.assertEqual(ev['closeout']['data']['cascade']['tiers_run'], ['unit'])
        self.assertEqual(sync_timeline(self.store), 0, 'unchanged files are not read again')

    def test_titles_are_derived_on_read_so_a_wording_change_reaches_stored_events(self):
        self.write('.dual-agent/consensus-events.jsonl', jl({'step': 'S', 'total_rounds': 4, 'narrows_count': 1, 'captured_at': '2026-10-06T09:00:00Z'}))
        sync_timeline(self.store)
        with self.store.connect() as con: con.execute("UPDATE timeline SET title='stale wording'")
        self.assertEqual(self.events()['events'][0]['title'], '双方共识：4 轮，1 次收窄')

    def test_protected_process_category_is_in_title_and_status(self):
        live = self.root / 'liveness'; live.mkdir()
        (live / 'run-1.protected.jsonl').write_text(jl(
            env_rec('protected-gone', '2026-10-06T09:00:00Z', {'pid': 5, 'kind': 'watcher', 'category': 'live'}, source='liveness-observe'),
            env_rec('protected-gone', '2026-10-06T09:00:01Z', {'pid': 6, 'kind': 'watcher', 'category': 'test-owned'}, source='liveness-observe')))
        sync_timeline(self.store)
        got = [(e['status'], e['title']) for e in self.events()['events']]
        self.assertEqual(got, [('live', '活 loop 进程消失：watcher pid 5'), ('test-owned', '测试自己起的进程结束：watcher pid 6')])

    def archive(self, body='full original text', tag='CODE', seat='ralph'):
        rel = f'.dual-agent/rounds/sample/R1-{seat}-{tag}.md'
        self.write(rel, body)
        self.write('.dual-agent/rounds/index.jsonl', jl(env_rec('round', '2026-09-28T13:00:00.500Z',
                   {'seat': seat, 'tag': tag, 'path': rel, 'sha256': digest(body.encode()), 'summary': 's'}, source='submit-ralph') | {'step': 'sample', 'round': 1}))
        return rel
    def test_compacted_round_gets_its_archived_full_text_unless_the_archive_changed(self):
        self.write('.dual-agent/history.md', entry())  # summary only
        rel = self.archive(); sync(self.store)
        e = self.store.snapshot()['events'][0]
        self.assertTrue(e['body_available']); self.assertEqual(e['body'], 'full original text')
        self.assertIn(rel, e['body_source']); self.assertEqual(e['missing'], '')
        self.write(rel, 'edited later')
        e = self.store.snapshot()['events'][0]
        self.assertFalse(e['body_available']); self.assertEqual(e['archive']['state'], 'changed')
        self.assertIn('被改过', e['missing'])
        rounds = [x for x in self.events(step='sample')['events'] if x['kind'] == 'round']
        self.assertEqual(rounds[0]['ref'], rel)

    def test_rounds_and_step_starts_cut_by_compaction_come_from_history_archive(self):
        self.write('.dual-agent/history-archive/history-2026-10-05T20-29-25.md', '# Step: old\n\nStarted: 2026-09-01 08:00:00Z\n\n' + entry(task='old'))
        self.write('.dual-agent/history.md', entry(task='new'))
        sync(self.store)
        self.assertEqual(sorted(e['task'] for e in self.store.snapshot()['events']), ['new', 'old'])
        self.assertEqual([s['step'] for s in self.events()['steps']], ['old'])

    def test_subtask_entry_is_its_own_kind(self):
        self.write('.dual-agent/history.md', f'## [System] [] Round 4 | Step: S\n**Time**: {STAMP}\n**Summary**: [SUBTASK] Completed #1: x\n\n[SUBTASK] Completed #1: x\n')
        sync(self.store)
        self.assertEqual([e['kind'] for e in self.events(step='S')['events']], ['subtask'])

    @unittest.skipUnless(shutil.which('git'), 'git not installed')
    def test_commits_from_git_filed_by_time(self):
        def g(*a): return subprocess.run(['git', '-C', str(self.root), '-c', 'user.email=t@t', '-c', 'user.name=t', *a], check=True, capture_output=True, text=True).stdout.strip()
        g('init', '-q'); self.write('x.txt', 'x'); g('add', 'x.txt'); g('commit', '-q', '-m', 'first change')
        self.write('.dual-agent/history.md', '# Step: S1\n\nStarted: 2000-01-01 00:00:00Z\n')
        sync(self.store)
        c = [e for e in self.events()['events'] if e['kind'] == 'commit']
        self.assertEqual([(e['title'], e['step'], e['step_basis'], e['data']['sha']) for e in c], [('first change', 'S1', 'time', g('rev-parse', 'HEAD'))])

class DocTests(StoreFixture):
    """C: a step's documents — named by its rounds (versions recorded by the CLI at each submission) or
    declared as doc / evaluation / decision — with level, versions and review state."""
    def doc(self, rel, text):
        self.write(rel, text); return digest(text.encode())
    def keep_version(self, text):
        h = digest(text.encode()); self.write(f'.dual-agent/doc-versions/{h}.md', text); return h
    def round(self, seat, tag, rnd, ts, docs, step='S'):
        return {**env_rec('round', ts, {'seat': seat, 'tag': tag, 'path': f'.dual-agent/rounds/{step}/R{rnd}-{seat}-{tag}.md',
                                        'sha256': '0' * 64, 'docs': docs}, source=f'submit-{seat}'), 'step': step, 'round': rnd}
    def ref(self, path, text, vis='repo-private'):
        return {'path': path, 'sha256': digest(text.encode()), 'visibility': vis, 'title': text.split('\n')[0][2:]}
    def states(self, step='S'):
        return {d['path']: d['state'] for d in self.store.step_docs(step)}

    def test_review_states_from_the_versions_rounds_recorded(self):
        v1 = '# 【仓内私有】A\n\nv1\n'; v2 = '# 【仓内私有】A\n\nv2\n'; b = '# B\n'; c = '# C\n'
        for t in (v1, v2, b, c): self.keep_version(t)
        self.doc('docs/a.md', v2); self.doc('docs/b.md', b + 'edited after\n'); self.doc('docs/c.md', c)
        self.write('.dual-agent/rounds/index.jsonl', jl(
            self.round('ralph', 'PLAN', 1, '2026-10-06T09:00:00Z', [self.ref('docs/a.md', v1), self.ref('docs/b.md', b, 'local-only'), self.ref('docs/c.md', c), {'path': 'docs/gone.md', 'missing': True}]),
            self.round('lisa', 'PASS', 1, '2026-10-06T09:10:00Z', [self.ref('docs/a.md', v2), self.ref('docs/b.md', b, 'local-only'), {'path': 'docs/gone.md', 'missing': True}])))
        sync(self.store)
        self.assertEqual(self.states(), {'docs/a.md': 'unchanged', 'docs/b.md': 'changed-after-review',
                                         'docs/c.md': 'unreviewed', 'docs/gone.md': 'missing'},
                         'a: Lisa saw v2 and the file is v2; b changed after her PASS; c only Ralph named; gone is gone')
        a = next(d for d in self.store.step_docs('S') if d['path'] == 'docs/a.md')
        self.assertEqual([v['sha256'] for v in a['versions']], [digest(v1.encode()), digest(v2.encode())])
        self.assertEqual(a['reviewed']['sha256'], digest(v2.encode()))
        self.assertEqual((a['current']['visibility'], a['current']['tagged']), ('repo-private', True))
        self.assertEqual(self.store.doc_version(digest(v1.encode())), v1.encode(), 'the reviewed-at version is retrievable')

    def test_declared_documents_merge_by_path_and_say_when_no_version_was_recorded(self):
        t = '# 【公开】Eval\n'; self.doc('docs/eval.md', t); self.doc('docs/decided.md', '# D\n'); self.keep_version(t)
        self.write('.dual-agent/rounds/index.jsonl', jl(self.round('lisa', 'PASS', 1, '2026-10-06T09:00:00Z', [self.ref('docs/eval.md', t, 'public')])))
        sync(self.store)
        self.store.deliver('S', ['evaluation:docs/eval.md', 'decision:docs/decided.md'])
        docs = {d['path']: d for d in self.store.step_docs('S')}
        self.assertEqual(sorted(docs), ['docs/decided.md', 'docs/eval.md'], 'one row per path, not one per source')
        self.assertEqual((docs['docs/eval.md']['declared'], docs['docs/eval.md']['state']), (['evaluation'], 'unchanged'))
        self.assertEqual((docs['docs/decided.md']['declared'], docs['docs/decided.md']['state']), (['decision'], 'review-version-unrecorded'))
        self.assertIn('docs', self.store.step_deliverables('S'))

    def test_a_doc_version_is_a_timeline_event_once(self):
        t = '# x\n'; self.keep_version(t)
        self.write('.dual-agent/rounds/index.jsonl', jl(self.round('ralph', 'PLAN', 1, '2026-10-06T09:00:00Z', [self.ref('docs/x.md', t)]),
                                                        self.round('lisa', 'PASS', 1, '2026-10-06T09:05:00Z', [self.ref('docs/x.md', t)])))
        sync(self.store)
        ev = [e for e in timeline_events(self.store, step='S')['events'] if e['kind'] == 'doc-version']
        self.assertEqual(len(ev), 1, 'the same version recorded twice is one event: when it first appeared')
        self.assertEqual(ev[0]['status'], '仓内私有'); self.assertIn('docs/x.md', ev[0]['title'])

    def test_doc_version_store_is_checked_on_read(self):
        t = '# x\n'; h = self.keep_version(t)
        with self.assertRaises(ValueError): self.store.doc_version(h)  # no round recorded it yet
        self.write('.dual-agent/rounds/index.jsonl', jl(self.round('ralph', 'PLAN', 1, '2026-10-06T09:00:00Z', [self.ref('docs/x.md', t)])))
        sync(self.store)
        self.assertEqual(self.store.doc_version(h), t.encode())
        self.write(f'.dual-agent/doc-versions/{h}.md', 'tampered')
        with self.assertRaises(ValueError): self.store.doc_version(h)

    def test_round_doc_paths_outside_docs_are_ignored(self):
        self.write('.dual-agent/rounds/index.jsonl', jl(self.round('ralph', 'PLAN', 1, '2026-10-06T09:00:00Z',
                   [{'path': '../etc/passwd', 'sha256': '1' * 64}, {'path': '.dual-agent/user.json', 'sha256': '1' * 64}])))
        sync(self.store)
        self.assertEqual(self.store.step_docs('S'), [])

class ConclusionTests(StoreFixture):
    """D: the record of goals / decisions / conclusions / document states, linked into the tracker."""
    def rec(self, ts, step, rnd, **data):
        return {**env_rec('conclusion', ts, data, source='conclusions-cli'), 'step': step, 'round': rnd}
    def write_record(self, *recs):
        self.write('.rll/conclusions.jsonl', jl(*recs))
    def test_entries_are_timeline_events_in_the_step_they_were_recorded(self):
        self.write('.dual-agent/history.md', STEPS)
        self.write_record(self.rec('2026-10-06T09:10:00Z', 'S1', 2, id='north-star', type='goal', subject='北极星', statement='charter', status='current',
                                   decided_by='user', user_ref='context.md 06:07:33Z'),
                          self.rec('2026-10-06T10:10:00Z', None, None, id='north-star', landed=True))
        sync(self.store)
        ev = [e for e in timeline_events(self.store)['events'] if e['kind'] == 'conclusion']
        self.assertEqual([(e['step'], e['step_basis']) for e in ev], [('S1', 'record'), ('S2', 'time')])
        self.assertEqual(ev[0]['title'], '目标 north-star：北极星（记下：decided_by, statement, status, subject, type, user_ref）')
        self.assertEqual(ev[0]['status'], '当前有效')
    def test_the_docs_view_shows_each_documents_state_and_successor(self):
        t = '# 【仓内私有】old\n'; h = digest(t.encode()); self.write('docs/old.md', t); self.write(f'.dual-agent/doc-versions/{h}.md', t)
        self.write('.dual-agent/rounds/index.jsonl', jl({**env_rec('round', '2026-10-06T09:00:00Z', {'seat': 'ralph', 'tag': 'PLAN', 'path': '.dual-agent/rounds/S/R1-ralph-PLAN.md',
                   'sha256': '0' * 64, 'docs': [{'path': 'docs/old.md', 'sha256': h, 'visibility': 'repo-private'}]}, source='submit-ralph'), 'step': 'S', 'round': 1}))
        self.write_record(self.rec('2026-10-06T09:00:00Z', None, None, id='doc/docs/new', type='doc', doc='docs/new.md', subject='new', statement='s', status='current', decided_by='agents'),
                          self.rec('2026-10-06T09:01:00Z', None, None, id='doc/docs/old', type='doc', doc='docs/old.md', subject='old', statement='s', status='superseded',
                                   superseded_by='doc/docs/new', decided_by='agents'))
        sync(self.store)
        row = self.store.step_docs('S')[0]
        self.assertEqual(row['registry'], {'id': 'doc/docs/old', 'status': 'superseded', 'status_label': '已被取代',
                                           'superseded_by': 'doc/docs/new', 'decided_by': 'agents', 'landed': False})
    def test_the_record_view_folds_links_sources_and_never_turns_agents_into_the_user(self):
        self.write('docs/charter.md', '# charter\n')
        self.write_record(self.rec('2026-10-06T09:00:00Z', 'S', 1, id='north-star', type='goal', subject='北极星', statement='charter', status='current',
                                   decided_by='user', user_ref='context.md 06:07:33Z', sources=['docs/charter.md', 'context.md 06:07:33Z']),
                          self.rec('2026-10-06T09:05:00Z', 'S', 1, id='guess', type='decision', subject='猜的', statement='x', status='pending', decided_by='agents'))
        by = {c['id']: c for c in self.store.conclusions()}
        self.assertEqual(by['north-star']['links'][0], {'ref': 'docs/charter.md', 'href': '/api/file?path=docs/charter.md'})
        self.assertIn('why', by['north-star']['links'][1], 'a context line is not a file the app serves')
        self.assertEqual((by['guess']['decided_by'], by['guess'].get('user_ref')), ('agents', None))
        self.assertTrue(self.store.is_conclusion_source('docs/charter.md'))
        self.assertFalse(self.store.is_conclusion_source('docs/other.md'))

class DocsPublishTests(StoreFixture):
    """G: publish runs and authorizations from .dual-agent/docs-publish/events.jsonl are timeline events."""
    def test_runs_and_authorizations_are_events_with_type_version_and_outcome(self):
        self.write('.dual-agent/history.md', STEPS)
        recs = [
            {**env_rec('docs-publish', '2026-10-06T09:10:00Z', {'outcome': 'unauthorized', 'stage': 'authorize', 'target_type': 'github-pages', 'version': 'abc123def456',
                                                              'reason': 'publish blocked: no recorded authorization for this version'}, source='docs-publish'), 'step': 'S1', 'round': 2},
            {**env_rec('docs-publish-authorization', '2026-10-06T09:11:00Z', {'version': 'abc123def456', 'by': 'alice', 'channel': 'feishu', 'user_ref': 'om_1',
                                                                             'destination': 'git@x:a/b.git (gh-pages)'}, source='docs-publish'), 'step': 'S1', 'round': 2},
            {**env_rec('docs-publish', '2026-10-06T09:12:00Z', {'outcome': 'pushed-unverified', 'target_type': 'github-pages', 'version': 'abc123def456',
                                                              'live': {'checked': True, 'ok': False, 'reason': 'serves version 000, not abc123def456'}}, source='docs-publish'), 'step': 'S1', 'round': 2},
            {**env_rec('docs-publish', '2026-10-06T10:10:00Z', {'outcome': 'verified', 'target_type': 'local', 'version': 'abc123def456',
                                                              'live': {'checked': True, 'ok': True, 'reason': 'dist holds version abc123def456'}}, source='docs-publish')},
            env_rec('something-else', '2026-10-06T09:13:00Z', {}, source='docs-publish'),
        ]
        self.write('.dual-agent/docs-publish/events.jsonl', jl(*recs))
        sync(self.store)
        ev = [e for e in timeline_events(self.store)['events'] if e['kind'] == 'docs-publish']
        self.assertEqual([e['title'] for e in ev], [
            '文档发布 · github-pages · 版本 abc123def456 · 未授权，没发（publish blocked: no recorded authorization for this version）',
            '文档发布授权 · 版本 abc123def456 → git@x:a/b.git (gh-pages)：alice（feishu；出处 om_1）',
            '文档发布 · github-pages · 版本 abc123def456 · 已推送，未核对上线（serves version 000, not abc123def456）',
            '文档发布 · local · 版本 abc123def456 · 本地输出已核对（未上线）（dist holds version abc123def456）'])
        self.assertEqual([e['status'] for e in ev], ['unauthorized', 'authorized', 'pushed-unverified', 'verified'])
        self.assertEqual([(e['step'], e['step_basis']) for e in ev][:1] + [(ev[3]['step'], ev[3]['step_basis'])], [('S1', 'record'), ('S2', 'time')])

class TimelineHttpTests(StoreFixture):
    def setUp(self):
        super().setUp(); self.server = TrackerServer(self.store)
        self.worker = threading.Thread(target=self.server.serve_forever, daemon=True); self.worker.start()
        self.addCleanup(lambda: (self.server.shutdown(), self.server.server_close(), self.worker.join(timeout=3)))
        self.url = f'http://127.0.0.1:{self.server.server_port}'
    def get(self, path):
        try:
            with urllib.request.urlopen(self.url + path) as r: return r.status, r.read()
        except urllib.error.HTTPError as e: return e.code, e.read()
    def test_sync_happens_when_the_page_asks_not_in_the_background(self):
        import tracker
        self.addCleanup(setattr, tracker, 'SYNC_MIN_INTERVAL', tracker.SYNC_MIN_INTERVAL)
        tracker.SYNC_MIN_INTERVAL = 0.0
        self.write('.dual-agent/history.md', entry(task='asked'))
        time.sleep(0.5)
        with self.store.connect() as con:
            self.assertEqual(con.execute('SELECT COUNT(*) FROM observations').fetchone()[0], 0, 'nobody asked: nothing synced')
        self.assertEqual([e['task'] for e in json.loads(self.get('/api/events')[1])['events']], ['asked'])
        tracker.SYNC_MIN_INTERVAL = 3600.0
        self.write('.dual-agent/history.md', entry(task='asked') + entry(task='later'))
        self.assertEqual(len(json.loads(self.get('/api/events')[1])['events']), 1, 'within the interval: answered from the ledger')
        tracker.SYNC_MIN_INTERVAL = 0.0
        self.assertEqual(len(json.loads(self.get('/api/timeline')[1])['events']), 2, 'the timeline request syncs too')

    def test_documents_open_only_when_a_round_recorded_them(self):
        t = '# 【仓内私有】x\n\nbody\n'; h = digest(t.encode())
        self.write('docs/x.md', t); self.write('docs/other.md', 'OTHER'); self.write(f'.dual-agent/doc-versions/{h}.md', t)
        self.write('.dual-agent/rounds/index.jsonl', jl({**env_rec('round', '2026-10-06T09:00:00Z', {'seat': 'lisa', 'tag': 'PASS', 'path': '.dual-agent/rounds/S/R1-lisa-PASS.md', 'sha256': '0' * 64,
                   'docs': [{'path': 'docs/x.md', 'sha256': h, 'visibility': 'repo-private'}]}, source='submit-lisa'), 'step': 'S', 'round': 1}))
        sync(self.store)
        data = json.loads(self.get('/api/steps/S')[1])
        d = data['docs'][0]
        self.assertEqual((d['state'], d['current']['visibility']), ('unchanged', 'repo-private'))
        self.assertEqual(self.get(d['current']['href']), (200, t.encode()))
        self.assertEqual(self.get(d['reviewed']['href']), (200, t.encode()))
        for path in ('/api/file?path=docs/other.md', '/api/doc-version?sha=' + '2' * 64, '/api/doc-version?sha=nothex'):
            self.assertEqual(self.get(path)[0], 404, path)

    def test_timeline_endpoint_filters_by_step_and_opens_only_archived_rounds(self):
        self.write('.dual-agent/history.md', STEPS + entry(task='S1'))
        rel = '.dual-agent/rounds/S1/R1-ralph-CODE.md'; self.write(rel, 'archived body')
        self.write('.dual-agent/rounds/index.jsonl', jl({**env_rec('round', '2026-09-28T13:00:00Z', {'seat': 'ralph', 'tag': 'CODE', 'path': rel, 'sha256': digest(b'archived body')}, source='submit-ralph'), 'step': 'S1', 'round': 1}))
        self.write('.dual-agent/test-execution-log.jsonl', jl(log_row('t1', '2026-10-06T09:30:00Z', step='S1'), log_row('t2', '2026-10-06T10:30:00Z', step='S2')))
        sync(self.store)
        code, body = self.get('/api/timeline?step=S1'); data = json.loads(body)
        self.assertEqual(code, 200)
        self.assertEqual([e['kind'] for e in data['events']], ['round', 'step-start', 'test-run'])
        self.assertEqual([e['ts'] for e in data['events']], sorted(e['ts'] for e in data['events']))
        self.assertEqual(data['counts'], {'round': 1, 'step-start': 1, 'test-run': 1})
        href = data['events'][0]['href']; self.assertEqual(self.get(href), (200, b'archived body'))
        self.write('.dual-agent/rounds/S1/R9-lisa-PASS.md', 'not in the index')
        for path in ('/api/file?path=.dual-agent/rounds/S1/R9-lisa-PASS.md', '/api/timeline?kind=nonsense', '/api/timeline?limit=x'):
            self.assertEqual(self.get(path)[0], 404, path)
        self.assertEqual(json.loads(self.get('/api/timeline?kind=test-run')[1])['shown'], 2)

class ReadabilityTests(StoreFixture):
    """dev-tracker-readability: the docs a step lists are its own (rounds recorded before docs_basis also
    counted what the Context line named); titles a person reads."""
    doc, round, ref = DocTests.doc, DocTests.round, DocTests.ref
    def archive(self, step, name, text): self.write(f'.dual-agent/rounds/{step}/{name}', text)
    def rnd(self, seat, tag, n, ts, docs, step='S', basis=None):
        r = self.round(seat, tag, n, ts, docs, step)
        if basis: r['data']['docs_basis'] = basis
        return r
    def test_old_rounds_list_only_what_the_steps_archives_name_and_say_how_many_were_left_out(self):
        a, b, c = '# A\n', '# B\n', '# C\n'
        for rel, t in (('docs/a.md', a), ('docs/b.md', b), ('docs/c.md', c)): self.doc(rel, t)
        self.archive('S', 'R1-ralph-PLAN.md', '[PLAN] 计划\n\n按 docs/b.md 做\n')
        self.archive('S', 'R1-lisa-PASS.md', '[PASS] ok\n**Context**: 这里提到 docs/c.md 也不算\n')
        ctx = [self.ref('docs/a.md', a), self.ref('docs/b.md', b), self.ref('docs/c.md', c)]
        self.write('.dual-agent/rounds/index.jsonl', jl(self.rnd('ralph', 'PLAN', 1, '2026-10-06T09:00:00Z', [self.ref('docs/b.md', b)]),
                                                        self.rnd('lisa', 'PASS', 1, '2026-10-06T09:10:00Z', ctx)))
        sync(self.store)
        d = self.store.step_deliverables('S')
        self.assertEqual([x['path'] for x in d['docs']], ['docs/b.md'], 'a and c were only in the Context line')
        self.assertEqual(d['docs_note'], '另有 2 份只在提交附带的 Context 里出现，不是这一步提到的，已不计（记录里仍在）')
        self.store.deliver('S', ['decision:docs/a.md'])
        d = self.store.step_deliverables('S')
        self.assertEqual([x['path'] for x in d['docs']], ['docs/a.md', 'docs/b.md'], 'a declared: always listed')
        self.assertIn('另有 1 份', d['docs_note'])
    def test_rounds_with_a_basis_are_shown_as_recorded(self):
        t = '# T\n'; self.doc('docs/t.md', t)   # no archive file at all: nothing to correct, nothing to warn about
        self.write('.dual-agent/rounds/index.jsonl', jl(self.rnd('lisa', 'PASS', 1, '2026-10-07T09:00:00Z', [self.ref('docs/t.md', t)], basis='round-text')))
        sync(self.store)
        d = self.store.step_deliverables('S')
        self.assertEqual(([x['path'] for x in d['docs']], d['docs_note']), (['docs/t.md'], None),
                         'named by the task line, not by an archive: the new record already left Context out')
    def test_no_readable_archive_lists_as_recorded_and_says_it_cannot_tell(self):
        t = '# T\n'; self.doc('docs/t.md', t)
        self.write('.dual-agent/rounds/index.jsonl', jl(self.rnd('lisa', 'PASS', 1, '2026-10-06T09:00:00Z', [self.ref('docs/t.md', t)])))
        sync(self.store)
        d = self.store.step_deliverables('S')
        self.assertEqual([x['path'] for x in d['docs']], ['docs/t.md'])
        self.assertIn('分不出哪些只在提交附带的 Context 里出现', d['docs_note'])
    def test_title_and_status_line(self):
        import tracker
        self.archive('S', 'R1-ralph-PLAN.md', '\n[PLAN] 文档清单只列这一步的\n\n正文\n')
        self.archive('S', 'R2-lisa-PASS.md', '[PASS] ok\n')
        self.write('.dual-agent/rounds/index.jsonl', jl(self.rnd('ralph', 'PLAN', 1, '2026-10-06T09:00:00Z', []),
                                                        self.rnd('lisa', 'PASS', 2, '2026-10-06T09:10:00Z', [])))
        sync(self.store)
        self.assertEqual(self.store.step_meta('S'), {'title': '文档清单只列这一步的', 'title_from': 'round', 'status': '最后一轮 R2 · Lisa [PASS]'})
        self.write('.dual-agent/harness-results/post-consensus-S-1.status', 'failed')
        self.assertEqual(self.store.step_meta('S')['status'], '最后一轮 R2 · Lisa [PASS]', 'a closeout older than the last round is not the status')
        self.write('.dual-agent/harness-results/post-consensus-S-2.status', 'passed\n')
        self.write('.dual-agent/harness-results/post-consensus-S-other-9.status', 'failed')
        self.assertEqual(self.store.step_meta('S')['status'], '已收口通过（R2）', "another step's file (S-other) is not this step's")
        self.assertEqual(Store(self.root).step_meta('S2')['title'], 'S2')
        self.archive('L', 'R1-ralph-PLAN.md', '[PLAN] ' + '长' * 100 + '\n')
        self.write('.dual-agent/rounds/index.jsonl', jl(self.rnd('ralph', 'PLAN', 1, '2026-10-06T09:00:00Z', [], step='L')))
        sync(self.store)
        self.assertEqual(self.store.step_meta('L')['title'], '长' * 80 + '…')
    def test_test_runs_titled_by_the_check_they_ran_never_guessed(self):
        plan = {'parsedAt': '2026-10-06T09:00:00.000Z', 'rows': [
            {'id': 'C1', 'tier': 'unit', 'command': 'node --test a.js', 'oracle': '保存后重载数据还在', 'required': True},
            {'id': 'C2', 'tier': 'unit', 'command': 'node --test b.js', 'oracle': 'x' * 100, 'required': True}]}
        self.write('.dual-agent/auto-tdd-plan-S.json', json.dumps(plan))
        self.write('.dual-agent/step.txt', 'S')
        self.write('.dual-agent/test-execution-log.jsonl', jl(
            log_row('node --test a.js', '2026-10-06T09:05:00Z', verification_input={'runner_name': 'C1'}, plan_hash='old-plan', check_definition={'id':'C1', 'oracle':'保存后重载数据还在', 'plan_hash':'old-plan'}),
            log_row('node impact-tests.mjs --closeout --files b.js', '2026-10-06T09:06:00Z', verification_input={'runner_name': 'C2'}, plan_hash='old-plan', check_definition={'id':'C2', 'oracle':'x'*100, 'plan_hash':'old-plan'}),
            log_row('node --test old.js', '2026-10-06T08:00:00Z', verification_input={'runner_name': 'C1'}),
            log_row('npm test', '2026-10-06T09:07:00Z')))
        long = '[SUBTASK] Completed #1: ' + '任' * 120
        self.write('.dual-agent/history.md', f'## [System] [] Round 4 | Step: S\n**Time**: {STAMP}\n**Summary**: {long}\n\n{long}\n')
        sync(self.store)
        ev = timeline_events(self.store, step='S')['events']
        runs = {e['data']['cmd']: e for e in ev if e['kind'] == 'test-run'}
        self.assertEqual((runs['node --test a.js']['title'], runs['node --test a.js']['subtitle']), ('C1 · 保存后重载数据还在', 'node --test a.js'))
        self.assertEqual(runs['node impact-tests.mjs --closeout --files b.js']['title'], 'C2 · ' + 'x' * 100, 'closeout rewrote the command; the check id still says which row')
        self.assertEqual(runs['node --test old.js']['title'], 'C1 · 当时未记录验证目的与场景', 'ran before this table and not its command')
        self.assertEqual(runs['npm test']['title'], '未关联检查 · 当时未记录验证目的与场景')
        plan['rows'][0]['oracle'] = '新需求：删除记录'
        self.write('.dual-agent/auto-tdd-plan-S.json', json.dumps(plan))
        later = [e for e in timeline_events(self.store, step='S')['events'] if e['kind']=='test-run']
        self.assertTrue(any(e['check']['oracle']=='保存后重载数据还在' for e in later))
        self.assertFalse(any(e['check']['oracle']=='新需求：删除记录' for e in later), 'same command is not a historical oracle identity')
        sub = next(e for e in ev if e['kind'] == 'subtask')
        self.assertEqual((len(sub['title']), sub['title'][-1], sub['full_title']), (81, '…', long), 'cut to 80, the whole text kept')

class TimeNormalisationTests(unittest.TestCase):
    def test_every_time_shape_the_records_use(self):
        for raw in ('2026-10-06T10:02:05.757Z', '2026-10-06 10:02:05.757Z', '2026-10-06T19:02:05.757+09:00', 1791280925757, 1791280925.757):
            self.assertEqual(norm_ts(raw), '2026-10-06T10:02:05.757Z', raw)
        for bad in ('', 'soon', None, True):
            self.assertIsNone(norm_ts(bad))

if __name__=='__main__':unittest.main()
