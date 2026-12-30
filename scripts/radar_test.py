"""Test imported timetable, longest route, touching intervals, lazy seats and mixed simulation."""
from integration import api as request
import time
token=request('sessions',{})['token']
def api(path,body=None,expect=200):
    return request(path,body,user=token,expect=expect)
assert len(api('stations'))==8411
runs=api('trains')
assert any(t['publicNumber']=='12952' for t in runs)
import json
from pathlib import Path
data=json.loads((Path(__file__).resolve().parents[1]/'frontend/src/network.json').read_text())
catalog=data['services']
assert len(catalog)==12352
t=max((x for x in runs if x['number']>=221),key=lambda x:len(catalog[x['number']-104][4]))
ix=t['number']-104
assert catalog[ix][0]==t['publicNumber']
last=len(catalog[ix][4])-1
rid=t['id']
assert [s['code'] for s in api(f'runs/{rid}/stops')]==catalog[ix][4]
assert last>64 and len(api(f'runs/{rid}/inventory')['seats'])==72
args=dict(run=rid,seat=1,qty=1)
api('holds',dict(args,a=65,b=last+1),400)
a=api('holds',dict(args,a=0,b=64))
b=api('holds',dict(args,a=64,b=last))
assert a['status']==b['status']=='HELD'
assert api('holds',dict(args,a=63,b=65))['status']=='REJECTED'
for x in [a,b]:
    api(f"bookings/{x['id']}/cancel",{})
assert not any(api(f'runs/{rid}/inventory')['checks'].values())
print('Long-route pass',t['publicNumber'],last,'legs, shared seat at stop 64')
config=dict(scenario='normal',attempts=96,workers=4,seats=4,trains=12,distribution='mixed',lock='pessimistic')
sid=api('simulations',config)['id']
for _ in range(150):
    r=api(f'simulations/{sid}')
    if r['status']=='complete':break
    time.sleep(.2)
assert r['status']=='complete' and r['report']['errors']==r['report']['violations']==0
expected=(3*6+sum(len(x[4])-1 for x in catalog[:9]))*4
assert r['report']['capacity']==expected
print('Mixed simulation pass',expected,'seat legs')

# Deliberately outlive the TTL, so each request reuses the same seat.
sid=api('simulations',dict(scenario='delay',attempts=6,workers=1,seats=1,rate=2,lock='pessimistic'))['id']
for _ in range(150):
    r=api(f'simulations/{sid}')
    if r['status']=='complete':break
    time.sleep(.2)
a=r['report']
assert r['status']=='complete' and a['errors']==a['violations']==a['active']==0
assert a['expired']==a['pending']>=2 and a['pending']+a['rejected']==a['completed']==6
print('Staggered expiry pass',a['expired'],'expired holds across one seat')
