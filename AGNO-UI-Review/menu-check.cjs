const fs=require('node:fs');const assert=require('node:assert/strict');
const {chromium}=require('C:/Users/Administrator/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright');
process.chdir('platform-resource-decoupling');
const html=fs.readFileSync('templates/admin.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>/\/(workspace|knowledge|platform)\.js\?/.test(tag)?tag:'');
const errors=[];
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
for(const theme of ['light','dark']){
 const page=await browser.newPage({viewport:{width:1366,height:768}});page.setDefaultTimeout(2300);
 page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
 await page.addInitScript(()=>{window.agnoPublicPath=p=>p;window.hasWorkbenchPermission=()=>true;window.agnoCurrentUser={is_super_admin:true}});
 let published=false;
 await page.route('**/*',async route=>{const path=new URL(route.request().url()).pathname;
 if(path==='/admin')return route.fulfill({contentType:'text/html',body:html});
 if(path.startsWith('/static/')&&fs.existsSync('.'+path))return route.fulfill({path:'.'+path});
 if(path.endsWith('/status'))published=route.request().postDataJSON().status==='disabled';
 return route.fulfill({json:path.endsWith('/options')?[]:path.endsWith('/folders')?{folders:[],folder_total:0,folder_total_pages:1}:{roles:[],access:[]}})});
 await page.goto('http://localhost/admin');
 await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;const section=document.querySelector('#knowledge-layout'); for(let node=section;node;node=node.parentElement)node.hidden=false;for(const node of section.parentElement.children)if(node!==section)node.hidden=true;
 const folder={id:'sample',name:'企业知识库',status:'published',access_level:2,role_access_count:3,document_count:0,is_default:false};
 document.querySelector('#knowledge-folders').replaceChildren(createKnowledgeFolder(folder),createKnowledgeFolder({...folder,id:'second',name:'运营系统操作手册与常见问题解答'}),createKnowledgeFolder({...folder,id:'restricted',name:'只读目录',access_level:1}),createKnowledgeFolder({...folder,id:'default',name:'默认目录',is_default:true}));},theme);
 const buttons=page.locator('.folder-more');const trigger=buttons.first(),menu=page.locator('#folder-actions');
 const closed=async()=>{await menu.waitFor({state:'hidden'});await page.waitForFunction(()=>!document.querySelector('.folder-more[aria-expanded=true]'))};
 const open=async()=>{await trigger.click(); await menu.waitFor({state:'visible'})};
 console.log(theme,await trigger.boundingBox());await open();const b=await trigger.boundingBox(),m=await menu.boundingBox();console.log('menu',m,await menu.evaluate(d=>[d.scrollWidth,d.clientWidth,d.scrollHeight,d.clientHeight,getComputedStyle(d).backgroundColor]));
 await page.screenshot({path:`../AGNO-UI-Review/menu-${theme}.png`,clip:{x:Math.max(0,b.x-210),y:Math.max(0,b.y-45),width:510,height:395}});
 assert.equal(m.width,216);assert(Math.abs(m.x-b.x-b.width-6)<1);assert(Math.abs(m.y-b.y)<1);assert(await menu.evaluate(d=>d.scrollWidth===d.clientWidth && d.scrollHeight===d.clientHeight));
 await trigger.click();await closed();await open();await page.keyboard.press('Escape');await closed();await open();await page.mouse.click(1050,420);await closed();
 await open();await buttons.nth(1).click();assert.equal(await menu.locator('h2').innerText(),'运营系统操作手册与常见问题解答');assert.equal(await trigger.getAttribute('aria-expanded'),'false');await menu.locator('[data-close]').click();await closed();
 for(const [sel,modal] of [['.inline button:first-child','#knowledge-folder-dialog'],['.textbad','#knowledge-folder-delete-dialog'],['button:has-text("访问权限")','#knowledge-access-dialog'],['#knowledge-model-settings','.platform-model-dialog']]){await open();await menu.locator(sel).click();await closed();await page.locator(modal).waitFor({state:'visible'});await page.locator(modal).evaluate(d=>d.close())}
 await buttons.nth(3).click();assert.equal(await menu.locator('.inline').count(),0);await buttons.nth(3).click();await closed();
 await page.evaluate(()=>{window.agnoCurrentUser.is_super_admin=false;window.hasWorkbenchPermission=()=>false});await buttons.nth(2).click();assert.equal(await menu.locator('button:has-text("访问权限"),[data-workbench-permission="knowledge.folder.publish"]').count(),0);assert(await menu.locator('.textbad').isDisabled());assert(await menu.locator('.inline button:first-child').isHidden());await page.keyboard.press('Escape');await closed();
 await page.evaluate(()=>{window.agnoCurrentUser.is_super_admin=true;window.hasWorkbenchPermission=()=>true;document.querySelector('.folder-more').style.cssText='position:fixed;right:10px;top:auto;bottom:12px;z-index:10'});await open();const corner=await menu.boundingBox();console.log('corner',corner);assert(corner.y+corner.height<=(await trigger.boundingBox()).y);assert(corner.x+corner.width<=1358);await page.setViewportSize({width:1180,height:640});await closed();
 await trigger.evaluate(t=>t.removeAttribute('style'));await open();await menu.locator('[data-workbench-permission="knowledge.folder.publish"]').click();await closed();assert(published);await page.close();
}assert.deepEqual(errors,[]);console.log('PASS')
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
