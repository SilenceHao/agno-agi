// Both editing directions share the same saved grants. Inputs hold unsaved edits.
const knowledgeLevels = ['无权限', '查看与检索', '可维护'];
Object.assign(IC, {
  more:'<path stroke-width="3" d="M5 12h.01M12 12h.01M19 12h.01"/>',
  pencil:'<path d="m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/>',
  undo:'<path d="m8 4-5 5 5 5M3 9h12a6 6 0 0 1 0 12h-3"/>'
});
const levelIcons = ['lock', 'book', 'pencil'];
const financeActions = ['wb.overview.view', 'res.knowledge.view', 'res.knowledge.test'];
for (const [id, name, desc, users, grant] of [
  ['finance', '财务部', '财务核算与费用审核', 4, financeActions],
  ['lead', '财务主管', '预算审批与资料维护', 2, [...financeActions, 'res.knowledge.upload', 'res.knowledge.reindex']]
]) {
  ROLES.push({id, name, desc, users, icon:'shield', tools:0, grant});
  state[id] = {base:new Set(grant), cur:new Set(grant)};
}

const grantsByFolder = [
  {tech:2, cs:1}, {cs:2, tech:1}, {finance:1, lead:2}, {tech:2}, {cs:2},
  {cs:1}, {finance:1, lead:1, tech:1, cs:1, default:1}, {default:1, cs:1}, {lead:2}
];
function syncFolderCounts() {
  for (const r of ROLES) r.dirs = grantsByFolder.filter(grants => grants[r.id]).length;
}
syncFolderCounts();

let previewRoleId = '';
let adminFolderIndex = folderIndex;
const canPreview = action => !previewRoleId || state[previewRoleId].base.has('res.knowledge.' + action);
const canMaintain = (action, index=folderIndex) => !previewRoleId || (grantsByFolder[index][previewRoleId]===2 && canPreview(action));
const publishedFolders = folders.map(()=>true);
function knowledgeExample() {
  const samples = {
    0:['项目验收需要准备哪些资料？','项目验收需准备立项、建设与交付材料。'],
    2:['月度预算执行情况如何核对？','按成本中心核对预算与实际支出，并记录差异原因。'],
    3:['服务发布前需要检查什么？','核对接口版本、环境配置和部署清单。'],
    6:['如何申请系统访问权限？','通过办公平台提交申请，注明业务用途和使用期限。']
  };
  const [question,answer] = samples[folderIndex] || ['资料如何更新？','由资料负责人核对最新版本，记录变更后更新文档。'];
  return {question,answer};
}
function visibleKnowledgeFolders() {
  return folders.map((_, i) => i).filter(i => !previewRoleId || (canPreview('view') && grantsByFolder[i][previewRoleId]));
}
function updateKnowledgeBadge() {
  $('#nav [data-go-page="knowledge"] .bd').textContent = visibleKnowledgeFolders().length;
}
function previewPicker() {
  const roles = ROLES.map(r => `<option value="${r.id}" ${previewRoleId===r.id?'selected':''}>${r.name}</option>`);
  return `<label class="kb-picker">${ic('user',15)}角色预览
    <select id="kb-preview" aria-label="预览角色"><option value="">超级管理员</option>${roles.join('')}</select></label>`;
}
function knowledgeFolderRail(visible) {
  return `<aside class="rail kb-rail"><h2 class="between">知识库目录 <small>${visible.length}</small></h2>
    ${visible.map(i => `<div class="kb-directory">
      <button class="item ${i===folderIndex?'on':''}" data-do="folder:${i}" aria-pressed="${i===folderIndex}" title="${esc(folders[i])}">
        ${ic('folder')}<span>${esc(folders[i])}</span>
        ${previewRoleId?`<small>${grantsByFolder[i][previewRoleId]===2?'可维护':'只读'}</small>`:''}
      </button>
      <button class="icon-btn folder-more" data-do="folderMenu:${i}" aria-haspopup="dialog"
        aria-label="管理目录 ${esc(folders[i])}" title="管理目录">${ic('more',18)}</button>
    </div>`).join('')}
    ${canPreview('folder-create')?btn('新建目录','folderName','plus','wide'):''}</aside>`;
}
function openFolderMenu(index) {
  const hasFiles = fileList(index).length > 0;
  const published = publishedFolders[index];
  const count = Object.keys(grantsByFolder[index]).length;
  show(folders[index], `<div class="between"><span>发布状态</span>${published?badge('已发布'):badge('未发布','')}</div>
    ${!previewRoleId?btn('访问权限 · '+count,'knowledgeAccess:'+index,'shield'):''}
    ${btn('刷新目录','refreshFolders')}
    ${canMaintain('folder-publish',index)?btn(published?'停用知识库':'发布知识库','folderPublish:'+index):''}
    ${index===0?'<small>默认目录</small>':`<div class="inline">
      ${canMaintain('folder-update',index)?btn('重命名','folderName:'+index,'pencil') : ''}
      ${canMaintain('folder-delete',index)?`<button class="btn textbad" data-do="folderRemove:${index}" ${hasFiles?'disabled':''}>删除</button>
        ${hasFiles?'<small>删除前请先清空目录</small>':''}`:''}
    </div>`}`);
}
function editFolderName(index) {
  const create = index===undefined;
  show(create?'新建知识库目录':'重命名目录',field('目录名称',create?'':folders[index])
    + '<p class="textbad" role="alert" hidden></p>',create?'创建':'保存',false,'saveFolderName');
  const input = popup.querySelector('input');
  input.maxLength = 60;
  input.select();
  const save = popup.querySelector('[data-do="saveFolderName"]');
  save.removeAttribute('data-do');
  save.onclick = () => {
    const name = input.value.trim();
    const error = popup.querySelector('[role=alert]');
    if (!name || /[<>&]/.test(name) || folders.some((n,i)=>i!==index && n.toLowerCase()===name.toLowerCase())) {
      error.textContent = !name?'请输入目录名称。':/[<>&]/.test(name)?'目录名不能包含 <、> 或 &。':'已存在同名目录。';
      error.hidden = false;
      input.focus();
      return;
    }
    if (create) {
      folderIndex = folders.length;
      folders.push(name);
      grantsByFolder.push(previewRoleId?{[previewRoleId]:2}:{});
      publishedFolders.push(false);
      syncFolderCounts();
    } else folders[index] = name;
    paint(pageId);
    $('.kb-rail .on')?.scrollIntoView({block:'nearest', inline:'nearest'});
    toast(create?'已创建目录':'已重命名目录');
  };
  input.onkeydown = e => { if (e.key==='Enter' && !e.isComposing) save.click(); };
}
function removeDemoFolder(index) {
  if (index<initialFolderCount || fileList(index).length) return;
  folders.splice(index,1);
  grantsByFolder.splice(index,1);
  publishedFolders.splice(index,1);
  if (folderIndex>=index) folderIndex--;
  if (adminFolderIndex>=index) adminFolderIndex--;
  syncFolderCounts();
  paint(pageId);
  toast('已删除空目录');
}
function knowledge() {
  const visible = visibleKnowledgeFolders();
  if (visible.length && !visible.includes(folderIndex)) folderIndex = visible[0];
  const preview = previewRoleId ? `<div class="kb-preview-bar between wrap">
    <span class="inline">${ic('info')}仅预览该角色在知识库管理中的可见范围</span>
    <div class="inline wrap">${previewPicker()}${link('退出预览','exitPreview')}</div></div>` : '';
  const wrap = content => `<div class="box settings kb-page">${knowledgeFolderRail(visible)}
    <div class="stack">${preview}${content}</div></div>`;
  if (!visible.length) return wrap(empty('lock',canPreview('view')?'暂无可见知识库':'未开通知识库管理菜单',
    canPreview('view')?'该角色尚未获得任何知识库授权。':'请在工作台权限中开启「知识库管理 · 查看」。'));
  const grants = grantsByFolder[folderIndex];
  const actions = (previewRoleId?'':previewPicker()+btn('访问权限 · '+Object.keys(grants).length,'knowledgeAccess','shield'))
    + (canPreview('test') && publishedFolders[folderIndex] && fileList().length?btn('检索测试','retrieve','search'):'')
    + (canMaintain('upload')?btn('上传文档','upload','sendfile','pri'):'');
  const title = `${esc(folders[folderIndex])} ${folderIndex===2?badge('机密','bad'):''}${publishedFolders[folderIndex]?'':badge('未发布','')}`;
  const documents = fileList().map((name,i) => [identity('file',name),[2.8,3.1,0.6,1.8,1.2,4.3][i]+' MB',
    [144,83,18,96,'—','—'][i],i===5?badge('失败','bad'):i===4?badge('解析中','warn'):badge('已索引'),
    '12 月 '+(12-i)+' 日',link(i===5?'查看原因':'查看详情','doc:'+i)]);
  const header = head(title, `${documents.length} 份文档 · bge-m3`, actions);
  if (!documents.length) return wrap(header+empty('folder','暂无文档',previewRoleId?'该目录中还没有文档。':'可通过「访问权限」为角色分配此目录。'));
  return wrap(header
    + `<div class="barrow">${search('搜索文档')}${seg(['全部','已索引','解析中','失败'])}</div>`
    + table(['文档名称','大小','分段','索引状态','更新时间','操作'], documents));
}

function grantEditor(byRole, index = folderIndex) {
  const subject = byRole?'知识库':'角色';
  const items = byRole ? folders.map((name,i) => [i, esc(name), 'folder', grantsByFolder[i][cur] || 0])
    : ROLES.map(r => [r.id, r.name, r.icon, grantsByFolder[index][r.id] || 0, r.users+' 人']);
  const rows = items.map(([id, name, icon, level, note]) => `
    <div class="kb-line" data-level="${level}" data-target="${id}">
      <span class="inline">${ic(icon)}<b>${name}</b>${note?`<small>${note}</small>`:''}</span>
      <div class="kb-options" role="radiogroup" aria-label="${name}">
        ${knowledgeLevels.map((label,n) => `<label><input type="radio" name="grant-${id}" value="${n}" ${level===n?'checked':''}>
          <span>${ic('check',14,2.6)}${label}</span></label>`).join('')}
      </div>
    </div>`).join('');
  return `<section class="kb-editor" data-mode="${byRole?'role':'folder'}" data-folder="${index}">
    <div class="kb-tools between wrap">
      <label class="field">${ic('search')}<input type="search" placeholder="搜索${subject}" aria-label="搜索${subject}"></label>
      <label class="inline"><input type="checkbox">仅看已授权</label>
    </div>
    <div class="kb-summary between wrap" aria-live="polite"><b>${subject}权限</b>
      <div class="inline wrap">${knowledgeLevels.map((label,n)=>`<span class="kb-total" data-total="${n}">${label} <b></b></span>`).join('')}</div>
    </div>
    <div class="kb-batch between wrap" role="group" aria-label="批量设置">
      <span data-scope></span>
      <div class="inline">${knowledgeLevels.map((label,n)=>`<button class="btn sm" data-batch="${n}">${ic(levelIcons[n],14)}${label}</button>`).join('')}</div>
    </div>
    <div class="kb-lines">${rows}<p class="kb-no-match" hidden>没有匹配项，请调整搜索或筛选条件。</p></div>
    <div class="kb-note">${ic('info')}<div>文档继承知识库权限。可维护包含查看与检索，上传、删除等还需对应的工作台权限。多个角色的授权取并集，超级管理员始终可访问。</div></div>
    <footer><span data-changes role="status"></span>
      <button class="link" data-undo hidden>${ic('undo',14)}撤销批量操作</button>
      <button class="btn" data-reset>${byRole?'撤销更改':'取消'}</button>
      <button class="btn pri" data-save disabled>保存授权</button>
    </footer>
  </section>`;
}
function knowledgeRolePane() {
  return `<div class="kb-role-pane">${grantEditor(true)}</div>`;
}
function openKnowledgeAccess(index = folderIndex) {
  show('访问权限', `<div class="between">${identity('book',esc(folders[index]),fileList(index).length+' 份文档 · 按角色授权')}
    ${index===2?badge('机密','bad'):''}</div>${grantEditor(false,index)}`, '', true);
  popup.classList.add('kb-drawer');
  refreshGrantEditor(popup.querySelector('.kb-editor'));
}
function refreshGrantEditor(editor) {
  const query = editor.querySelector('[type=search]').value.trim().toLowerCase();
  const grantedOnly = editor.querySelector('[type=checkbox]').checked;
  const counts = [0,0,0];
  let visible=0, changes=0, lostMaintenance=0;
  for (const row of editor.querySelectorAll('.kb-line')) {
    const level = Number(row.querySelector(':checked').value);
    const changed = level !== Number(row.dataset.level);
    row.classList.toggle('modified', changed);
    row.hidden = (grantedOnly && !level) || !row.querySelector('b').textContent.toLowerCase().includes(query);
    if (!row.hidden) visible++;
    counts[level]++;
    if (changed) changes++;
    if (changed && row.dataset.level==='2') lostMaintenance++;
  }
  editor.querySelector('.kb-no-match').hidden = visible>0;
  editor.querySelectorAll('[data-total]').forEach(item => item.querySelector('b').textContent=counts[item.dataset.total]);
  const subject = editor.dataset.mode==='role'?'知识库':'角色';
  const scope = query || grantedOnly ? `筛选结果 · ${visible} 项` : `全部${subject} · ${visible} 项`;
  editor.querySelector('[data-scope]').textContent = `批量设置 · ${scope}`;
  for (const button of editor.querySelectorAll('[data-batch]')) {
    button.disabled = !visible;
    button.title = `将${scope}设为「${knowledgeLevels[button.dataset.batch]}」`;
  }
  editor.querySelector('[data-changes]').textContent = changes ? `${changes} 项待保存` + (lostMaintenance?` · ${lostMaintenance} 项移除维护权`:'') : '已保存';
  editor.querySelector('[data-save]').disabled = !changes;
  if (editor.dataset.mode==='role') editor.querySelector('[data-reset]').disabled = !changes;
}
function batchGrant(editor, level) {
  const previous = [];
  for (const row of editor.querySelectorAll('.kb-line:not([hidden])')) {
    const current = row.querySelector(':checked');
    if (current.value === level) continue;
    previous.push(current);
    row.querySelector(`[value="${level}"]`).checked = true;
  }
  if (!previous.length) return;
  const undo = editor.querySelector('[data-undo]');
  undo.hidden = false;
  undo.onclick = () => {
    for (const input of previous) input.checked = true;
    undo.hidden = true;
    refreshGrantEditor(editor);
  };
  refreshGrantEditor(editor);
}
document.addEventListener('input', e => {
  const editor = e.target.closest('.kb-editor');
  if (!editor) return;
  if (e.target.type==='radio') editor.querySelector('[data-undo]').hidden = true;
  refreshGrantEditor(editor);
});
document.addEventListener('change', e => {
  if (e.target.id!=='kb-preview') return;
  if (!previewRoleId) adminFolderIndex=folderIndex;
  previewRoleId=e.target.value;
  if (!previewRoleId) folderIndex=adminFolderIndex;
  paint(pageId);
  $('#kb-preview').focus();
});
document.addEventListener('click', e => {
  const editor = e.target.closest('.kb-editor');
  if (!editor) return;
  const batch = e.target.closest('[data-batch]');
  if (batch) return batchGrant(editor,batch.dataset.batch);
  if (!e.target.closest('[data-save],[data-reset]')) return;
  editor.querySelector('[data-undo]').hidden = true;
  const byRole = editor.dataset.mode==='role';
  const index = Number(editor.dataset.folder);
  if (e.target.closest('[data-reset]')) {
    if (!byRole) return popup.close();
    for (const row of editor.querySelectorAll('.kb-line')) row.querySelector(`[value="${row.dataset.level}"]`).checked=true;
    refreshGrantEditor(editor);
    return;
  }
  for (const row of editor.querySelectorAll('.kb-line')) {
    const target = row.dataset.target;
    const grants = grantsByFolder[byRole ? Number(target) : index];
    const roleId = byRole ? cur : target;
    const level = Number(row.querySelector(':checked').value);
    if (level) grants[roleId] = level;
    else delete grants[roleId];
    row.dataset.level = String(level);
  }
  syncFolderCounts();
  if (byRole) {
    renderHead();
    refreshGrantEditor(editor);
  } else {
    popup.close();
    if (folderIndex===index) {
      const count = Object.keys(grantsByFolder[index]).length;
      $('[data-do="knowledgeAccess"]').lastChild.textContent = '访问权限 · '+count;
    }
  }
  toast('已保存知识库授权 · 仅本次预览有效');
});
