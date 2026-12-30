"""Run as a non-root user. Only manages a fresh temporary cluster and its own API."""
import tempfile, pathlib, subprocess as sp, os, sys, time
from integration import api
root = pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    db=pathlib.Path(tmp)/'cluster'
    env=dict(os.environ,PGHOST='127.0.0.1',PGPORT='55631',PGDATABASE='postgres',PORT='8092',
             DATABASE_URL='host=127.0.0.1 port=55631 dbname=postgres connect_timeout=2',RAIL_LOCAL='true')
    def execute(*args):
        sp.run(args,check=True,env=env,stdout=sp.DEVNULL)
    def start_db():
        execute('pg_ctl','-D',db,'-l',db/'server.log','-o',"-k '' -h 127.0.0.1 -p 55631",'start')
    def stop_db():
        execute('pg_ctl','-D',db,'-m','fast','stop')
    def start_api():
        p=sp.Popen([sys.argv[1]],env=env,stdout=sp.DEVNULL)
        time.sleep(.7)
        assert p.poll() is None
        return p
    execute('initdb','-D',db,'-A','trust','--no-locale','-E','UTF8')
    start_db()
    proc=None
    try:
        execute('psql','-v','ON_ERROR_STOP=1','-f',root/'database/migrations/001_core.sql','-f',root/'database/seeds/001_demo.sql')
        proc=start_api()
        tok=api('sessions',{},8092)['token']
        def call(path,body=None,expect=200):
            return api(path,body,port=8092,user=tok,expect=expect)
        rid=call('trains')[0]['id']
        bid=call('holds',{'run':rid,'seat':1})['id']
        call('payments/simulate',{'booking':bid,'mode':'timeout'},202)
        proc.kill()
        proc.wait()
        time.sleep(3)
        proc=start_api()
        time.sleep(1.5)
        assert call('bookings/'+str(bid))['status']=='CONFIRMED'
        print('PASS: pending payment settled after process restart')
        stop_db()
        call('readiness',expect=503)
        assert call('health')['up']
        start_db()
        for _ in range(25):
            try:
                if call('readiness')['ready']:break
            except AssertionError:time.sleep(.2)
        assert call('bookings/'+str(bid))['status']=='CONFIRMED'
        assert sum(call(f'runs/{rid}/inventory')['checks'].values())==0
        print('PASS: database outage, liveness, reconnect and durable confirmation')
    finally:
        if proc and proc.poll() is None:
            proc.kill();proc.wait()
        if (db/'postmaster.pid').exists():stop_db()
