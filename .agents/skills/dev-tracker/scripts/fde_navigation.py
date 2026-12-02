"""Read only explicitly published, credential-free acceptance navigation. Never read verify-results."""
import json
import re
from datetime import datetime, timezone
from urllib.parse import urlencode
from fde_runtime import read, digest

PREFIX='.dual-agent/acceptance-navigation/'
IDENT=re.compile(r'^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$')

def navigation(root,project=''):
    directory=root/PREFIX
    entries=[];problems=[];groups={};truncated=False
    if not directory.exists():return dict(entries=[],problems=[],truncated=False)
    if directory.is_symlink() or not directory.is_dir():return dict(entries=[],problems=['navigation directory unavailable'],truncated=False)
    # Sorting a bounded directory listing prevents arbitrary recursive discovery.
    import itertools
    paths=list(itertools.islice(directory.iterdir(),501));truncated=len(paths)>500
    for path in sorted(paths[:500]):
        if path.suffix!='.json':continue
        try:
            data=json.loads(read(root,PREFIX+path.name))
            if data.get('schema')!=1 or data.get('project')!=str(root.resolve()):raise ValueError('navigation schema/project mismatch')
            session=data.get('session','')
            if not IDENT.fullmatch(session) or not path.name.startswith(session+'-'):raise ValueError('session mismatch')
            if project and data.get('scope')!=project:continue
            if any(not isinstance(data.get(k),str) or len(data[k])>4000 for k in ('scope','version','environment','observed_at')):raise ValueError('invalid navigation text')
            age=(datetime.now(timezone.utc)-datetime.fromisoformat(data['observed_at'].replace('Z','+00:00'))).total_seconds()
            state=data.get('state')
            if state not in ('advertised','stopped','archived'):raise ValueError('unknown navigation state')
            item={k:data[k] for k in ('session','scope','version','environment','observed_at','state')}
            item['revision']=data.get('revision');item['attempt']=data.get('attempt')
            counts=data.get('counts',{});keys=('total','filled','pass','fail','unknown','skipped','untouched')
            if any(type(counts.get(k)) is not int or counts[k]<0 or counts[k]>200 for k in keys):raise ValueError('invalid published counts')
            item['counts']={k:counts[k] for k in keys} # supplied by AcceptanceStore.view, not recomputed here
            if state=='advertised':
                port=data.get('port')
                if type(port) is not int or not 1<=port<=65535:raise ValueError('invalid local port')
                if 0<=age<=15:item['href']=f'http://127.0.0.1:{port}/acceptance/{session}'
                else:item['state']='stale'
            # No URL field from JSON is ever consumed; archives are fixed-session, hash checked.
            item['archives']=[]
            archives=data.get('archives',[])
            if not isinstance(archives,list) or len(archives)>500:raise ValueError('invalid archives')
            for a in archives:
                ref=a.get('ref','');sha=a.get('sha256','')
                if not ref.startswith(f'docs/acceptance/{session}/') or not re.fullmatch(r'[a-f0-9]{64}',sha):raise ValueError('invalid archive reference')
                view={'ref':ref,'sha256':sha,'state':'unavailable'}
                try:view['state']='available' if digest(read(root,ref))==sha else 'changed'
                except ValueError:pass
                if view['state']=='available':view['href']='/api/fde/archive?'+urlencode(dict(session=session,ref=ref,sha=sha))
                item['archives'].append(view)
            groups.setdefault(session,[]).append(item)
        except (ValueError,TypeError,KeyError,AttributeError) as e:problems.append(path.name+': '+str(e))
    for session,items in groups.items():
        item=max(items,key=lambda x:x['observed_at']).copy()
        # An archive export must not hide a running endpoint; retain latest lifecycle entry separately.
        lifecycle=[x for x in items if x['state']!='archived']
        if lifecycle:
            live=max(lifecycle,key=lambda x:x['observed_at'])
            item['state']=live['state']
            if 'href' in live:item['href']=live['href']
        item['archives']=list({(a['ref'],a['sha256']):a for x in items for a in x['archives']}.values())
        entries.append(item)
    return dict(entries=entries,problems=problems,truncated=truncated)

def archive_file(root,session,ref,sha):
    matches=[a for e in navigation(root)['entries'] if e['session']==session for a in e['archives'] if a['ref']==ref and a['sha256']==sha and a['state']=='available']
    if not matches:raise ValueError('archive unavailable')
    body=read(root,ref)
    if digest(body)!=sha:raise ValueError('archive changed')
    return body
