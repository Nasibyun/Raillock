"""Check the standalone file or the Vercel build with --hosted, from the repository root."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import argparse, os, re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--hosted', action='store_true')
hosted = parser.parse_args().hosted
preview = Path('frontend/dist/browser/index.html' if hosted else 'RailLock-Vector.html').resolve()
if not preview.is_file():
 raise SystemExit('Build the preview first. See docs/RUNBOOK.md.')
url = preview.as_uri()
if hosted:
 handler = partial(SimpleHTTPRequestHandler, directory=str(preview.parent))
 server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
 Thread(target=server.serve_forever, daemon=True).start()
 url = f'http://127.0.0.1:{server.server_port}/'

with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-dev-shm-usage'])
 p=b.new_page(viewport={'width':1366,'height':790})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)[:180]))
 def check_request(r):
  if r.url.startswith('http') and (not hosted or not r.url.startswith(url) or '/api/' in r.url):
   errors.append(r.url[:120])
 p.on('request',check_request)
 p.on('websocket',lambda w:errors.append(w.url[:120]))
 if not hosted: p.context.set_offline(True)
 p.set_default_timeout(30000)
 p.goto(url,wait_until='domcontentloaded')
 p.get_by_text('Demo mode' if hosted else 'Offline preview',exact=True).wait_for()
 expect(p.get_by_text(re.compile(r'^\d+ seats free$'))).to_be_visible()
 p.locator('.playback').click()
 network=p.locator('svg.railMap')
 expect(network).to_be_visible()
 assert network.locator('.placeName').count() > 10
 assert network.locator('.vehicles [data-train]').count() > 10
 start=float(network.get_attribute('data-zoom'))
 p.mouse.move(814,332)
 p.keyboard.down('Control')
 p.mouse.wheel(0,-155)
 p.keyboard.up('Control')
 p.wait_for_function('s=>Number(document.querySelector("svg.railMap").dataset.zoom)>3*s',arg=start)
 assert p.evaluate('visualViewport.scale')==1
 p.get_by_label('Expand map').click()
 expect(p.locator('.trainCard')).to_be_hidden()
 p.keyboard.press('Escape')
 expect(p.locator('.trainCard')).to_be_visible()
 p.get_by_label('All India').click()
 expect(network).to_have_attribute('data-zoom',f'{start:.2f}')
 print('PASS vector layers, 4x zoom, map expansion and reset',flush=True)
 p.locator('.daySwitch').click()
 p.locator('.routeToggle').click()
 p.locator('.timetable button').nth(3).click()
 p.get_by_label('Map layers').click()
 p.get_by_text('Selected route',exact=True).click()
 p.get_by_label('Fit selected route').click()
 p.get_by_label('All India').click()
 p.keyboard.press('Control+k')
 p.get_by_label('Search network').fill('13031')
 p.locator('.trainRow').first.click()
 print('Long service',p.locator('.routeToggle').inner_text(),flush=True)
 p.locator('.reserve').click()
 p.locator('.seatGrid button').first.click()
 p.get_by_role('button',name='Hold seat').click()
 expect(p.locator('.ticket em')).to_have_text('HELD')
 p.get_by_text('Simulate payment',exact=True).click()
 expect(p.locator('.ticket em')).to_have_text('CONFIRMED')
 p.get_by_text('Cancel and refund',exact=True).click()
 expect(p.locator('.ticket em')).to_have_text('REFUNDED')
 p.goto(p.url.split('#')[0]+'#/inventory')
 p.locator('.matrix button').first.wait_for()
 assert p.locator('.matrix button').first.locator('span').count()==117
 p.set_viewport_size({'width':390,'height':844})
 assert p.evaluate('document.documentElement.scrollWidth')<=390
 for slug in ['booking','guide','benchmarks','architecture','']:
  p.goto(p.url.split('#')[0]+'#/'+slug)
  p.wait_for_timeout(600)
  print(slug,p.locator('h1').first.inner_text()[:50],p.evaluate('document.documentElement.scrollWidth'),flush=True)
  assert p.evaluate('document.documentElement.scrollWidth')<=390
 p.locator('.mobileHandle').click();p.locator('.favorite').click()
 p.get_by_label('Saved trains',exact=True).click()
 expect(p.locator('.trainRow')).to_have_count(1)
 assert not errors,errors
 print('PASS no external requests or API calls, long route hold / payment / refund, saved trains and mobile navigation')
 b.close()
if hosted:
 server.shutdown()
 server.server_close()
