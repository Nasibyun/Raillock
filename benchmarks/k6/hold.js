import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
const base = (__ENV.RAIL_COMPOSE === '1' ? 'http://api:8080' : 'http://127.0.0.1:8080') + '/api/v1/';
const held = new Counter('holds_created');
const rejected = new Counter('inventory_rejections');
export const options = {vus: 8, iterations: 100, thresholds: {checks:['rate==1'],http_req_failed:['rate==0']}};
export function setup(){
  const runs = http.get(base + 'trains').json();
  if (!http.get(base+'readiness').json().local) throw Error('Only for disposable local RailLock');
  return {run: runs[runs.length-1].id, token:http.post(base+'sessions','{}',{headers:{'Content-Type':'application/json'}}).json().token};
}
export default function(data){
  const key = 'k6-'+Date.now()+'-'+__VU+'-'+__ITER;
  const headers = {'Content-Type':'application/json',Authorization:'Bearer '+data.token,'Idempotency-Key':key};
  const response = http.post(base+'holds',JSON.stringify({run:data.run,seat:1}),{headers});
  if (!check(response,{'valid allocation outcome':r=>r.status===200 && ['HELD','REJECTED'].includes(r.json().status)})) return;
  if (response.json().status==='HELD'){
    held.add(1);
    headers['Idempotency-Key']=key+'-release';
    check(http.post(base+'bookings/'+response.json().id+'/cancel','{}',{headers}),{'released':r=>r.json().status==='CANCELLED'});
  } else rejected.add(1);
}
