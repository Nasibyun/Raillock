"""HTTP integration test. Two local instances must share a disposable database."""
import json, uuid, urllib.request as http, urllib.error, concurrent.futures, time, os
def api(path, body=None, port=8080, key=None, user=None, expect=200):
    data=None if body is None else json.dumps(body).encode()
    req=http.Request(f'http://127.0.0.1:{port}/api/v1/'+path,data,{'Authorization':'Bearer '+(user or token),'Content-Type':'application/json','Idempotency-Key':key or str(uuid.uuid4())})
    try:
        with http.urlopen(req,timeout=15) as res:
            r=json.load(res)
            assert res.status==expect,(path,res.status,r)
            return r
    except urllib.error.HTTPError as e:
        obj=json.load(e)
        assert e.code==expect,(path,e.code,obj,expect)
        return obj
token=''
if __name__=='__main__':
    token=api('sessions',{})['token']
    other=api('sessions',{})['token']
    assert api('readiness',port=8081)['ready']
    trains=api('trains')
    run=next(t['id'] for t in reversed(trains) if t['number']==101)
    seat={'run':run,'seat':1}
    for a,b in [(2,2),(3,1),(-1,2),(0,7)]:
        api('holds',dict(seat,a=a,b=b),expect=400)
    with concurrent.futures.ThreadPoolExecutor(16) as ex:
        attempts=list(ex.map(lambda i:api('holds',seat,port=8080+i%2),range(32)))
    assert sum(x['status']=='HELD' for x in attempts)==1,attempts
    bid=next(t['id'] for t in attempts if t['status']=='HELD')
    api('bookings/'+str(bid),user=other,expect=404)
    api('bookings/'+str(bid)+'/cancel',{},user=other,expect=404)
    wait=api('holds',dict(seat,wait=True),user=other)
    assert wait['position']==1 and wait['status']=='WAITLISTED'
    assert api('payments/simulate',{'mode':'duplicate','booking':bid})['status']=='CONFIRMED'
    key=str(uuid.uuid4())
    with concurrent.futures.ThreadPoolExecutor(6) as ex:
        refunds=list(ex.map(lambda i:api(f'bookings/{bid}/cancel',{},key=key,port=8080+i%2),range(6)))
    assert all(r==refunds[0] and r['status']=='REFUNDED' for r in refunds)
    api('holds',seat,key=key,expect=409)
    assert api('bookings/'+str(wait['id']),user=other)['status']=='HELD'
    api(f"bookings/{wait['id']}/cancel",{},user=other)
    ondate=api('holds',dict(seat,run=trains[-4]['id']))
    key=str(uuid.uuid4())
    a=api('holds',seat,key=key)
    assert api('holds',seat,port=8081,key=key)==a and a['status']==ondate['status']=='HELD'
    api(f"bookings/{ondate['id']}/cancel",{})
    api('payments/simulate',{'booking':a['id'],'mode':'timeout'},expect=202)
    time.sleep(4.5)
    assert api(f"bookings/{a['id']}")['status']=='CONFIRMED'
    api(f"bookings/{a['id']}/cancel",{})
    for mode in ['timeout','duplicate','delayed','outbox','rollback']:
        r=api('failures',{'mode':mode})
        assert sum(r['after']['checks'].values())==0
        assert r['booking']['status']=={'rollback':'HELD','delayed':'EXPIRED'}.get(mode,'CONFIRMED')
        if mode=='outbox':assert r['after']['pendingEvents']==0
    for scenario in ['last','duplicate','wait','delay']:
        config=dict(scenario=scenario,attempts=24,workers=4,seats=2,lock='pessimistic',cancel=40 if scenario=='wait' else 0)
        sid=api('simulations',config)['id']
        for _ in range(80):
            r=api(f'simulations/{sid}')
            if r['status']=='complete':break
            time.sleep(.2)
        a=r['report']
        assert r['status']=='complete' and a['errors']==a['violations']==0,(scenario,r)
        if scenario=='duplicate':assert a['duplicates']==12
        if scenario=='delay':
            # A run longer than the one-second TTL can reuse the two seats.
            assert a['expired']==a['pending']>=2 and a['active']==0
            assert a['pending']+a['rejected']==a['completed']==24
    assert not any(api(f'runs/{run}/inventory')['checks'].values())
    print('PASS: shared-DB contention, authentication, atomic replay, dates, timeout, waitlist, faults and simulation invariants')
