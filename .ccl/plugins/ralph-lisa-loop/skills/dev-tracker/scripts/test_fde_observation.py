"""D5: reject replayed execution, lost provenance, hidden conflicts and ungranted reads."""
import json
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch
import test_fde_runtime as fixtures
from tracker import Store
from fde_runtime import Runtime

# Reuse only the fixture helpers, not inherited test methods.
class ObservationTests(__import__('unittest').TestCase):
    setUp=fixtures.RuntimeTests.setUp
    write=fixtures.RuntimeTests.write
    batch=fixtures.RuntimeTests.batch
    def event(self,ref='input/event.json',**kw):
        d=dict(schema=1,producer='margay',project='P',environment='demo',event_id='e1',revision='1',operation_id='op1',kind='deployment',target_version='v2',observed_version='v2',health='healthy',outcome='succeeded',event_time='2026-10-09T00:00:00Z',observed_at='2026-10-09T00:00:01Z',summary='installed sample')
        d.update(kw);return self.write(ref,d)
    def test_actual_cli_restart_duplicate_and_manual_share_analysis(self):
        self.event();self.batch();script=Path(__file__).with_name('tracker.py')
        args=[sys.executable,str(script),'--root',str(self.root),'fde-observe','--file','input/event.json','--standard','input/standard.md','--batch','input/b1.json']
        a=json.loads(subprocess.check_output(args,text=True));self.assertEqual(a['request']['state'],'pending')
        self.write('.rll/records/a.md','actual report')
        self.rt.complete(a['request']['id'],'.rll/records/a.md')
        b=json.loads(subprocess.check_output(args,text=True));self.assertTrue(b['duplicate']);self.assertEqual(b['request']['state'],'analyzed')
        self.assertEqual(a['request']['id'],b['request']['id'])
        self.assertEqual(self.rt.request('P','input/standard.md')['id'],a['request']['id'])
        self.assertEqual(len(self.rt.query()['observations']),1)
        self.assertEqual(len(self.rt.query()['records']),1)
    def test_operation_version_health_bound_and_source_edit_invalidates(self):
        a=self.rt.observe_file(self.event(),standard='input/standard.md')['request']
        obs=a['evidence']['observations'][0]
        self.assertEqual((obs['event']['operation_id'],obs['event']['observed_version'],obs['event']['health']),('op1','v2','healthy'))
        request=next(d for oid,d in self.rt._all() if oid==a['id'])
        self.assertIn(obs['source'],request['basis']['sources'])
        self.event(observed_version='v1',health='unhealthy')
        self.assertEqual(self.rt.query()['requests'][0]['state'],'stale')
        self.write('.rll/records/a.md','old')
        with self.assertRaisesRegex(ValueError,'changed'):self.rt.complete(a['id'],'.rll/records/a.md')
    def test_conflict_preserves_both_blocks_automatic_analysis_even_after_restart(self):
        self.rt.observe_file(self.event(),standard='input/standard.md')
        b=self.rt.observe_file(self.event('input/conflict.json',health='unhealthy'),standard='input/standard.md')
        self.assertEqual(b['state'],'conflict');self.assertNotIn('request',b)
        self.assertEqual({o['event']['health'] for o in self.rt.query()['observations']},{'healthy','unhealthy'})
        self.assertTrue(all(o['conflict'] for o in self.rt.query()['observations']))
        c=Runtime(Store(self.root)).observe_file('input/event.json',standard='input/standard.md')
        self.assertEqual(c['state'],'conflict');self.assertEqual(len(self.rt.query()['requests']),1)
    def test_late_unknown_is_not_current_success_or_authorization(self):
        self.rt.observe_file(self.event(outcome='failed',health='unhealthy'))
        self.rt.observe_file(self.event('input/late.json',event_id='old',operation_id='old-op',observed_version='v1',outcome='unknown',health='unknown',event_time='2026-10-08T00:00:00Z'))
        rows=self.rt.query()['observations'];self.assertEqual(len(rows),2)
        self.assertEqual(rows[0]['event']['outcome'],'failed');self.assertEqual(rows[1]['event']['operation_id'],'old-op')
        self.rt.rebuild();self.assertEqual(self.rt.query()['observations'],rows)
    def test_embedded_paths_and_commands_never_execute_or_read(self):
        self.write('private/secret.txt','FORBIDDEN')
        self.event(batch='private/secret.txt',command='touch hacked.txt',authorization='approved')
        import fde_runtime
        with patch('fde_runtime.read',wraps=fde_runtime.read) as reader:
            self.rt.observe_file('input/event.json',standard='input/standard.md')
            self.assertNotIn('private/secret.txt',[c.args[1] for c in reader.call_args_list])
        self.assertFalse((self.root/'hacked.txt').exists())
        self.rt.revoke('input/event.json');self.assertNotIn('installed sample',json.dumps(self.rt.query()))
        with self.assertRaisesRegex(ValueError,'revoked'):self.rt.observe_file('input/event.json')
        self.assertEqual(self.rt.query()['requests'][0]['state'],'stale')
    def test_validation_before_write_and_cross_project_batch_not_imported(self):
        self.event();self.batch(project='other')
        with self.assertRaisesRegex(ValueError,'mismatch'):self.rt.observe_file('input/event.json',batch='input/b1.json')
        self.assertEqual(self.rt.query()['observations'],[]);self.assertEqual(self.rt.query()['batches'],[])
        with self.assertRaises(ValueError):self.rt.observe_file(self.event(operation_id=''))
        self.assertEqual(self.rt.query()['observations'],[])
    def test_duplicate_relocated_file_and_independent_project_do_not_collide(self):
        a=self.rt.observe_file(self.event(),standard='input/standard.md')
        self.write('input/copy.json',(self.root/'input/event.json').read_text())
        b=self.rt.observe_file('input/copy.json',standard='input/standard.md')
        self.assertEqual(a['request']['id'],b['request']['id']);self.assertTrue(b['duplicate'])
        self.rt.observe_file(self.event('input/other.json',project='Q',health='unhealthy'))
        self.assertEqual(len(self.rt.query(project='P')['observations']),1)
        self.assertFalse(self.rt.query(project='Q')['observations'][0]['conflict'])
    def test_failed_projection_write_is_atomic_and_recoverable(self):
        self.event()
        with patch.object(self.rt,'_project',side_effect=RuntimeError('interrupted')):
            with self.assertRaises(RuntimeError):self.rt.observe_file('input/event.json')
        rt=Runtime(Store(self.root));self.assertEqual(rt.query()['observations'],[])
        self.assertEqual(rt.observe_file('input/event.json')['state'],'recorded')
