"""Build the offline preview as described in docs/RUNBOOK.md, then run from the project root with Python Playwright."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os
preview = Path('RailLock-Vector.html').resolve()
if not preview.is_file():
 raise SystemExit('Build the preview first. From frontend run npm ci, npm run build and npm run offline.')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--disable-dev-shm-usage'])
 p=b.new_page(viewport={'width':1366,'height':790})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)[:180]))
 p.on('request',lambda r:errors.append(r.url[:120]) if r.url.startswith('http') else None)
 p.context.set_offline(True)
 p.set_default_timeout(15000)
 p.goto(preview.as_uri(),wait_until='domcontentloaded')
 p.get_by_text('Offline preview',exact=True).wait_for()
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
 print('PASS offline vector layers, 4x zoom, map expansion and reset',flush=True)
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
 print('PASS offline file, no network requests, long route hold / payment / refund, saved trains and mobile navigation')
 b.close()
