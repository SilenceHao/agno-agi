from pathlib import Path
import re, json,ast,sys
here=Path(__file__).resolve().parent
root=here.parent.parent/'platform-resource-decoupling'
def read(p):return p.read_text(encoding='utf-8-sig')
styles = read(here/'system.css') + '\n' + read(here/'retrieval.css')
scripts = '\n'.join(read(here/name) for name in ('pages.js', 'knowledge.js', 'retrieval.js', 'events.js'))
output = here.parent/'index.html'
# Refresh the standalone demo without the original designer HTML or live app checkout.
if '--refresh' in sys.argv:
    shell = read(output)
    css_start = shell.index(':root{color-scheme:dark;')
    css_end = shell.index('</style>', css_start)
    code_start = shell.index('const esc=v=>', css_end)
    code_end = shell.rindex('</script>')
    output.write_text(shell[:css_start]+styles+'\n'+shell[css_end:code_start]+scripts+'\n'+shell[code_end:], encoding='utf-8')
    raise SystemExit
s=read(Path(r'E:\Download\角色权限页重设计.html'))
admin=read(root/'templates/admin.html')
nav=[]
for group in admin.split('<div class="nav-group"')[1:]:
 items=re.findall(r'data-view="([^"]+)" data-title="([^"]+)".*?href="#i-([^"\s]+)',group)
 nav.append(items)
assert sum(map(len,nav))==18
model=next(ast.literal_eval(n.value) for n in ast.parse(read(root/'rbac_admin.py')).body if isinstance(n,ast.Assign) and getattr(n.targets[0],'id','')=='WORKBENCH_PERMISSION_TREE')
s=s.replace('</style>', styles+'\n</style>')
s=s.replace('<div class="stage">','<div class="stage" id="roleStage">').replace('</section>','<div id="view" class="stage" hidden></div>\n  </section>',1)
s=s.replace('<div class="gs">','<button class="gs" id="find">').replace('<kbd>⌘ K</kbd></div>','<kbd>Ctrl K</kbd></button><button class="btn ghost" data-go-page="chat" id="toChat">智能体对话</button>')
s=s.replace('个人部署 · 管理员','离线预览 · 示例数据').replace('<div class="me">','<button class="me" id="account">').replace('超级管理员</small></div></div>','超级管理员</small></div></button>')
s=s.replace('<div class="toast" id="toast"></div>','<div class="toast" id="toast" role="status"></div><dialog id="popup" aria-labelledby="popupTitle"></dialog>')
s=s[:s.index('const NAV=')]+'const routeGroups='+json.dumps(nav,ensure_ascii=False)+';\nconst permissionData='+json.dumps(model,ensure_ascii=False)+';\n'+s[s.index('/* ---------- static icons'):]
s=s[:s.index('const V=')]+read(here/'base.js')+'\n'+s[s.index('const MODS='):]
s=s.replace("'res.kb.view'","'res.knowledge.view'").replace("'res.kb.upload'","'res.knowledge.upload'").replace("'agent.agent.","'agent.agents.").replace("'res.tool.view'","'res.tools.view'").replace("'res.all.view'","'res.resources.view'").replace("'wb.overview.view'","'wb.overview.view'").replace('! /','! /').replace('del|stop|disable|rollback','delete|stop|disable|rollback')
s=s.replace('if(tab!==\'perm\'){','if(tab!==\'perm\'){').replace('renderList();renderAnchor();renderSummary();renderFoot();','renderList();renderAnchor();renderSummary();renderFoot();')
s=s[:s.index('    const t=TABS.find')]+"""    ep.innerHTML=rolePane(tab);
    if(tab==='kb')refreshGrantEditor(ep.querySelector('.kb-editor'));
"""+s[s.index("    ep.style.display='flex'"):]
s=s.replace("$('#app').classList.toggle('collapsed')","toggleNav()")
s=s.replace("$('#seg').onclick", "$('#seg').onclick").replace('syncSeg();renderList()', 'syncSeg();renderList();renderAnchor()').replace('trim();renderList()', 'trim();renderList();renderAnchor()')
s=s.replace('s=>{\n    const all=s.mods.flatMap','s=>{\n    if(!visibleMods(s).length)return \'\';\n    const all=s.mods.flatMap')
s=s.replace('const all=s.mods.flatMap','const all=s.mods.flatMap').replace('const ms=modState(s.id,m);', 'if(m.locked)return `<div class="row"><b>${m.name}</b><span class="inline muted">${ic("lock",14)} 仅超级管理员可访问</span></div>`;\n        const ms=modState(s.id,m);')
s=s.replace('<span class="all" data-secall="${s.id}">全选${cbHtml(st)}</span>', '${all.length?`<button class="all" data-secall="${s.id}">全选${cbHtml(st)}</button>`:`<span class="all">${ic("lock",14)} 受限</span>`}').replace('${n} / ${all.length}</span>',"${all.length?n+' / '+all.length:''}</span>").replace('${n}/${all.length}</em>',"${all.length?n+'/'+all.length:'—'}</em>")
s=s.replace("${n===all.length?'full':''}","${all.length&&n===all.length?'full':''}")
s=s.replace('id="eff"','id="eff" role="button" tabindex="0"').replace('class="mask" id="mask"','class="mask" id="mask"').replace('<div class="sec-h" data-fold=', '<div class="sec-h" data-fold=' )
s=s[:s.rindex('renderAll();')]+scripts+'\n</script>\n</body>\n</html>\n'
s=s.replace('agent.agents.test','agent.agents.model_test').replace('res.knowledge.upload','res.knowledge.upload')
s=s.replace("const all=s.mods.flatMap","const all=mods.flatMap",1)
s=s.replace("const keys=s.mods.flatMap","const keys=visibleMods(s).flatMap")
s=s.replace("const st=n===0", "const st=n===0")
s=s.replace("const m=SECTIONS.find(s=>s.id===sid).mods.find(x=>x.id===mid);", "const m=SECTIONS.find(s=>s.id===sid).mods.find(x=>x.id===mid);")
s=s.replace('data-fold="${s.id}"','data-fold="${s.id}" tabindex="0" aria-expanded="${!closed.has(s.id)}"')
s=s.replace('id="viewdiff"','id="viewdiff" role="button" tabindex="0"')
s=s.replace('class="ws"','class="ws" tabindex="0" role="button"')
s=s.replace("renderList();$('#scroll').scrollTo", "renderList();$('#scroll').scrollTo")
s=s.replace('const all=s.mods.flatMap','const all=visibleMods(s).flatMap')
s=s.replace("if(kw&&!(m.name", "if(kw&&!(s.name+m.name")
s=s.replace("renderHead();renderBody()};","renderHead();renderBody();$('#tabs .on').scrollIntoView({block:'nearest',inline:'nearest'})};")
s=s.replace("let cur=ROLES", "let cur=ROLES")
s=s.replace('<html lang="zh-CN" data-theme="dark">','<html lang="zh-CN" data-theme="dark">\\n'.rstrip('\\n'))
s=s.replace('<head>',"""<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">""")
(here.parent/'index.html').write_text(s,encoding='utf-8')
