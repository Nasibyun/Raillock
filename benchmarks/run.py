"""Run against the local RailLock API only. Results contain no credentials."""
import json, time, sys, uuid, urllib.request, pathlib
out = pathlib.Path(__file__).parent / 'results'
out.mkdir(exist_ok=True)
token = ''
def api(path, data=None):
    req=urllib.request.Request('http://127.0.0.1:8080/api/v1/'+path, None if data is None else json.dumps(data).encode(),
        {'Authorization':'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':str(uuid.uuid4())})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.load(r)
def run(name, **cfg):
    s=api('simulations',cfg)
    while True:
        r=api('simulations/'+str(s['id']))
        if r['status'] not in ('queued','running','stopping'):break
        time.sleep(.25)
    assert r['status']=='complete',r['status']
    a=r['report']
    print(name, *(str(k)+'='+str(round(a.get(k,-1),2)) for k in ['completed','successful','rejected','active','conflicts','exhausted','errors','rps','p95','violations']),flush=True)
    (out/(name+'.json')).write_text(json.dumps(r,indent=2)+'\n')
    assert a['violations']==a['errors']==0 and a['completed']==cfg['attempts']
    return a
if __name__=='__main__':
    token=api('sessions',{})['token']
    for n in (100,1000,10000):
        a=run('rush-'+str(n),attempts=n,workers=10,coaches=4,seats=100,lock='pessimistic',seed=2027)
        assert a['successful']==a['active']==100
    for lock in ['pessimistic','optimistic','exclusion']:
        run('locks-'+lock,attempts=100,workers=8,coaches=1,seats=20,lock=lock)
    for algo in ['first','best','fragment']:
        run('mixed-'+algo,attempts=250,workers=1,coaches=2,seats=40,lock='pessimistic',distribution='mixed',seed=2027,algo=algo)
    run('last',attempts=1000,workers=10,seats=1,scenario='last')
