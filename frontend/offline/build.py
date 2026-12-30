# Run python offline/build.py from frontend after npm run build.
from pathlib import Path
import os, json, re, base64, subprocess, tempfile, shutil, argparse, hashlib
parser = argparse.ArgumentParser(description='Build the RailLock browser demo')
parser.add_argument('--hosted', action='store_true', help='Create the static site for Vercel')
hosted = parser.parse_args().hosted
os.chdir(Path(__file__).resolve().parent.parent)
temp=tempfile.TemporaryDirectory(dir='.')
root=Path(temp.name)
for f in Path('src').iterdir():
 if f.is_file():shutil.copy(f,root/f.name)
shutil.copy('offline/browser.ts',root/'browser.ts')
for file in ['network.ts','atlas.ts']:
 p=root/file
 p.write_text(p.read_text().replace('.json?raw','.rail'))
p=root/'Radar.tsx'
p.write_text(p.read_text().replace('rail-notices.txt?raw','rail-notices.txt'))
for name in ['network','tracks','coast']:
 (root/(name+'.json')).rename(root/(name+'.rail'))
p=root/'data.ts'
s=p.read_text()
s=s[:s.index('let opening')]+"""import {offline} from './browser'
export async function api<T>(path:string,body?:unknown):Promise<T>{return JSON.parse(JSON.stringify(offline(path,body)))}
"""+s[s.index('export function useData'):]
s=s[:s.index('export function useHealth')]+"""export function useHealth(){return {data:null,error:null}}
export function useStream(){}
"""+s[s.index('export function useRun'):]
p.write_text(s)
p=root/'ui.tsx';s=p.read_text()
s=s[:s.index('export const nav =')]+'''export const nav = [
  ['', 'Train radar'],
  ['booking', 'Book seats'],
  ['inventory', 'Inventory'],
  ['guide','How it works'],
  ['benchmarks','Benchmarks'],
  ['architecture','Architecture']
]
'''+s[s.index('const NavIcon'):]
status = "{health.error ? 'Offline' : health.data ? 'System online' : 'Connecting'}"
if status not in s:
 raise RuntimeError('Preview header has changed. Check the status label before deploying.')
s=s.replace(status, 'Demo mode' if hosted else 'Offline preview')
p.write_text(s)
p=root/'main.tsx'
s=re.sub(r"import '.*css'\n","",p.read_text()).replace("import { Lab, Benchmarks }", "import { Benchmarks }").replace("import { Architecture, Failure }","import { Architecture }")
s=re.sub('  (failure|simulation|control): .*\n','',s)
s=s.replace('      <main className=', '''      {page==='booking'&&<div className="demoNotice">Browser demo · Reservations reset on reload.</div>}{page==='benchmarks'&&<div className="demoNotice">Archived PostgreSQL runs from the original benchmark corridor.</div>}
      <main className=''')
p.write_text(s)
p=root/'Home.tsx';s=p.read_text().replace('href="#/simulation"','href="#/booking"').replace('Launch simulator','Try a booking');p.write_text(s)
p=root/'Systems.tsx';s=p.read_text().replace('to="failure">Test recovery','to="benchmarks">See measured results');p.write_text(s)
p=root/'Lab.tsx'
s=p.read_text().replace("import { useEffect","import reports from './reports.json'\nimport { useEffect")
s=s[:s.index('export function Race')]+'''export function Race(){
 const [n,set]=useState(1000)
 const r=reports.find(x=>x.config.seats===1&&x.config.attempts===n)
 const a=r.report
 return <section className="race"><div><div className="kicker">Recorded experiment</div><h2>The Last Seat</h2>
 <p>Inspect the results of two real PostgreSQL trials for one seat. Select a run and scrub through its recorded completions.</p>
 <div className="options">{[100,1000].map(i=><button key={i} aria-pressed={n===i} onClick={()=>set(i)}>{fmt(i)} requests</button>)}</div>
 <a className="primary" href="#/benchmarks">All benchmark runs</a></div>
 <div className="raceDisplay"><h3>Winner #{a.winner.request} · {r.config.workers} workers</h3>
 <Metrics items={[[ 'Completed',fmt(a.completed)],['Confirmed',fmt(a.successful)],['Rejected',fmt(a.rejected)],['Violations',fmt(a.violations)]]}/>
 <Timeline key={n} r={r}/></div></section>
}
'''+s[s.index('function Report'):]
s=s.replace('Compare this session’s latest 30 runs.','Select a run number to inspect its archived results.').replace('<td>{x.config.algo}</td>','<td>{x.config.algo} · {x.config.lock}</td>').replace('const [id, set] = useState(0)','const [id, set] = useState(reports[0].id)')
s=s.replace('onClick={() => set(x.id)}','onClick={() => {set(x.id);setTimeout(()=>document.querySelector("progress")?.parentElement?.scrollIntoView({behavior:"smooth"}),100)}}')
p.write_text(s)
d=Path('../benchmarks/results')
(root/'reports.json').write_text(json.dumps([json.loads((d/(k+'.json')).read_text()) for k in ('rush-10000','rush-1000','rush-100','last','repeat-1','mixed-first','mixed-best','mixed-fragment','locks-pessimistic','locks-optimistic','locks-exclusion')],separators=(',',':')))
subprocess.run(['node_modules/.bin/esbuild.cmd' if os.name=='nt' else 'node_modules/.bin/esbuild',str(root/'main.tsx'),'--loader:.rail=text','--loader:.txt=text','--bundle','--platform=browser','--jsx=automatic','--minify','--format=iife','--outfile='+str(root/'standalone.js')],check=True)
assets=Path('dist/assets')
css=next(assets.glob('index-*.css')).read_text()
for f in assets.glob('*.woff*'):
 css=css.replace('/assets/'+f.name,'data:font/'+f.suffix[1:]+';base64,'+base64.b64encode(f.read_bytes()).decode())
css+='.demoNotice{background:var(--azure);font-size:13px;color:var(--ink);text-align:center;padding:8px 15px}'
if hosted:
    # Only the contents of this folder are published. The normal Vite output
    # still targets the native API for Docker and self-hosted installations.
    out = Path('dist/browser')
    out.mkdir(parents=True, exist_ok=True)
    js = (root/'standalone.js').read_bytes()
    if b'/api/v1/sessions' in js or b'/api/v1/updates' in js:
        raise RuntimeError('Browser demo unexpectedly contains a backend client')
    def asset(data, ext):
        name = 'demo-' + hashlib.sha256(data).hexdigest()[:16] + ext
        (out/name).write_bytes(data)
        return name
    script = asset(js, '.js')
    style = asset(css.encode('utf-8'), '.css')
    template = Path('index.html').read_text(encoding='utf-8')
    tag = '<script type="module" src="/src/main.tsx"></script>'
    if tag not in template:
        raise RuntimeError('Unexpected Vite entry point')
    page = template.replace(tag, f'<script defer src="/{script}"></script>')
    page = page.replace('</head>', f'<link rel="stylesheet" href="/{style}"></head>')
    page = page.replace('Train radar</title>', 'Train radar · Demo</title>')
    (out/'index.html').write_text(page, encoding='utf-8')
    print('Built the browser demo in', out)
else:
    css+='.live{color:var(--muted)}'
    html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RailLock · Train radar · Offline preview</title><style>'+css+'</style><body><div id="root"></div><script>'+(root/'standalone.js').read_text().replace('</script','<\\/script')+'</script></body></html>'
    Path('../RailLock-Vector.html').write_text(html,encoding='utf-8')
temp.cleanup()
