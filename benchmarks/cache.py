"""Benchmark the actual stations endpoint. Expects empty local caches on ports 6381/6382."""
import json, time, os, subprocess, pathlib, http.client, sys, statistics
out={}
for mode,port in [('none',0),('redis',6381),('myredis',6382),('redis',6399)]:
    env=dict(os.environ,PORT='8091',RAIL_CACHE=mode,CACHE_HOST='127.0.0.1',CACHE_PORT=str(port))
    proc=subprocess.Popen([sys.argv[1]],env=env,stdout=subprocess.DEVNULL)
    try:
        time.sleep(.7)
        assert proc.poll() is None
        c=http.client.HTTPConnection('127.0.0.1',8091,timeout=5)
        def read(path):
            c.request('GET','/api/v1/'+path)
            r=c.getresponse()
            assert r.status==200
            return json.loads(r.read())
        values=[]
        for _ in range(150):
            start=time.perf_counter()
            stations=read('stations')
            values.append((time.perf_counter()-start)*1000)
            assert len(stations)==7 and stations[3]['name']=='Ambala'
        m=read('metrics/summary')
        name='unreachable' if port==6399 else mode
        out[name]=dict(requests=len(values),p50_ms=statistics.median(values),p95_ms=sorted(values)[142],hits=m['cacheHits'],misses=m['cacheMisses'],fallbacks=m['cacheErrors'],hit_percent=m['cacheHits']*100/len(values))
        print(name,out[name],flush=True)
        if name=='unreachable':assert m['cacheErrors']==150
        if name in ('redis','myredis'):assert m['cacheHits']>=149
    finally:
        proc.terminate()
        try:proc.wait(timeout=3)
        except subprocess.TimeoutExpired:proc.kill();proc.wait()
(pathlib.Path(__file__).parent/'results/cache.json').write_text(json.dumps(out,indent=2)+'\n')
