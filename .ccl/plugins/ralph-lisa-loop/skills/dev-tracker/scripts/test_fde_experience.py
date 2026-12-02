"""D6: wrong-version navigation, credential publication and stale links must fail."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from datetime import datetime, timezone
import unittest
from tracker import Store
from fde_runtime import Runtime, digest
from fde_navigation import navigation, archive_file

class ExperienceTests(unittest.TestCase):
    def setUp(self):
        self.tmp=TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name).resolve();self.rt=Runtime(Store(self.root))
    def write(self,ref,data):
        p=self.root/ref;p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(data if isinstance(data,str) else json.dumps(data));return ref
    def registry(self,project,version,task):
        ref=f'input/{project}-{version}.md';self.write(ref,project+' '+version)
        reg=self.write(f'input/{project}-{version}.json',dict(project=project,objects=[dict(id='R',ref=ref,kind='requirement',version=version,task=task)],relations=[]))
        self.rt.register_file(reg,[ref])
    def test_display_filters_and_history_do_not_change_analysis_identity(self):
        self.registry('P','v1','T');self.registry('P','v2','T');self.registry('Q','v2','OTHER')
        self.write('input/standard.md','known standard')
        before=self.rt.request('P','input/standard.md','T')
        q=self.rt.query(project='P',task='T',version='v2',kind='requirement')
        self.assertEqual([(o['project'],o['version'],o['task']) for o in q['objects']],[('P','v2','T')])
        self.assertEqual(self.rt.query(project='P',version='unknown')['objects'],[])
        self.assertEqual(self.rt.request('P','input/standard.md','T')['id'],before['id'])
        ref=self.write('.rll/records/old/report.md','v1 and v2 compared, not business approval')
        self.rt.complete(before['id'],ref);sha=digest((self.root/ref).read_bytes())
        self.assertIn('href',self.rt.query(project='P')['requests'][0])
        self.write('input/P-v1.json','{}')
        old=self.rt.query(project='P')['requests'][0]
        self.assertEqual(old['state'],'stale');self.assertIn('href',old)
        self.assertIn(b'compared',self.rt.result_file('P',before['id'],sha))
        with self.assertRaises(ValueError):self.rt.result_file('Q',before['id'],sha)
        self.rt.revoke(ref)
        self.assertNotIn('href',self.rt.query(project='P')['requests'][0])
        with self.assertRaises(ValueError):self.rt.result_file('P',before['id'],sha)
    def descriptor(self,**updates):
        d=dict(schema=1,project=str(self.root),session='s1',scope='P',version='v1',environment='local',revision=3,attempt=1,observed_at=datetime.now(timezone.utc).isoformat(),state='advertised',port=12345,counts=dict(total=10,filled=7,pass_=3,fail=1,unknown=2,skipped=1,untouched=3),archives=[])
        d['counts']['pass']=d['counts'].pop('pass_');d.update(updates)
        self.write('.dual-agent/acceptance-navigation/s1-instance.json',d);return d
    def test_navigation_whitelist_no_credential_file_read_and_lifecycle(self):
        self.write('.dual-agent/verify-results/s1.json','THIS MUST NEVER BE READ token binding claim')
        d=self.descriptor(token='SENSITIVE',binding='SENSITIVE',claim='SENSITIVE',url='javascript:alert(1)')
        q=navigation(self.root,'P');e=q['entries'][0]
        self.assertEqual(e['href'],'http://127.0.0.1:12345/acceptance/s1')
        self.assertEqual(e['counts']['filled'],7);self.assertEqual(e['counts']['pass'],3)
        self.assertNotIn('SENSITIVE',json.dumps(q));self.assertEqual(navigation(self.root,'Q')['entries'],[])
        self.descriptor(observed_at='2000-01-01T00:00:00Z');self.assertEqual(navigation(self.root)['entries'][0]['state'],'stale')
        self.assertNotIn('href',navigation(self.root)['entries'][0])
        self.descriptor(state='stopped');self.assertNotIn('href',navigation(self.root)['entries'][0])
        for override in (dict(schema=99),dict(project='/wrong'),dict(session='other'),dict(port=70000)):
            self.descriptor(**override);q=navigation(self.root);self.assertEqual(q['entries'],[]);self.assertTrue(q['problems'])
    def test_registered_archive_hash_session_path_and_symlink(self):
        ref=self.write('docs/acceptance/s1/revision-3.md','original failure retained')
        sha=digest((self.root/ref).read_bytes());self.descriptor(archives=[dict(ref=ref,sha256=sha)])
        self.assertEqual(archive_file(self.root,'s1',ref,sha),b'original failure retained')
        for session,target in [('s2',ref),('s1','../secret'),('s1','.dual-agent/verify-results/s1.json')]:
            with self.assertRaises(ValueError):archive_file(self.root,session,target,sha)
        self.write(ref,'changed');self.assertEqual(navigation(self.root)['entries'][0]['archives'][0]['state'],'changed')
        with self.assertRaises(ValueError):archive_file(self.root,'s1',ref,sha)
        (self.root/ref).unlink();(self.root/ref).symlink_to(self.root/'secret')
        self.assertEqual(navigation(self.root)['entries'][0]['archives'][0]['state'],'unavailable')
    def test_projection_rebuild_leaves_originals_and_old_ledger(self):
        self.registry('P','v1','T')
        self.rt.store.note(dict(id='old',task='old',action='keep',result='keep',validation='fixture',next='later'))
        before=self.rt.store.snapshot()
        with self.rt.store.connect() as c:c.execute('DELETE FROM fde_projection')
        self.assertEqual(self.rt.query()['objects'][0]['version'],'v1')
        self.assertEqual(self.rt.store.snapshot()['events'],before['events'])
        self.assertEqual((self.root/'input/P-v1.md').read_text(),'P v1')

    def test_graph_scripts_require_exact_shipped_viewer_and_inert_json(self):
        from fde_graph import graph_csp
        assets=Path(__file__).resolve().parents[2]/'code-graph-view/scripts'
        template=(assets/'viewer.html').read_text().replace('/* VIEWER_CSS */',(assets/'viewer.css').read_text()).replace('/* VIEWER_JS */',(assets/'viewer.js').read_text())
        body=template.replace('/* GRAPH_DATA */',json.dumps(dict(nodes=[],links=[],meta={},runtime={})))
        policy=graph_csp(body.encode());self.assertIn('sandbox allow-scripts;',policy)
        self.assertIn("script-src 'sha256-",policy);self.assertNotIn('allow-same-origin',policy)
        self.assertIn("default-src 'none'",policy)
        for attack in (body.replace('</body>','<script>alert(1)</script></body>'),body.replace('/* Shared graph algorithms:', '/* changed code:'),template.replace('/* GRAPH_DATA */','{"nodes":[],"links":[],"meta":"</script><script>alert(1)</script>"}'),'<script>alert(1)</script>'):
            self.assertIsNone(graph_csp(attack.encode()))
