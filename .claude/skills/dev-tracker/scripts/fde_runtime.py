"""Bounded FDE consumer. Explicit files only; no collection, models or business actions.

Observations reuse tracker storage; fde_projection is disposable. Never delete ledger.
The caller supplies authorized, minimized files. Embedded paths are not read grants.
"""
from __future__ import annotations
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
from urllib.parse import quote

LIMIT = 8 * 1024 * 1024
MAX_ROWS = 2000

def encoded(x): return json.dumps(x, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
def digest(x): return hashlib.sha256(x if isinstance(x,bytes) else x.encode()).hexdigest()
def text(x, default='unknown'):
    if x is None: return default
    if not isinstance(x,str) or len(x)>4000: raise ValueError('expected bounded text')
    return x

def read(root, ref):
    """Project-relative, explicit, bounded regular file. No symlink/path traversal."""
    if not isinstance(ref,str) or not ref or '\\' in ref or '\0' in ref: raise ValueError('invalid file reference')
    p=PurePosixPath(ref)
    if p.is_absolute() or any(s in ('.','..') for s in p.parts) or p.as_posix()!=ref: raise ValueError('project-relative canonical path required')
    target=root
    for part in p.parts:
        target=target/part
        if target.is_symlink(): raise ValueError('symlink source not permitted')
    try:
        fd=os.open(target,os.O_RDONLY|getattr(os,'O_NOFOLLOW',0))
        try:
            stat=os.fstat(fd)
            import stat as mode
            if not mode.S_ISREG(stat.st_mode) or stat.st_size>LIMIT: raise ValueError('source unavailable or too large')
            # Parent swaps must not redirect the opened descriptor outside this project.
            if not target.resolve().is_relative_to(root.resolve()) or (target.stat().st_dev,target.stat().st_ino)!=(stat.st_dev,stat.st_ino): raise ValueError('source changed')
            with os.fdopen(fd,'rb',closefd=False) as f: body=f.read(LIMIT+1)
            if len(body)>LIMIT: raise ValueError('source too large')
            return body
        finally:os.close(fd)
    except OSError as e: raise ValueError('source unavailable') from e

def rows(data,key):
    v=data.get(key,[])
    if not isinstance(v,list) or len(v)>MAX_ROWS or any(not isinstance(x,dict) for x in v): raise ValueError('invalid bounded '+key)
    return v

class Runtime:
    def __init__(self,store):
        self.store=store;self.root=store.root
        with store.connect() as con:
            con.execute('CREATE TABLE IF NOT EXISTS fde_projection (id TEXT PRIMARY KEY, data TEXT NOT NULL)')
    def _save(self,logical,data):
        # Same immutable identity as Store.record; projection and observation commit together.
        from tracker import encoded as ledger_encoded, digest as ledger_digest, now
        body=ledger_encoded({'kind':'fde',**data}); source='fde-runtime'
        oid=ledger_digest(logical+'\n'+source+'\n'+body)
        with self.store.lock,self.store.connect() as con:
            cur=con.execute('INSERT OR IGNORE INTO observations VALUES (?,?,?,?,?)',(oid,logical,now(),source,body))
            self._project(con,oid,body)
            fresh=cur.rowcount==1
        return oid,fresh
    def _project(self,con,oid,body):
        con.execute('INSERT OR REPLACE INTO fde_projection VALUES (?,?)',(oid,body))
    def rebuild(self):
        with self.store.lock,self.store.connect() as con:
            con.execute('DELETE FROM fde_projection')
            for oid,body in con.execute("SELECT id,data FROM observations WHERE source='fde-runtime' ORDER BY rowid").fetchall():
                self._project(con,oid,body)
        return {'rebuilt':True,'ledger_preserved':True}
    def _all(self):
        # Repair only this projection if absent/incomplete. Source observations are authoritative.
        with self.store.connect() as con:
            source=con.execute("SELECT count(*) FROM observations WHERE source='fde-runtime'").fetchone()[0]
            count=con.execute('SELECT count(*) FROM fde_projection').fetchone()[0]
        if source!=count:self.rebuild()
        with self.store.connect() as con:
            return [(oid,json.loads(raw)) for oid,raw in con.execute('SELECT id,data FROM fde_projection ORDER BY rowid')]
    def _source(self,ref):
        if any(d['op']=='revoke' and d['ref']==ref for _,d in self._all()): raise ValueError('source access revoked')
        body=read(self.root,ref)
        return body,{'ref':ref,'sha256':digest(body)}
    def _state(self,source,revoked):
        if source['ref'] in revoked:return 'revoked'
        try:return 'available' if digest(read(self.root,source['ref']))==source['sha256'] else 'changed'
        except ValueError:return 'unavailable'
    def revoke(self,ref):
        # No dereference required to revoke a missing resource. Reimport does not restore access.
        oid,_=self._save('fde-revoke:'+ref,{'op':'revoke','ref':text(ref)})
        return {'id':oid,'ref':ref,'state':'revoked'}
    def observe_file(self,ref,standard=None,batch=None,context=()):
        """Consume an explicitly authorized event; never execute it or follow embedded paths."""
        body,source=self._source(ref); raw=json.loads(body)
        if not isinstance(raw,dict) or raw.get('schema')!=1:raise ValueError('unsupported observation schema')
        required=('producer','project','environment','event_id','revision','operation_id','kind')
        if any(not isinstance(raw.get(k),str) or not raw[k].strip() for k in required):raise ValueError('observation identity incomplete')
        event={k:text(raw.get(k)) for k in (*required,'target_version','observed_version','health','outcome','event_time','observed_at','task','summary')}
        if event['kind'] not in ('deployment','recovery','schedule'):raise ValueError('unsupported observation kind')
        if event['outcome'] not in ('succeeded','failed','unknown','pending','stopped'):raise ValueError('invalid observation outcome')
        if event['health'] not in ('healthy','unhealthy','unknown','not-checked'):raise ValueError('invalid observed health')
        key=digest(encoded([event[k] for k in ('producer','project','environment','event_id','revision')]))
        variant=digest(encoded(raw))
        # Validate caller-selected dependencies before mutation; event paths grant no read authority.
        if standard:self._source(standard)
        for extra in context:self._source(extra)
        if batch:
            b=json.loads(self._source(batch)[0])
            if not isinstance(b,dict) or any(b.get(k)!=event[k] for k in ('project','environment')):raise ValueError('batch project/environment mismatch')
        revoked={d['ref'] for _,d in self._all() if d['op']=='revoke'}
        old=next(((oid,d) for oid,d in self._all() if d['op']=='observation' and d['key']==key and d['variant']==variant and self._state(d['source'],revoked)=='available'),None)
        if old:oid=old[0];fresh=False
        else:oid,fresh=self._save('fde-observation:'+key,{'op':'observation','key':key,'variant':variant,'event':event,'source':source})
        # Keep both conflicting observations. No automatic continuation from ambiguous evidence.
        conflict=len({d['variant'] for _,d in self._all() if d['op']=='observation' and d['key']==key})>1
        result={'id':oid,'duplicate':not fresh,'state':'conflict' if conflict else 'recorded','event':event,
                'meaning':'reported observation, not verified deployment, authorization or business acceptance'}
        if conflict:return result
        if batch:self.import_file(batch)
        if standard:result['request']=self.request(event['project'],standard,trigger=event['kind'],context=context)
        else:result['analysis_state']='needs-standard'
        return result
    def import_file(self,ref,standard=None,context=()):
        body,source=self._source(ref);d=json.loads(body)
        if not isinstance(d,dict) or d.get('schema')!=1:raise ValueError('unsupported batch schema; map actual producer fields explicitly')
        for k in ('producer','environment','project','batch_id'):
            if not d.get(k):raise ValueError('missing '+k)
        envelope={k:text(d.get(k)) for k in ('producer','producer_version','environment','project','batch_id','collected_at','exported_at','completeness')}
        if envelope['completeness'] not in ('complete','partial','failed','unknown'):raise ValueError('invalid completeness')
        envelope['next_cursor']=text(d.get('next_cursor'),None)
        # Read authorized standard before mutation. A bad standard must not leave a half import.
        if standard: self._source(standard)
        for extra in context: self._source(extra)
        normalized=[]
        for r in rows(d,'records'):
            if not r.get('source_record_id'):raise ValueError('record lacks source_record_id')
            n={k:text(r.get(k)) for k in ('source_record_id','revision','session_id','account_id','event_time','observed_at',
                   'business_status','capture_status','version','summary','evidence_ref','confirmation_ref')}
            n['mappings']=[]
            for m in rows(r,'mappings'):
                if not all(m.get(k) for k in ('task','employee','locator')):raise ValueError('mapping requires task, employee and record locator')
                n['mappings'].append({k:text(m[k]) for k in ('task','employee','locator')})
            n['key']=digest(encoded([envelope['producer'],envelope['environment'],n['source_record_id'],n['revision']]))
            n['variant']=digest(encoded(n));normalized.append(n)
        data={'op':'batch','source':source,'envelope':envelope,'records':normalized}
        existing=next(((oid,d) for oid,d in self._all() if d['op']=='batch' and d['source']['sha256']==source['sha256'] and self._state(d['source'],{x['ref'] for _,x in self._all() if x['op']=='revoke'})=='available'),None)
        if existing:
            result={'id':existing[0],'duplicate':True,'records':len(normalized),'analysis_state':'pending' if standard else 'needs-standard'}
            if standard: result['request']=self.request(envelope['project'],standard,trigger='import',context=context)
            return result
        oid,fresh=self._save('fde-batch:'+source['sha256'],data)
        # Same analysis builder used by manual requests. No model execution claimed here.
        result={'id':oid,'duplicate':not fresh,'records':len(normalized),'analysis_state':'pending'}
        if standard:result['request']=self.request(envelope['project'],standard,trigger='import',context=context)
        else:result['analysis_state']='needs-standard'
        return result
    def register_file(self,ref,read_refs=()):
        body,source=self._source(ref);d=json.loads(body)
        project=text(d.get('project')); objects=[];relations=[]
        for o in rows(d,'objects'):
            if not o.get('id') or not o.get('ref'):raise ValueError('object requires stable id and source reference')
            item={k:text(o.get(k)) for k in ('id','kind','ref','title','version','lifecycle','task')}
            # File contents cannot grant access. Only explicit caller --read-ref permits dereference.
            item['readable']=o['ref'] in read_refs
            item['tags']=[text(t) for t in o.get('tags',[])][:100]
            if item['readable']:
                try:item['sha256']=self._source(item['ref'])[1]['sha256']
                except ValueError:item['sha256']=None
            else:item['sha256']=None
            objects.append(item)
        for r in rows(d,'relations'):
            if not all(r.get(k) for k in ('from','to','type','nature','source')):raise ValueError('relation requires endpoints, type, nature and provenance')
            item={k:text(r.get(k)) for k in ('from','to','type','nature','source','from_revision','to_revision','registered_by','time')}
            if item['nature'] not in ('declared','observed','candidate'):raise ValueError('invalid relation nature')
            # Endpoints in this registration bind to their actual digest, not a later PASS.
            for side in ('from','to'):
                obj=next((o for o in objects if o['id']==item[side]),None)
                if obj:item[side+'_sha256']=obj.get('sha256')
            relations.append(item)
        oid,fresh=self._save('fde-registry:'+source['sha256'],{'op':'registry','source':source,'project':project,'objects':objects,'relations':relations})
        return {'id':oid,'duplicate':not fresh}
    def query(self,project='',q='',task='',object_id='',depth=2,limit=200,version='',kind=''):
        limit=max(1,min(int(limit),500));depth=max(0,min(int(depth),5))
        all_=self._all();revoked={d['ref'] for _,d in all_ if d['op']=='revoke'}
        sources=[];batches=[];objects=[];relations=[];variants={};requests=[];observations=[]
        for oid,d in all_:
            op=d['op']
            if op=='observation':
                if project and d['event']['project']!=project:continue
                if task and d['event']['task'] not in (task,'unknown'):continue
                state=self._state(d['source'],revoked)
                sources.append({**d['source'],'state':state,'project':d['event']['project'],'id':oid})
                conflict=len({x['variant'] for _,x in all_ if x['op']=='observation' and x['key']==d['key']})>1
                item={'id':oid,'source':d['source'],'state':state,'conflict':conflict}
                if state=='available':item['event']=d['event']
                observations.append(item)
                continue
            if op not in ('batch','registry'):continue
            p=d['envelope']['project'] if op=='batch' else d['project']
            if project and p!=project:continue
            state=self._state(d['source'],revoked)
            sources.append({**d['source'],'state':state,'project':p,'id':oid})
            if state!='available':continue
            if op=='batch':
                b={**d['envelope'],'source':d['source'],'id':oid}
                b['accepted_cursor']=b['next_cursor'] if b['completeness']=='complete' else None
                batches.append(b)
                for r in d['records']:
                    key=(r['key'],r['variant'],p)
                    v=variants.setdefault(key,{**r,'project':p,'producer':b['producer'],'environment':b['environment'],'sources':[]})
                    v['sources'].append(d['source'])
            else:
                for o in d['objects']:
                    state='restricted' if not o['readable'] else self._state({'ref':o['ref'],'sha256':o['sha256']},revoked)
                    visible={**o,'project':p,'state':state,'registry':d['source']}
                    if state!='available':
                        visible={k:visible.get(k,'unknown') for k in ('id','ref','kind','project','state','registry','version','task')}
                    else: visible['href']='/api/fde/file?project='+quote(p)+'&id='+quote(o['id'])+'&sha='+o['sha256']
                    objects.append(visible)
                relations.extend({**r,'project':p,'registry':d['source']} for r in d['relations'])
        counts={}
        for r in variants.values():counts[(r['project'],r['key'])]=counts.get((r['project'],r['key']),0)+1
        records=[{**r,'conflict':counts[(r['project'],r['key'])]>1} for r in variants.values()]
        if task:
            records=[r for r in records if any(m['task']==task for m in r['mappings'])]
        if version:
            records=[r for r in records if r['version']==version]
            observations=[o for o in observations if o.get('event',{}).get('observed_version','unknown')==version]
        # Relations remain explicit; unavailable endpoint is never hidden as a successful link.
        for r in relations:
            endpoints=[o for o in objects if o['project']==r['project'] and o['id'] in (r['from'],r['to'])]
            r['state']='available' if len({o['id'] for o in endpoints})==len({r['from'],r['to']}) and all(o['state']=='available' for o in endpoints) else 'unresolved'
        visited={object_id} if object_id else set();front=set(visited);cycle=False;truncated=False
        if object_id:
            selected=[]
            for _ in range(depth):
                new=set()
                for r in relations:
                    if r['from'] in front or r['to'] in front:
                        if r not in selected:
                            selected.append(r)
                        new.update((r['from'],r['to']))
                new-=visited;visited|=new;front=new
                if len(visited)>limit:truncated=True;break
            if any((r['from'] in visited or r['to'] in visited) and r not in selected for r in relations):truncated=True
            relations=selected;objects=[o for o in objects if o['id'] in visited]
        # Kahn's algorithm on the returned directed edges. Breadth-first discovery cannot
        # detect opposite edges first encountered in the same frontier (R7->S1->R7).
        degree={}; outgoing={}
        for edge in relations[:limit]:
            a=(edge['project'],edge['from']);b=(edge['project'],edge['to'])
            degree.setdefault(a,0);degree[b]=degree.get(b,0)+1
            outgoing.setdefault(a,[]).append(b)
        ready=[node for node,n in degree.items() if n==0];removed=0
        while ready:
            node=ready.pop();removed+=1
            for target in outgoing.get(node,[]):
                degree[target]-=1
                if degree[target]==0:ready.append(target)
        cycle=removed<len(degree)
        if q:
            needle=q.casefold()
            objects=[o for o in objects if needle in encoded(o).casefold()]
            records=[r for r in records if needle in encoded(r).casefold()]
        if task:objects=[o for o in objects if o.get('task','unknown')==task]
        if version:objects=[o for o in objects if o['version']==version]
        if kind:objects=[o for o in objects if o['kind']==kind]
        if task or version or kind or q:
            selected={(o['project'],o['id']) for o in objects}
            relations=[r for r in relations if (r['project'],r['from']) in selected or (r['project'],r['to']) in selected]
        for oid,d in all_:
            if d['op']!='request' or project and d['project']!=project or task and d.get('task')!=task:continue
            active=all(self._state(s,revoked)=='available' for s in d['sources'])
            completed=[x for _,x in all_ if x['op']=='result' and x['request_id']==oid]
            state='stale' if not active else 'pending'
            result=completed[-1]['source'] if completed else None
            result_state=self._state(result,revoked) if result else 'absent'
            if active and result:state='analyzed' if result_state=='available' else 'result-unavailable'
            item={'id':oid,'project':d['project'],'task':d.get('task',''),'state':state,'result':result,'result_state':result_state,'trigger':d['trigger']}
            if result_state=='available':item['href']='/api/fde/result?project='+quote(d['project'])+'&id='+oid+'&sha='+result['sha256']
            requests.append(item)
        unmapped=sum(not r['mappings'] for r in records)
        totals={'objects':len(objects),'relations':len(relations),'records':len(records),'batches':len(batches),'observations':len(observations)}
        return dict(sources=sources[:limit],batches=batches[:limit],objects=objects[:limit],relations=relations[:limit],records=records[:limit],observations=observations[:limit],requests=requests[:limit],unmapped=unmapped,totals=totals,cycle=cycle,truncated=truncated or len(sources)>limit or any(n>limit for n in totals.values()))
    def request(self,project,standard,task='',trigger='manual',context=()):
        _,std=self._source(standard)
        data=self.query(project=project,task=task,limit=500)
        if data['truncated']:raise ValueError('analysis scope too large; narrow task/project')
        sources=sorted([s for s in data['sources'] if s['state']=='available'],key=lambda s:(s['ref'],s['sha256']))
        extras=[self._source(ref)[1] for ref in sorted(set(context))]
        source_refs=[{'ref':s['ref'],'sha256':s['sha256']} for s in sources]+[std]+extras
        # Trigger deliberately excluded: both entry points share a revision-bound analysis identity.
        basis={'project':project,'task':task,'sources':source_refs,'standard':std,'context':sorted(set(context))}
        logical='fde-analysis:'+digest(encoded(basis))
        existing=next(((oid,d) for oid,d in self._all() if d['op']=='request' and d['basis']==basis),None)
        if existing:oid=existing[0]
        else:oid,_=self._save(logical,{'op':'request',**basis,'basis':basis,'trigger':trigger})
        state=next(r['state'] for r in self.query(project=project,limit=500)['requests'] if r['id']==oid)
        return {'id':oid,'state':state,'standard':std,'scope':{'project':project,'task':task},'evidence':data,
                'instruction':'Use fde-runtime-improvement; record actual analysis with fde-complete. Pending is not analyzed.'}
    def complete(self,request_id,ref):
        d=next((d for oid,d in self._all() if oid==request_id and d['op']=='request'),None)
        if d is None:raise ValueError('unknown analysis request')
        current=self.request(d['project'],d['standard']['ref'],d['task'],context=d.get('context',()))
        if current['id']!=request_id or current['state']=='stale':raise ValueError('analysis inputs changed; preserve old result separately and request current analysis')
        if not ref.startswith('.rll/records/'):raise ValueError('analysis report belongs under .rll/records/')
        _,source=self._source(ref)
        previous=[x for _,x in self._all() if x['op']=='result' and x['request_id']==request_id]
        if previous and previous[-1]['source']!=source:raise ValueError('result already recorded; preserve existing result, use a revised analysis scope')
        oid,_=self._save('fde-result:'+request_id,{'op':'result','request_id':request_id,'source':source})
        return {'id':oid,'request_id':request_id,'state':'analyzed','meaning':'analysis recorded; not business acceptance or deployment approval'}
    def file(self,project,object_id,sha):
        matches=[o for o in self.query(project=project,object_id=object_id,depth=0,limit=500)['objects']
                 if o['id']==object_id and o['state']=='available' and o.get('sha256')==sha]
        if not matches:raise ValueError('object unavailable')
        body=read(self.root,matches[0]['ref'])
        if digest(body)!=sha:raise ValueError('object changed')
        return body

    def result_file(self,project,request_id,sha):
        # Old analysis remains readable as history, never relabelled current.
        all_=self._all(); revoked={d['ref'] for _,d in all_ if d['op']=='revoke'}
        if not any(oid==request_id and d['op']=='request' and d['project']==project for oid,d in all_):raise ValueError('analysis unavailable')
        source=next((d['source'] for _,d in all_ if d['op']=='result' and d['request_id']==request_id and d['source']['sha256']==sha),None)
        if not source or self._state(source,revoked)!='available':raise ValueError('analysis result unavailable')
        body=read(self.root,source['ref'])
        if digest(body)!=sha:raise ValueError('analysis result changed')
        return body
