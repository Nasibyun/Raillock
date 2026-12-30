"""Compile pinned TrainRadar data. See TRAINRADAR.txt for terms and sources."""
from pathlib import Path
import json, gzip, math, hashlib
from geometry import pack
here=Path(__file__).resolve().parent
root=here.parent
def load(file,sha):
    b=(here/file).read_bytes()
    assert hashlib.sha1(f"blob {len(b)}\0".encode()+b).hexdigest()==sha
    return json.loads(gzip.decompress(b))
db=load("services.bin","612e1dc419d620d96ba9a79d2e7c402f34ebb002")
geo=load("alignments.bin","490aef9a4fca6f5710d9b4b22f70111882bafc9f")
def unpack(s):
    r=v=0
    for c in s:
        n=ord(c)-63
        v|=(n&31)<<r
        if n<32:
            yield -(v>>1)-1 if v&1 else v>>1
            r=v=0
        else:r+=5
def line(s):
    x=y=0; points=[]
    it=unpack(s)
    for a,b in zip(it,it):
        x+=a;y+=b
        points.append([x/1e5,y/1e5])
    return points
def dist(a,b):
    return math.hypot((a[0]-b[0])*math.cos(math.radians(a[1])),a[1]-b[1])*111.19
lines=[line(s) for s in geo['lines']]
track=pack(geo,lines,db); lengths={}
for key,ids in geo['routes'].items():
    a,b=key.split('-')
    p=[db['stations'][a][:2]]
    for i in ids:
        path=lines[abs(i)-1]
        p.extend(path if i>0 else reversed(path))
    p.append(db['stations'][b][:2])
    lengths[key]=sum(map(dist,p,p[1:]))

print('track legs',len(track['paths']))
priority=['NDLS','PNP','KKDE','UMB','LDH','JUC','ASR']
codes=priority+sorted(set(db['stations'])-set(priority))
idx={code:i for i,code in enumerate(codes)}
stations={k:db['stations'][k][:3]+[db['stations'][k][5]] for k in codes}
services=[];routes=[(1,'Northern line')];calls=[(1,i,i) for i in range(7)]
trains=[(101,'Sutlej Arrow',1,'06:10','RL101',127),(102,'Shivalik Express',1,'13:35','RL102',127),(103,'Ravi Nightline',1,'20:05','RL103',127)]
featured=['12952','12013','12951','22436','12301','12045','12627','12626','12002','22221','12001','12302']
data=sorted(db['trains'],key=lambda t:featured.index(t[0]) if t[0] in featured else len(featured))
fixed=0
for j,(no,name,kind,mask,rows,*_) in enumerate(data):
    number=104+j
    route=j+2
    codes=[x[0] for x in rows]
    km=[0];times=[]
    for i,(c,arr,dep) in enumerate(rows):
        if i:
            a=codes[i-1]
            key='-'.join(sorted([a,c]))
            km.append(km[-1]+lengths.get(key,dist(stations[c],stations[a])))
            if arr<=times[-1]:
                fixed+=1
                arr=times[-1]+1
        times.extend([arr,max(arr,dep)])
        calls.append((route,i,idx[c]))
    start=times[1]
    assert len(codes)>=2 and 0<=start<1440 and km[-1]>0
    services.append([no,name,kind,mask,codes,times,[round(d,1) for d in km]])
    routes.append((route,name+' '+no))
    trains.append((number,name,route,f'{start//60:02}:{start%60:02}',no,mask))
def copy(table,records):
    return 'COPY '+table+' FROM stdin;\n'+''.join('\t'.join(str(v).replace('\\','\\\\').replace('\t',' ').replace('\n',' ') for v in r)+'\n' for r in records)+'\\.\n'
sql='-- Compiled by network/generate.py. See network/TRAINRADAR.txt (ODbL 1.0).\nBEGIN;\n'
sql+=copy('stations',[(i,k,v[2]) for i,(k,v) in enumerate(stations.items())])
sql+=copy('routes',routes)+copy('route_stops',calls)+copy('trains',trains)
(root/'database/seeds/001_demo.sql').write_text(sql+(here/'calendar.sql').read_text())
for key,value in [('network',dict(stations=stations,services=services)),('tracks',track)]:
    (root/f'frontend/src/{key}.json').write_text(json.dumps(value,separators=(',',':')))
print(len(stations),'stations,',len(services),'services,',fixed,'timing corrections',len(calls),'stops')
