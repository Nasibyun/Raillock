"""Join shared railway pieces for rendering. Keep full precision and signed refs for journeys."""
from collections import Counter, defaultdict
from math import floor

def encode(values):
    result=[]
    for value in values:
        n=2*value if value>=0 else -2*value-1
        while n>=32:
            result.append(chr(95+(n&31)))
            n>>=5
        result.append(chr(63+n))
    return ''.join(result)

def sparse(points,tol):
    # Douglas-Peucker, with endpoints held at their exact junctions.
    retain={0,len(points)-1}
    stack=[(0,len(points)-1)]
    while stack:
        a,b=stack.pop()
        if b-a<=1:continue
        x,y=points[a]
        dx,dy=points[b][0]-x,points[b][1]-y
        l=dx*dx+dy*dy or 1
        k,m=0,tol*tol
        for i in range(a+1,b):
            u,v=points[i][0]-x,points[i][1]-y
            t=max(0,min(1,(u*dx+v*dy)/l))
            d=(u-dx*t)**2+(v-dy*t)**2
            if d>m:k,m=i,d
        if k:
            retain.add(k)
            stack.extend([(a,k),(k,b)])
    return [points[i] for i in sorted(retain)]

def pack(geo,lines,db):
    weight=Counter('-'.join(sorted([a[0],b[0]])) for t in db['trains'] for a,b in zip(t[4],t[4][1:]))
    members=Counter()
    for key,path in geo['routes'].items():
        for i in path:members[abs(i)]+=weight[key]
    high=[int(members[i+1]>=40) for i in range(len(lines))]
    def end(i):
        return tuple(lines[abs(i)-1][-1 if i>0 else 0]),high[abs(i)-1]
    adjacency=defaultdict(list)
    for i in range(1,len(lines)+1):
        adjacency[end(-i)].append(i)
        adjacency[end(i)].append(-i)
    seen=set()
    def extend(i):
        path=[]
        while abs(i) not in seen:
            seen.add(abs(i))
            path.append(i)
            edges=adjacency[end(i)]
            if len(edges)!=2:break
            i=edges[1] if edges[0]==-i else edges[0]
        return path
    groups=defaultdict(lambda:[[],[]])
    for i in range(1,len(lines)+1):
        if i in seen:continue
        f=extend(i)
        edges=adjacency[end(-i)]
        if len(edges)==2:
            r=extend(edges[1] if edges[0]==i else edges[0])
            f=[-v for v in reversed(r)]+f
        points=[]
        for v in f:
            p=lines[abs(v)-1]
            points.extend(p if v>0 else reversed(p))
        groups[high[i-1]][0].append(sparse(points,.010))
        groups[high[i-1]][1].append(sparse(points,.0018))
    def encoded(path):
        prev=[0,0];out=[]
        for p in path:
            for j in (0,1):
                val=round(p[j]*100000)
                out.append(val-prev[j]);prev[j]=val
        return encode(out)
    def pack_ids(ids):
        return encode(v-(ids[j-1] if j else 0) for j,v in enumerate(ids))
    # Bucket full-detail pieces by geography to avoid visiting the entire network on a close-up.
    tiles=defaultdict(list)
    for i,line in enumerate(lines,1):
        x,y=zip(*line)
        for a in range(floor(min(x)),floor(max(x))+1):
            for b in range(floor(min(y)),floor(max(y))+1):
                tiles[f'{a},{b}'].append(i if high[i-1] else -i)
    return dict(lines=geo['lines'],paths={k:pack_ids(v) for k,v in geo['routes'].items()},
                tiles={k:pack_ids(v) for k,v in tiles.items()},
                levels=[[[encoded(p) for p in groups[k][z]] for k in range(2)] for z in range(2)])
