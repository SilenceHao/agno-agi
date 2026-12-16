from pathlib import Path
from playwright.sync_api import sync_playwright
p=Path(__file__).resolve().parent.parent
with sync_playwright() as pw:
 b=pw.chromium.launch()
 page=b.new_page(viewport={'width':1728,'height':864},reduced_motion='reduce')
 page.set_default_timeout(2500)
 errors=[]
 page.on('pageerror',lambda e: (print(e.stack),errors.append(str(e))))
 page.on('request',lambda r: errors.append(r.url) if not r.url.startswith('file:') else None)
 page.goto((p/'index.html').as_uri())
 print(page.title(),page.locator('#nav .item').count())
 if errors:raise SystemExit(1)
 ids=page.evaluate('routes.map(x=>x.id).concat(Object.keys(modules))')
 print(ids)
 for w,h in [(1728,864),(1440,900),(1920,1080),(1024,768),(375,812)]:
  page.set_viewport_size(dict(width=w,height=h))
  page.wait_for_timeout(50)
  for color in ['dark','light']:
   if page.evaluate('document.documentElement.dataset.theme')!=color:page.locator('#theme').click()
   issues={}
   for r in ids:
    page.evaluate('(r)=>paint(r)',r)
    overflow=page.evaluate('''()=>[...document.querySelectorAll('body,.stage,.top,.panel,.detail,.studio,.body,.scroll,.box,.heading,.barrow,.stack,.agent,.card,.chatpane,.role-pane,.draw,.foot,.tool')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.className+':'+(e.scrollWidth-e.clientWidth))''')
    if overflow: issues[r]=overflow
    if w==1728:page.screenshot(path=str(p/'screens'/f'{r}-{color}.png'))
    if w==375 and color=='dark' and r in ['roles','overview','agent-picker']:page.screenshot(path=str(p/'screens'/f'{r}-mobile.png'))
   print(w,color,issues)
 assert not errors,errors
