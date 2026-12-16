const popup=$('#popup'),view=$('#view');let pageId='';const smallScreen=matchMedia('(max-width:960px)');
const isRole=id=>id==='roles'||id==='grants';
function toggleNav(){const folded=$('#app').classList.toggle('collapsed');$('#collapse').setAttribute('aria-expanded',!folded);$('#collapse').title=folded?'展开侧边栏':'收起侧边栏';$('#collapse').setAttribute('aria-label',$('#collapse').title)}
if(smallScreen.matches)toggleNav();smallScreen.onchange=()=>{if(smallScreen.matches!==$('#app').classList.contains('collapsed'))toggleNav()};
$('.brand').onclick=()=>{if(smallScreen.matches)toggleNav();else navigate('overview')};
$('#app').addEventListener('click',e=>{if(smallScreen.matches&&!$('#app').classList.contains('collapsed')&&e.target===$('#app'))toggleNav()});
try{document.documentElement.dataset.theme=localStorage.getItem('agno-demo-theme')==='light'?'light':'dark'}catch{}setThemeIcon();$('#theme').addEventListener('click',()=>{try{localStorage.setItem('agno-demo-theme',document.documentElement.dataset.theme)}catch{}});
$('#nav').innerHTML=groupNames.map(g=>`<div class="grp"><h6>${g}</h6>${routes.filter(r=>r.group===g).map(({id,icon,name})=>`<button class="item" data-go-page="${id}" aria-label="${name}" title="${name}">${ic(icon,17)}<span>${name}</span>${['knowledge','tools'].includes(id)?`<em class="bd" style="font-style:normal">${id==='tools'?tools.length:folders.length}</em>`:''}</button>`).join('')}</div>`).join('');
function navigate(id){if(location.hash==='#'+id)paint(id);else location.hash=id}
function paint(id){
  if(!['knowledge','documents'].includes(id))previewRoleId='';
  updateKnowledgeBadge();
  if(popup.open)popup.close();if(smallScreen.matches&&!$('#app').classList.contains('collapsed'))toggleNav();let parent=Object.hasOwn(modules,id)?modules[id]:null;const item=routes.find(r=>r.id===(parent?parent[1]:id));if(!item)return paint('overview');let title=parent?parent[0]:item.name;$('.crumb').innerHTML=`<span>${parent?item.name:item.group}</span><span>/</span><b>${title}</b>`;document.title='AGNO · '+title+' · 离线预览';$('#nav').querySelectorAll('.item').forEach(el=>{let on=el.dataset.goPage===item.id;el.classList.toggle('on',on);if(on)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current')});$('#nav .on').scrollIntoView({block:'nearest'});pageId=id;view.hidden=isRole(id);$('#roleStage').hidden=!view.hidden;if(view.hidden){tab=id==='grants'?'kb':'perm';renderAll();return}view.innerHTML=screens[id]?screens[id]():`<div class="stack">${head(title)}<div class="box">${empty(item.icon,`${title} · 预留入口`,'当前工作台尚未接入此模块。',btn('返回总览','go:overview'))}</div></div>`;view.scrollTop=0;if(id==='canvas'){fit();nodePane()}}
function fit(){zoom=Math.min(1,($('.board').clientWidth-8)/Math.max(...nodes.map(n=>n[0]+215)));drawGraph()}
window.onhashchange=()=>paint(location.hash.slice(1));
function show(title,content,confirm='',drawer=false,act='done'){popup.className=drawer?'drawer':'';popup.innerHTML=`<header class="barrow"><h2 id="popupTitle">${esc(title)}</h2><button class="icon-btn" aria-label="关闭" data-do="close">${ic('x')}</button></header><div class="pad stack">${content}</div>${confirm?`<footer>${btn('取消','close')}${btn(confirm,act,'','pri')}</footer>`:''}`;if(!popup.open)popup.showModal()}
popup.onclick=e=>{if(e.target===popup&&e.target.getBoundingClientRect().left>e.clientX)popup.close()};
function quickFind(){show('快速跳转',`<label class="field wide">${ic('search')}<input id="finder" aria-label="全局搜索" placeholder="搜索页面、资源、用户或智能体"></label><div class="searchlist"></div>`);const input=$('#finder');function results(){let q=input.value.trim().toLowerCase();let options=[...routes.map(r=>[r.name,r.group,'go:'+r.id]),...Object.entries(modules).map(([id,[t]])=>[t,'页面','go:'+id]),...sets.flatMap((s,k)=>s.map((x,i)=>[x,categories[k],['edit','openFolder','tool','flow'][k]+':'+i]).filter((_,i)=>k!==1||!previewRoleId||visibleKnowledgeFolders().includes(i))),...people.map((p,i)=>[p,'用户','person:'+i])];$('.searchlist').innerHTML=options.filter(([a,b])=>(a+b).toLowerCase().includes(q)).map(([n,g,a])=>`<button class="keylink" data-do="${a}">${ic('ext',14)}${esc(n)}<small>${g}</small></button>`).join('')||empty('search','没有匹配项','请尝试其他关键词。')};input.oninput=results;input.onkeydown=e=>{if(e.key==='Enter')$('.keylink')?.click()};results();input.focus()}
$('#find').onclick=quickFind;$('#ic-bell').onclick=()=>show('通知',info('文档索引完成',go('查看文档','knowledge'))+info('商品库存查询超时',link('查看详情','event:5')),'',true);
$('#account').onclick=$('.ws').onclick=()=>show('工作空间',identity('user','SilenceTan','超级管理员 · 默认工作空间')+info('当前环境','离线预览 · 示例数据')+go('查看登录页','login'));
$('.ws').style.cursor='pointer';$('#add-role').onclick=()=>show('新建角色',field('角色名称','')+field('角色说明',''),'创建角色',true,'roleCreate');
$('#eff').onclick=()=>show('已生效授权 · '+role().name,[...S().base].map(k=>LABEL[k]?info(LABEL[k][0],LABEL[k][1]):'').join('')||'暂无已生效授权','',true);
function filterRows(){let pane=isRole(pageId)?$('#emptypane'):view;let q=pane.querySelector('[data-search]')?.value.trim().toLowerCase()||'';let flag=pane.querySelector('[data-do^="filter:"].on')?.textContent||'全部';let count=0;let rows=[...pane.querySelectorAll('[data-row]')];rows.forEach(row=>{row.hidden=!row.innerText.concat(row.textContent).toLowerCase().includes(q)||(flag!=='全部'&&!row.textContent.includes(flag));if(!row.hidden)count++});let label=pane.querySelector('[data-count]');if(label)label.textContent=`共 ${count} 项`;pane.querySelector('#emptyRows')?.remove();if(!count&&rows.length)rows[0].closest('.listwrap,.cards,.box')?.insertAdjacentHTML('afterend',`<div id="emptyRows">${empty('search','没有匹配项','更换关键词或清除筛选条件。',btn('清除筛选','clearFilter'))}</div>`)}
document.addEventListener('input',e=>{if(e.target.matches('[data-search]'))filterRows()});
function perform(action,element){let [kind,key]=action.split(':'),i=Number(key);if(popup.open)popup.close();switch(kind){
case 'close':break;
case 'go':navigate(key);break;
case 'period':period=i;paint(pageId);break;
case 'people':accountTab=i;paint('users');break;
case 'filter':element.parentNode.querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b===element);b.setAttribute('aria-pressed',b===element)});filterRows();break;
case 'clearFilter':{let p=isRole(pageId)?$('#emptypane'):view;p.querySelector('[data-search]').value='';p.querySelector('[data-do="filter:0"]')?.click();filterRows();break}
case 'edit':case 'debug':agentIndex=i;navigate(kind==='edit'?'editor':'chat');break;
case 'tool':toolIndex=i;navigate('tool');break;
case 'flow':flowIndex=i;navigate('canvas');break;
case 'category':resourceIndex=i;paint('resources');break;
case 'resource':perform(['edit','openFolder','tool','flow'][resourceIndex]+':'+i);break;
case 'folder':case 'openFolder':folderIndex=i;navigate('knowledge');break;
case 'knowledgeAccess':openKnowledgeAccess(key===undefined?folderIndex:i);break;
case 'folderMenu':openFolderMenu(i);break;
case 'refreshFolders':paint(pageId);toast('目录已刷新');break;
case 'folderPublish':publishedFolders[i]=!publishedFolders[i];paint(pageId);toast(publishedFolders[i]?'知识库已发布':'知识库已停用');break;
case 'folderName':editFolderName(key===undefined?undefined:i);break;
case 'folderRemove':show('删除空目录',`确认删除「${esc(folders[i])}」及其角色授权？`,'确认删除',false,'confirmFolderRemove:'+i);break;
case 'confirmFolderRemove':removeDemoFolder(i);break;
case 'exitPreview':previewRoleId='';folderIndex=adminFolderIndex;paint(pageId);$('#kb-preview').focus();break;
case 'conversation':conversation=i;paint('chat');break;
case 'newChat':$('#messages').innerHTML='';$('#compose textarea').focus();break;
case 'roleEdit':show('编辑角色',field('角色名称',role().name)+field('角色说明',role().desc),'保存角色',true,'roleCreate:edit');break;
case 'roleCreate':{let [n,d]=[...popup.querySelectorAll('input')].map(el=>esc(el.value.trim()));if(!n)return toast('请填写角色名称');if(key){role().name=n;role().desc=d}else{cur='new'+ROLES.length;ROLES.push({id:cur,name:n,desc:d,users:0,dirs:0,tools:0,icon:'user',grant:[]});state[cur]={base:new Set(),cur:new Set()};$('#rq').value=''}renderAll();toast('角色已保存到当前预览');break}
case 'allocate':{let idx=['agent','kb','tool','wf','user'].indexOf(tab);let names=idx===4?people:sets[idx];assignments[key]=new Set([...document.querySelectorAll('[name=allocate]:checked')].map(el=>names[el.value]));let target=['agents','dirs','tools','flows','users'][idx];role()[target]=assignments[key].size;renderAll();toast('已更新当前预览中的分配');break}
case 'matrix':cur=ROLES[i].id;navigate('roles');break;
case 'create':show('新建'+key,field(key+'名称','')+'<label class="form">说明<textarea rows="4"></textarea></label>','创建',true);break;
case 'bind':case 'assign':show(kind==='bind'?'配置'+categories[i]:'分配角色 · '+people[i],(kind==='bind'?sets[i]:ROLES.map(r=>r.name)).map((name,j)=>`<label class="check"><input type="checkbox" ${j===0?'checked':''}>${esc(name)}</label>`).join(''),'保存选择',true);break;
case 'person':show('用户详情',identity('user',people[i],i?'商城员工':'超级管理员')+info('关联角色',i?i%2?'技术部':'客服部':'全部权限')+info('身份来源','商城员工')+go('查看权限矩阵','matrix'),'',true);break;
case 'event':{let [time,a,k,m,t,tokens]=events[i];show('调用详情',identity('pulse',m,a)+info('状态',status(i))+info('调用时间',time)+info('类型',k)+info('响应耗时',t)+info('Token',tokens)+`<h3>响应摘要</h3><pre>${JSON.stringify({status:i===5?'timeout':'ok',duration:t,agent:a},null,2)}</pre>`,'',true);break}
case 'doc':show('文档详情',identity('file',fileList()[i],folders[folderIndex])+info('状态',i===5?badge('失败','bad'):i===4?badge('解析中','warn'):badge('已索引'))+(i===5?'<p class="textbad">图片解析失败，请检查图片解析模型。</p>'+(canMaintain('reindex')?btn('重新索引','saved'):''):i===4?'<progress class="wide" max="100" value="65"></progress>':`<h3>分段预览</h3><pre>${knowledgeExample().answer}</pre>`),'',true);break;
case 'upload':show('上传文档',`<label class="drop">${ic('sendfile',28)}点击选择本地文档<input hidden type="file" multiple onchange="this.nextElementSibling.textContent=Array.from(this.files,x=>x.name).join('、')"><small>仅预览文件名，不上传内容</small></label>`,'完成预览');break;
case 'retrieve':if(pageId==='retrieval')break;show('检索测试',field('检索问题',knowledgeExample().question)+btn('检索','result','search','pri')+'<p class="note">检索范围 · '+folders[folderIndex]+'</p>','',true);break;
case 'result':if(pageId==='retrieval')break;show('召回结果',info(fileList()[1],badge('0.92'))+`<p>${knowledgeExample().answer}</p>`+info(fileList()[0],badge('0.85')),'',true);break;
case 'dates':show('时间范围',field('起始时间','2026-12-12 00:00')+field('结束时间','2026-12-12 23:59'),'应用');break;
case 'publish':show('确认发布',`将在当前预览中发布「${insideEditor()?agents[agentIndex][1]:flows[flowIndex]}」。`,'确认发布');break;
case 'run':{const f=pageId==='workflows'||pageId==='canvas';show(f?'工作流运行结果':'工具测试',badge('运行成功')+(f?nodes.map((n,j)=>info(n[3],['4 ms','128 ms','1,246 ms','2 ms'][j])).join(''):info('HTTP 状态','200 OK')+info('耗时','312 ms'))+'<pre>{\n  "status": "success"\n}</pre>','',true);break}
case 'test':toast('模型连接正常 · 示例结果');break;
case 'minus':case 'plus':zoom=Math.max(.25,Math.min(1.75,zoom+(kind==='minus'?-.1:.1)));drawGraph();break;
case 'fit':fit();break;
case 'saveAgentDemo':retrievalDemo.saveAgent();break;
case 'saved':case 'done':case 'join':toast('预览完成，未写入业务数据');break;
}}
document.addEventListener('click',e=>{const target=e.target.closest('[data-go-page],[data-do]');if(target){if(target.dataset.goPage){popup.close();navigate(target.dataset.goPage)}else perform(target.dataset.do,target)}});
document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(!popup.open&&!$('#mask').classList.contains('on'))quickFind()}if(e.target.matches('#compose textarea')&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#compose').requestSubmit()}});
document.addEventListener('submit',e=>{e.preventDefault();if(e.target.id!=='compose')return;let input=$('#compose textarea');let text=input.value.trim();if(!text)return;input.value='';let msgs=$('#messages');msgs.querySelector('.empty')?.remove();msgs.insertAdjacentHTML('beforeend',`<div class="bubble">${esc(text)}</div><div class="reply"><span class="mark">A</span><div>正在生成…</div></div>`);let response=msgs.lastElementChild.lastElementChild;let copy='这是离线对话预览。正式接入后，智能体会结合已授权的知识库、工具与工作流回答你的问题。';let n=0;const frame=()=>{if(!response.isConnected)return;n+=2;response.textContent=copy.slice(0,n);msgs.parentElement.scrollTop=msgs.parentElement.scrollHeight;if(n<copy.length)setTimeout(frame,35)};setTimeout(frame,250)});
let drag=null;
document.addEventListener('pointerdown',e=>{let node=e.target.closest('[data-node]');if(!node)return;activeNode=+node.dataset.node;let [x,y]=nodes[activeNode];drag={x,y,sx:e.clientX,sy:e.clientY};nodePane();drawGraph()});
document.addEventListener('pointermove',e=>{if(drag&&$('.graph')){let node=nodes[activeNode];node[0]=Math.max(10,drag.x+(e.clientX-drag.sx)/zoom);node[1]=Math.max(10,drag.y+(e.clientY-drag.sy)/zoom);drawGraph()}});
for(const name of ['pointerup','pointercancel','blur'])window.addEventListener(name,()=>drag=null);
renderAll();paint(location.hash.slice(1)||'retrieval');
document.addEventListener('keydown',e=>{
 if(['Enter',' '].includes(e.key)&&e.target.matches('[data-fold],.ws,#eff,#viewdiff')){e.preventDefault();e.target.click()}
});
$('#collapse').setAttribute('aria-expanded',!$('#app').classList.contains('collapsed'));
