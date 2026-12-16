from pathlib import Path
from playwright.sync_api import sync_playwright
p=Path(__file__).resolve().parent.parent
with sync_playwright() as pw:
 b=pw.chromium.launch()
 page=b.new_page(viewport={'width':1728,'height':864},reduced_motion='reduce');page.set_default_timeout(2500)
 errors=[]
 page.on('pageerror',lambda e: (print(e.stack),errors.append(str(e))))
 page.on('request',lambda r: errors.append(r.url) if not r.url.startswith('file:') else None)
 page.goto((p/'index.html').as_uri())
 print(page.evaluate('''()=>['#nav','#view'].map(s=>{let e=document.querySelector(s);return [s,e.clientHeight,e.scrollHeight]})'''))
 click=page.click
 def route(id):
  click('#nav [data-go-page='+id+']');page.wait_for_selector('#nav .on[data-go-page='+id+']')
 route('roles');click('.chip:not(.on)');click('#theme');assert page.locator('.changed').count()>=1
 click('#save');assert page.is_visible('#mask');page.screenshot(path=str(p/'screens'/'confirm-light.png'));click('#mok');assert not page.locator('.changed').count();click('#theme')
 click('[data-r=cs]');click('#eff');page.keyboard.press('Escape');click('[data-t=kb]')
 click('#emptypane [data-batch="1"]');assert page.locator('#emptypane .modified').count()>0
 click('#emptypane [data-undo]');click('#emptypane [data-target="0"] input[value="2"]')
 click('#emptypane [data-save]')
 click('[data-t=perm]');page.fill('#pq','检索');click('#fold');click('#fold');page.fill('#pq','');click('#collapse');click('#collapse');route('agent-picker');click('[data-do="edit:1"]');page.fill('.prompt','保留输入内容');click('#theme');assert page.input_value('.prompt')=='保留输入内容';click('#theme');click('#toChat');page.wait_for_selector('.settings #compose');page.fill('#compose textarea','工作台');page.keyboard.press('Enter');page.wait_for_selector('text=这是离线对话预览',timeout=3000)
 route('knowledge')
 click('[data-do="folderMenu:3"]');page.screenshot(path=str(p/'screens'/'knowledge-folder-menu.png'))
 click('[data-do="close"]');click('[data-do="knowledgeAccess"]')
 click('#popup [data-batch="1"]');assert page.locator('#popup .modified').count()>0
 click('#popup [data-undo]');click('#popup [data-target="tech"] input[value="1"]')
 page.screenshot(path=str(p/'screens'/'knowledge-access-dark.png'));click('#popup [data-save]')
 click('[data-do="doc:0"]');page.screenshot(path=str(p/'screens'/'document-detail.png'));page.keyboard.press('Escape')
 route('workflows');click('[data-do="flow:0"]');node=page.locator('[data-node="1"]');bb=node.bounding_box();page.mouse.move(bb['x']+25,bb['y']+25);page.mouse.down();page.mouse.move(bb['x']+25,bb['y']+110,steps=6);page.mouse.up();assert node.bounding_box()['y']>bb['y']+60;click('[data-do=minus]');click('[data-do=fit]');page.keyboard.press('Control+k');page.fill('#finder','会话与调用日志');page.keyboard.press('Enter');click('[data-do="event:5"]');page.screenshot(path=str(p/'screens'/'error-log.png'));page.keyboard.press('Escape');print('Interaction check OK',errors);assert not errors
