"""D2: exercise persisted consumer behavior, not text markers."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from tracker import Store
from fde_runtime import Runtime

class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name); self.store = Store(self.root); self.rt = Runtime(self.store)
        self.write('input/standard.md', 'v1: offline reminder needs consent')
    def write(self, ref, data):
        p = self.root/ref; p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(data if isinstance(data,str) else json.dumps(data,ensure_ascii=False)); return ref
    def batch(self, ref='input/b1.json', **kw):
        d = dict(schema=1,producer='staff',producer_version='1.6',environment='demo',project='P',batch_id='b1',
                 collected_at='2026-10-01',exported_at='2026-10-02',completeness='complete',next_cursor='c1',
                 records=[dict(source_record_id='e1',revision='1',session_id='s1',account_id='a',
                    event_time='2026-10-01',business_status='confirmed',capture_status='missing',
                    summary='已完成，采集不足',version='v1',mappings=[dict(task='T1',employee='E1',locator='e1')])])
        d.update(kw); return self.write(ref,d)
    def test_replay_restart_and_mapping_are_not_account_assignment(self):
        ref=self.batch(); a=self.rt.import_file(ref,standard='input/standard.md')
        b=Runtime(Store(self.root)).import_file(ref,standard='input/standard.md')
        self.assertEqual(a['request']['id'],b['request']['id']); self.assertTrue(b['duplicate'])
        q=self.rt.query(project='P'); self.assertEqual(len(q['records']),1)
        self.assertEqual(q['records'][0]['mappings'],[dict(task='T1',employee='E1',locator='e1')])
        d=json.loads((self.root/ref).read_text()); d['batch_id']='b2'
        d['records'].append(dict(source_record_id='e2',revision='1',session_id='s1',account_id='a',mappings=[]))
        self.rt.import_file(self.write('input/b2.json',d))
        self.assertEqual(len(self.rt.query(project='P',task='T1')['records']),1)
        self.assertEqual(self.rt.query(project='P')['unmapped'],1)
    def test_late_revision_conflict_and_failed_cursor_preserve_history(self):
        self.rt.import_file(self.batch())
        d=json.loads((self.root/'input/b1.json').read_text());d.update(batch_id='late',completeness='failed',next_cursor='bad')
        d['records'][0].update(revision='2',capture_status='complete')
        self.rt.import_file(self.write('input/late.json',d))
        d['batch_id']='conflict';d['records'][0]['business_status']='failed'
        self.rt.import_file(self.write('input/conflict.json',d))
        q=self.rt.query(project='P'); self.assertEqual(len(q['records']),3)
        self.assertEqual(sum(r['conflict'] for r in q['records']),2)
        self.assertEqual({r['capture_status'] for r in q['records']},{'missing','complete'})
        self.assertEqual([b['accepted_cursor'] for b in q['batches']],['c1',None,None])
    def test_invalid_late_row_rolls_back_whole_import(self):
        ref=self.batch();d=json.loads((self.root/ref).read_text());d['records'].append({'summary':'bad'})
        self.write(ref,d)
        with self.assertRaises(ValueError):self.rt.import_file(ref)
        self.assertEqual(self.rt.query()['batches'],[])
    def test_revoked_or_changed_sources_do_not_leak_cached_summary(self):
        self.rt.import_file(self.batch());self.rt.revoke('input/b1.json')
        self.assertNotIn('已完成',json.dumps(self.rt.query(),ensure_ascii=False))
        self.assertEqual(self.rt.query()['sources'][0]['state'],'revoked')
        self.rt.import_file(self.batch('input/b2.json',batch_id='b2'))
        self.write('input/b2.json','{}')
        self.assertNotIn('已完成',json.dumps(self.rt.query(),ensure_ascii=False))
        self.assertNotIn('已完成',json.dumps(self.store.snapshot(),ensure_ascii=False))
    def test_relations_rebuild_preserves_notes_and_chinese_search(self):
        note=dict(id='n',task='dev',action='keep',result='kept',validation='none',next='later')
        self.store.note(note)
        self.write('docs/fde/req.md','重复请求仅一单')
        self.write('docs/fde/skill.md','skill v1')
        manifest={'project':'P','objects':[{'id':'R7','kind':'requirement','ref':'docs/fde/req.md','title':'订单去重'},
             {'id':'S1','kind':'skill','ref':'docs/fde/skill.md','title':'订单技能'}],
             'relations':[{'from':'R7','to':'S1','type':'implemented_by','nature':'declared','source':'需求评审'},
                          {'from':'S1','to':'R7','type':'derived_from','nature':'candidate','source':'待核实'}]}
        self.rt.register_file(self.write('input/relations.json',manifest),read_refs=['docs/fde/req.md','docs/fde/skill.md'])
        self.assertEqual(self.rt.query(project='P',q='去重')['objects'][0]['id'],'R7')
        self.assertEqual(len(self.rt.query(project='P',object_id='R7')['relations']),2)
        self.assertTrue(self.rt.query(project='P',object_id='R7')['cycle'])
        self.rt.rebuild(); self.assertEqual(self.store.snapshot()['events'][0]['result'],'kept')
        (self.root/'docs/fde/req.md').unlink()
        q=self.rt.query(project='P');self.assertEqual(next(o for o in q['objects'] if o['id']=='R7')['state'],'unavailable')
        self.assertEqual(next(o for o in q['objects'] if o['id']=='S1')['state'],'available')
    def test_manual_and_import_requests_share_identity_and_completion_is_bound(self):
        a=self.rt.import_file(self.batch(),standard='input/standard.md')['request']
        b=self.rt.request('P','input/standard.md');self.assertEqual(a['id'],b['id'])
        self.assertEqual(b['state'],'pending')
        self.write('.rll/records/result.md','实际分析，原因未知')
        self.rt.complete(a['id'],'.rll/records/result.md')
        self.assertEqual(self.rt.request('P','input/standard.md')['state'],'analyzed')
        self.write('input/standard.md','v2');self.assertNotEqual(a['id'],self.rt.request('P','input/standard.md')['id'])
    def test_paths_are_not_followed_through_symlink_or_parent(self):
        self.batch();(self.root/'input/link.json').symlink_to(self.root/'input/b1.json')
        for ref in ('../secret','input/link.json'):
            with self.assertRaises(ValueError):self.rt.import_file(ref)
    def test_atomic_failure_has_no_partial_observation(self):
        self.batch()
        with patch.object(self.rt,'_project',side_effect=RuntimeError('interrupted')):
            with self.assertRaises(RuntimeError): self.rt.import_file('input/b1.json')
        self.assertEqual(Runtime(Store(self.root)).query()['batches'],[])

    def test_same_batch_at_another_path_does_not_create_analysis(self):
        ref=self.batch(); first=self.rt.import_file(ref,standard='input/standard.md')
        self.write('input/copy.json',(self.root/ref).read_text())
        second=self.rt.import_file('input/copy.json',standard='input/standard.md')
        self.assertEqual(first['request']['id'],second['request']['id'])
        self.assertEqual(len(self.rt.query()['batches']),1)
    def test_relocated_duplicate_restores_readability_without_counting_twice(self):
        ref=self.batch();body=(self.root/ref).read_text();self.rt.import_file(ref)
        (self.root/ref).unlink();self.write('input/relocated.json',body)
        self.rt.import_file('input/relocated.json')
        self.assertEqual(len(self.rt.query()['records']),1)
        self.assertEqual(self.rt.query()['records'][0]['sources'][0]['ref'],'input/relocated.json')
    def test_feedback_revision_invalidates_analysis_and_old_completion(self):
        self.write('input/feedback.md','manual feedback one')
        first=self.rt.import_file(self.batch(),standard='input/standard.md',context=['input/feedback.md'])['request']
        self.write('input/feedback.md','manual feedback two')
        self.assertEqual(self.rt.query()['requests'][0]['state'],'stale')
        self.write('.rll/records/result.md','old analysis')
        with self.assertRaisesRegex(ValueError,'changed'):self.rt.complete(first['id'],'.rll/records/result.md')
        second=self.rt.request('P','input/standard.md',context=['input/feedback.md'])
        self.assertNotEqual(first['id'],second['id'])
    def test_untrusted_registry_readable_is_not_permission(self):
        self.write('private/secret.txt','SECRET_SENTINEL')
        ref=self.write('input/registry.json',{'project':'P','objects':[{'id':'X','ref':'private/secret.txt','readable':True,'title':'hidden title'}]})
        with patch('fde_runtime.read',wraps=__import__('fde_runtime').read) as reader:
            self.rt.register_file(ref)
            self.assertEqual([c.args[1] for c in reader.call_args_list],['input/registry.json'])
        q=self.rt.query(); self.assertEqual(q['objects'][0]['state'],'restricted')
        self.assertNotIn('hidden title',json.dumps(q))
        self.assertNotIn('SECRET_SENTINEL',json.dumps(q))
    def test_multiple_employees_and_sessions_keep_record_scope(self):
        records=[{'source_record_id':'a','revision':'1','session_id':'s1','account_id':'shared','mappings':[{'task':'T1','employee':'E1','locator':'msg1'}]},
                 {'source_record_id':'b','revision':'1','session_id':'s1','account_id':'shared','mappings':[{'task':'T2','employee':'E2','locator':'msg2'}]},
                 {'source_record_id':'c','revision':'1','session_id':'s2','account_id':'shared','mappings':[{'task':'T1','employee':'E1','locator':'msg3'}]}]
        self.rt.import_file(self.batch(records=records))
        self.assertEqual({r['source_record_id'] for r in self.rt.query(task='T1')['records']},{'a','c'})
        self.assertEqual(self.rt.query(task='T2')['records'][0]['mappings'][0]['employee'],'E2')
    def test_empty_partial_batch_is_not_zero_anomaly_verdict(self):
        r=self.rt.import_file(self.batch(records=[],completeness='partial'),standard='input/standard.md')
        self.assertEqual(r['request']['state'],'pending')
        self.assertIsNone(r['request']['evidence']['batches'][0]['accepted_cursor'])
        self.assertNotIn('passed',json.dumps(r))
    def test_revocation_cannot_be_bypassed_by_manual_analysis(self):
        r=self.rt.import_file(self.batch(),standard='input/standard.md')
        self.rt.revoke('input/standard.md')
        with self.assertRaisesRegex(ValueError,'revoked'):self.rt.request('P','input/standard.md')
        self.assertEqual(self.rt.query()['requests'][0]['state'],'stale')
    def test_sqlite_backup_and_projection_rebuild_preserve_observations(self):
        import sqlite3
        self.store.note(dict(id='legacy',task='dev',action='keep',result='original',validation='none',next='later'))
        self.rt.import_file(self.batch())
        backup=self.root/'backup.sqlite3'
        with self.store.connect() as src, sqlite3.connect(backup) as dest:src.backup(dest)
        with self.store.connect() as con:con.execute('DELETE FROM fde_projection')
        self.rt.rebuild()
        with self.store.connect() as con,sqlite3.connect(backup) as old:
            self.assertEqual(con.execute('SELECT * FROM observations').fetchall(),old.execute('SELECT * FROM observations').fetchall())
        self.assertEqual(self.store.snapshot()['events'][0]['result'],'original')
    def test_real_http_query_and_read_enforce_registration_and_revocation(self):
        import threading,urllib.request,urllib.error
        from tracker import TrackerServer
        self.write('docs/fde/req.md','duplicate only once')
        self.rt.register_file(self.write('input/refs.json',{'project':'P','objects':[{'id':'R7','ref':'docs/fde/req.md','title':'dedupe'}]}),['docs/fde/req.md'])
        server=TrackerServer(self.store,0); thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            base='http://127.0.0.1:'+str(server.server_port)
            with urllib.request.urlopen(base+'/api/fde?project=P') as response:q=json.load(response)
            href=q['objects'][0]['href']
            with urllib.request.urlopen(base+href) as response:self.assertEqual(response.read(),b'duplicate only once')
            self.rt.revoke('docs/fde/req.md')
            with self.assertRaises(urllib.error.HTTPError):urllib.request.urlopen(base+href)
            with urllib.request.urlopen(base+'/api/fde?project=P') as response:q=json.load(response)
            self.assertEqual(q['objects'][0]['state'],'revoked');self.assertNotIn('href',q['objects'][0])
        finally:server.shutdown();server.server_close();thread.join(5)

if __name__ == '__main__':unittest.main()
