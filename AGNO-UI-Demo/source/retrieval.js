function retrieval(){return retrievalDemo.render()}

const retrievalDemo = (()=>{
  Object.assign(IC,{
    tune:'<path d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h2m4 0h12"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="7" cy="18" r="2"/>',
    rank:'<path d="M4 5h9M4 11h6M4 17h3M17 5v14m-4-4 4 4 4-4"/>',
    filter:'<path d="M3 4h18l-7 9v6l-4 2v-8z"/>'
  })
  const rerankerModel='BAAI/bge-reranker-v2-m3'
  const modelLabel=()=>rerankerModel
  const policies=[
    ['默认检索策略','全局适用于所有智能体，统一管理知识库检索参数。','tune',5,4,.9,true,false]
  ].map(([name,description,icon,results,factor,distance,expand,rerank])=>{
    const saved={results,factor,distance,expand,rerank}
    return {name,description,icon,updated:'12-15 14:32',saved,draft:{...saved}}
  })
  let pane='config', filter='', stage=5, trace=null, debugMode='single'
  const current=()=>policies[0]
  const changed=p=>Object.keys(p.saved).filter(k=>p.draft[k]!==p.saved[k]).length
  const action=(key,label,icon='',style='btn')=>`<button type="button" class="${style}" data-rp="${key}">${icon?ic(icon,15):''}${label}</button>`
  const agentPicker=()=>`<div class="rp-readonly"><span>检索策略</span><b>${esc(current().name)}</b><small>全局适用，所有智能体统一使用。</small></div>`
  function saveAgent(){
    toast('智能体草稿已保存 · 仅本次预览')
  }
  function rail(){
    return `<aside class="rp-rail">
      <div class="between"><h2>检索策略 <small>${policies.length}</small></h2><button type="button" class="btn sm" disabled title="新增检索策略暂未开放">${ic('plus',15)}新建</button></div>
      <label class="field wide">${ic('search',15)}<input type="search" aria-label="搜索策略" id="rp-search" placeholder="搜索策略名称" value="${esc(filter)}"></label>
      <div class="rp-list">${policies.map(p=>`<button type="button" class="role on" aria-pressed="true" ${matches(p)?'':'hidden'}>
        <span class="rico">${ic(p.icon,18)}</span><span><b>${esc(p.name)}</b>
        <small>全局适用 · ${changed(p)?'未保存':p.saved.rerank?'重排序开启':'重排序关闭'}</small></span>
        <i class="rp-dot" title="全局生效"></i></button>`).join('')}
        <p class="muted" ${policies.some(matches)?'hidden':''}>未找到匹配的策略</p></div>
      <small class="rp-count">当前仅开放默认策略 · 全局适用</small></aside>`
  }
  const matches=p=>p.name.toLowerCase().includes(filter.trim().toLowerCase())
  function header(){
    const p=current()
    return `<div class="rp-heading between wrap"><div>
      <div class="inline"><h1>${esc(p.name)}</h1>${badge('全局适用','blue')}</div>
      <p class="note">${esc(p.description)}</p></div>
      <div class="inline wrap">${action('debug','检索调试','play','btn pri')}</div></div>
      <div class="tabs"><span class="tab on">策略配置</span>
      <small>更新于 ${p.updated}</small></div>`
  }
  const groups=[['base','基础检索','search'],['query','查询增强','tune'],['rank','重排序','rank']]
  const projected=d=>d.results*d.factor
  const finalLimit=d=>d.results
  const contentType=x=>x.image?'图片':'文本'
  const block=(title,icon,body)=>`<section class="rp-block"><h3>${ic(icon,16)}${title}</h3>${body}</section>`
  const retrievalModes=(compact=false)=>compact
    ?`<div class="rp-mode-current">${ic('flow',15)}<span>混合检索</span><small>当前实现 · 向量 + 全文（RRF）</small></div>`
    :`<div class="rp-modes" role="group" aria-label="检索方式">
      <div class="rp-mode current" aria-current="true">${ic('flow',17)}<span><b>混合检索</b><small>向量 + 全文 · RRF 融合</small></span><em>当前实现</em></div>
      <div class="rp-mode unavailable" aria-disabled="true">${ic('search',17)}<span><b>向量检索</b><small>仅按语义相似度召回</small></span><em>暂未开放</em></div>
      <div class="rp-mode unavailable" aria-disabled="true">${ic('filter',17)}<span><b>关键词检索</b><small>仅按关键词匹配召回</small></span><em>暂未开放</em></div>
    </div>`
  const sub=(key,body)=>`<div data-child="${key}">${body}</div>`
  const numeric=(d,key,label,min,max,step=1)=>`<input class="control" type="number" aria-label="${label}" data-param="${key}" required ${min==null?'':`min="${min}" max="${max}"`} step="${step}" value="${d[key]}">`
  function numberRow(d,key,label,note,min,max,step=1,slider=false){
    const range=slider&&pane!=='debug'?`<input class="rp-range" aria-label="调节${label}" data-slider="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${d[key]}" style="--progress:${(d[key]-min)*100/(max-min)}%">`:''
    return `<div class="rp-num ${range?'rp-with-range':''}"><span>${label}<small>${note}</small></span>${range}${numeric(d,key,label,min,max,step)}</div>`
  }
  function toggleRow(d,key,label,note){
    return `<label class="rp-num"><span>${label}<small>${note}</small></span><input type="checkbox" class="switch" role="switch" data-param="${key}" aria-label="${label}" ${d[key]?'checked':''}></label>`
  }
  const selectRow=(d,key,label,list)=>`<label class="rp-num rp-select"><span>${label}</span><select required data-param="${key}" aria-label="${label}">${list.map(([id,name])=>`<option value="${esc(id)}" ${String(d[key])===id?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`
  function dependent(d,key){
    switch(key){
      case 'rerank':return d.rerank?`<div class="rp-readonly"><span>当前重排模型</span><b>${esc(modelLabel())}</b><small>服务地址由 KNOWLEDGE_RERANKER_URL 环境变量提供，候选最多 50 条。</small></div>`:''
    }
    return ''
  }
  function groupFields(d,id,compact=false){
    switch(id){
      case 'base':return block('检索方式','search',retrievalModes(compact)+`<p class="rp-fixed">混合检索分别执行向量检索与全文检索，再按 RRF 分数融合排序。全文索引不可用时，系统会降级为向量检索。</p>`)+
        block('召回与阈值','tune',numberRow(d,'results','最大召回分段数','最终提供给模型的分段上限。',1,20,1,true)+
        numberRow(d,'factor','候选召回倍数','<span data-hint="cap"></span>',1,10,1,true)+
        numberRow(d,'distance','最大余弦距离','向量候选超过阈值后会被过滤。',0,2,.01,true)+
        `<p class="rp-fixed">召回不足时系统会自动放宽一次距离阈值，幅度固定为 0.30。</p>`)
      case 'query':{
        const expand=toggleRow(d,'expand','口语化查询扩展','保留原始问题，并补充规范化的检索表达式。')
        return block('查询处理','tune',expand+'<small class="rp-limit">独立测试只验证检索问题及扩展表达式，不读取正式对话上下文。</small>')+
          block('处理示例','chat','<div data-hint="rewrite" class="rp-example"></div>')
      }
      case 'rank':return block('重排序','rank',toggleRow(d,'rerank','启用重排序','使用环境变量配置的重排服务对候选重新排序。')+sub('rerank',dependent(d,'rerank')))
    }
  }
  function allConfigFields(d){
    return block('检索方式','search',retrievalModes()+`<p class="rp-fixed">混合检索分别执行向量检索与全文检索，再按 RRF 分数融合排序。全文索引不可用时，系统会降级为向量检索。</p>`)+
      block('召回与阈值','tune',numberRow(d,'results','最大召回分段数','最终提供给模型的分段上限。',1,20,1,true)+
      numberRow(d,'factor','候选召回倍数','<span data-hint="cap"></span>',1,10,1,true)+
      numberRow(d,'distance','最大余弦距离','向量候选超过阈值后会被过滤。',0,2,.01,true)+
      `<p class="rp-fixed">召回不足时系统会自动放宽一次距离阈值，幅度固定为 0.30。</p>`)+
      block('查询增强','tune',toggleRow(d,'expand','口语化查询扩展','保留原始问题，并补充规范化的检索表达式。')+
      `<small class="rp-limit">独立测试只验证检索问题及扩展表达式，不读取正式对话上下文。</small><div data-hint="rewrite" class="rp-example"></div>`)+
      block('重排序','rank',toggleRow(d,'rerank','启用重排序','使用环境变量配置的重排服务对候选重新排序。')+sub('rerank',dependent(d,'rerank')))
  }
  function controls(d,compact=false){
    if(!compact)return allConfigFields(d)
    return groups.map(([id,label,icon])=>`<details name="rp-trial-group"><summary>${ic(icon,15)}${label}<small data-hint="${id}Summary"></small>${ic('chev',14)}</summary>${groupFields(d,id,true)}</details>`).join('')
  }
  function hints(d){
    const entries={
      baseSummary:`混合 · ${d.results} × ${d.factor}`,
      querySummary:d.expand?'扩展开启':'扩展关闭',
      rankSummary:d.rerank?'已开启':'已关闭',
      cap:`每个查询最多取 ${d.results} × ${d.factor} = ${projected(d)} 条。`,
      rewrite:info('原始问题','产品操作手册包含哪些登录步骤？')+
        info('检索问题','产品操作手册包含哪些登录步骤？')+
        info('补充表达式',d.expand?'产品操作手册 登录步骤 操作流程':'已关闭')
    }
    view.querySelectorAll('[data-hint]').forEach(el=>el.innerHTML=entries[el.dataset.hint])
  }
  function pipeline(d){
    const steps=[
      ['search','查询处理',d.expand?'原文 + 查询扩展':'原始问题'],
      ['db','向量检索',`距离召回 · 每路最多 ${projected(d)} 条`],
      ['filter','全文检索与 RRF','全文候选 · RRF 常数 60 · 去重融合'],
      ['history','阈值与回退',`距离 ≤ ${d.distance.toFixed(2)} · 不足时一次 +0.30`],
      ['rank','重排序',d.rerank?`${esc(modelLabel())} · 最多送入 50 条`:'已关闭 · 沿用 RRF 排序'],
      ['check','最终召回',`最多 ${finalLimit(d)} 个分段`]
    ]
    return `<h3>${ic('flow',16)}检索流程预览</h3>${steps.map(([icon,label,note])=>`<div class="rp-step"><i>${ic(icon,16)}</i><div>${label}<small>${note}</small></div></div>`).join('')}
      <p class="muted inline">${ic('lock',14)}仅检索已授权、已发布的内容</p>`
  }
  function footer(){
    const n=changed(current())
    return `<footer class="foot ${n?'dirty':''}"><span class="inline muted">${ic(n?'info':'check',15)}${n?`${n} 项未保存 · 保存后全局生效`:'当前配置已保存 · 全局适用'}</span>
      <div class="r">${action('undo','撤销更改')}${action('save','保存更改','check','btn pri')}</div></footer>`.replaceAll('data-rp=',(n?'':'disabled ')+'data-rp=')
  }
  function render(){
    queueMicrotask(()=>hints(pane==='debug'?trial:current().draft))
    if(pane==='debug')return debug()
    const content=`<div class="rp-scroll"><div class="rp-config"><div class="stack rp-options">${controls(current().draft)}</div><aside class="rp-block rp-flow">${pipeline(current().draft)}</aside></div></div>${footer()}`
    return `<div class="box rp-page">${rail()}<section class="rp-main">${header()}${content}</section></div>`
  }
  // Source positions and scores are illustrative, scoped to the offline preview.
  const scopes=['全部示例知识库','项目资料库','产品操作手册','制度与流程']
  const samples=[
    [1,'南粤集采系统建设方案.pdf','2.1 功能架构','南粤集采系统由采购管理、供应商管理和订单管理三个核心模块组成。',.218,7.482],
    [1,'数字国资平台总体设计.docx','3.2 系统模块','数字国资平台的系统模块包括资产监管、产权登记和档案管理。',.243,-5.409],
    [2,'南粤集采操作手册.pdf','1.2 模块导航','登录南粤集采后，首页导航按采购、供应商和订单三个业务模块划分。',.285,6.913],
    [1,'南粤分析汇产品介绍.pdf','1.1 产品概述','南粤分析汇提供数据看板、专题分析及报表管理模块。',.311,-2.283],
    [1,'南粤集采系统建设方案.pdf','2.2 采购管理','采购管理模块支持需求申报、采购计划编制、询价与定标。',.325,5.822],
    [2,'南粤集采操作手册.pdf','4.1 供应商准入','供应商管理模块负责准入审核、资质维护和供应商绩效评价。',.378,5.364],
    [2,'福利集采平台用户指南.pdf','2.4 商城配置','福利集采统一管理平台分为商城配置、商城营销、商城管理三层。',.412,-1.613],
    [1,'南粤集采验收报告.docx','3.1 验收范围','南粤集采的订单管理模块覆盖下单、履约跟踪及结算核对。',.455,4.991],
    [3,'采购管理办法.pdf','第八条 采购审批','采购申请人须填写采购事由，提交部门负责人审核。',.592,.157],
    [1,'项目交付规范.pdf','2.1 范围','项目交付时需提供实施计划、测试报告和验收记录。',.698,-3.712],
    [3,'报销管理制度.pdf','第三条 差旅','差旅报销需提交行程单、差旅申请与发票。',.818,-6.239],
    [2,'账号使用说明.pdf','1.1 登录','首次使用请重设密码，并确认个人信息。',.947,-7.526]
  ].map(([scope,file,section,body,distance,score],id)=>({id,scope,file,section,body,distance,score,image:id===2||id===7}))
  // Paragraphs belong to the offline fixtures, including the source positions.
  const paragraphs=[
    [12,6,'采购管理负责从计划申报到定标的流程。供应商管理维护企业资质和准入信息。订单管理承接中标结果，跟踪履约、签收与结算。三者通过采购项目编号关联。'],
    [27,14,'资产监管汇总各单位的资产台账，产权登记记录权属变动，档案管理负责归集审批材料及历史凭证。'],
    [4,2,'选择模块后，左侧菜单显示该模块下的可用功能。用户可从首页待办进入需要处理的业务单据。'],
    [3,2,'管理人员可按组织、时间范围筛选经营指标，并将专题分析结果导出为报表。'],
    [14,7,'采购人提交需求后，业务负责人审批采购计划。计划通过后，采购人可发起询价并登记定标结果。'],
    [33,16,'供应商提交营业执照和资质证明后，审核人员可以在准入列表查看申请并登记审核意见。'],
    [9,5,'管理员在商城配置中维护基础信息，在商城营销中设置活动，在商城管理中处理日常业务。'],
    [18,8,'验收人员按项目核对订单明细，确认收货、验收和结算状态能够在订单详情中追溯。'],
    [8,3,'审批意见通过后，采购经办人根据申请金额及采购类别选择相应的采购方式。'],
    [5,3,'交付清单由项目经理整理，验收人员核对版本后归档。'],
    [6,2,'经办人应在提交前核对出差日期、行程与票面信息。'],
    [2,1,'确认后可进入工作台，在个人设置中维护联系方式。']
  ]
  const original=x=>`${x.body}\n${paragraphs[x.id][2]}`
  const position=x=>`第 ${paragraphs[x.id][0]} 段 · 第 ${paragraphs[x.id][1]} 页`
  const example='南粤集采系统一共有几个模块？'
  const dialogueFollowUp='一共有几个模块？'
  const dialogueExample=[
    {user:'南粤分析汇主要提供什么能力？',assistant:'南粤分析汇提供数据看板、专题分析及报表管理模块。'},
    {user:'专题分析结果怎么查看？',assistant:'管理人员可按组织、时间范围筛选经营指标，并将专题分析结果导出为报表。'}
  ]
  let trial,query=example,scope=0,dialogue=dialogueExample.map(turn=>({...turn}))
  function vectorCandidates(d,question){
    const clean=question.replace(/^(请问|麻烦问下|我想知道|帮我查一下)/,'').replace(/[？?。]+$/,'')
    const seeded=clean===example.slice(0,-1)
    const expanded=d.expand?(seeded?'南粤集采系统 功能模块 数量':clean):''
    const queries=[...new Set([question,expanded].filter(Boolean))]
    const terms=[...new Set((clean.toLowerCase().match(/[a-z0-9_]+|[\u3400-\u9fff]{2,}/g)||[]).flatMap(term=>/[\u3400-\u9fff]/.test(term)?Array.from({length:term.length-1},(_,i)=>term.slice(i,i+2)):[term]))]
    const rows=samples.filter(x=>!scope||scope===x.scope).map(x=>{
      const hits=terms.filter(t=>(x.file+x.section+original(x)).toLowerCase().includes(t)).length
      const distance=seeded?x.distance:Math.max(.08,1.12+x.distance/4-hits*.32)
      return {...x,distance,score:seeded?x.score:hits*3-x.distance*4,textHits:hits}
    })
    const vectorRows=[...rows].sort((a,b)=>a.distance-b.distance).slice(0,projected(d))
    const textRows=[...rows].sort((a,b)=>b.textHits-a.textHits||a.distance-b.distance).slice(0,projected(d))
    const merged=new Map()
    vectorRows.forEach((x,i)=>merged.set(x.id,{...x,vectorRank:i+1,fulltextRank:null}))
    textRows.forEach((x,i)=>{
      const entry=merged.get(x.id)||{...x,vectorRank:null,fulltextRank:null}
      entry.fulltextRank=i+1
      merged.set(x.id,entry)
    })
    const raw=[...merged.values()].map(x=>{
      x.rrfScore=(x.vectorRank?1/(60+x.vectorRank):0)+(x.fulltextRank?1/(60+x.fulltextRank):0)
      x.ranks=[x.vectorRank,x.fulltextRank]
      return x
    }).sort((a,b)=>b.rrfScore-a.rrfScore)
    raw.forEach((x,i)=>{x.vector=i+1;x.distance=x.distance})
    return {queries,raw,hits:vectorRows.length+textRows.length,vectorRows,textRows}
  }
  function filterByDistance(d,raw){
    const first=raw.filter(x=>x.distance<=d.distance)
    const passed=[...first],rounds=[]
    let limit=d.distance
    if(passed.length<d.results&&limit<2){
      const next=Math.min(2,+(limit+.30).toFixed(2))
      const added=raw.filter(x=>x.distance>limit&&x.distance<=next)
      added.forEach(x=>x.round=1)
      rounds.push({limit:next,count:added.length})
      passed.push(...added)
      limit=next
    }
    passed.forEach((x,i)=>x.before=i+1)
    return {first,passed,rounds,limit}
  }
  function scoreCandidates(d,passed){
    const sent=d.rerank?passed.slice(0,50):[]
    const duration=sent.length?65+sent.length*8:0
    const timedOut=false
    const stop=false
    const reranked=sent.length>0
    const topN=sent.length
    const returned=reranked?[...sent].sort((a,b)=>b.score-a.score).slice(0,topN):[]
    returned.forEach((x,i)=>x.after=i+1)
    const ordered=reranked?returned:stop?[]:passed
    const perSource=new Map(),final=[]
    for(const x of passed){
      if(reranked&&!x.after)x.excluded=x.before>sent.length?'超出送入上限':'重排未返回'
    }
    for(const x of ordered){
      const count=perSource.get(x.file)||0
      if(final.length>=d.results)x.excluded='超出召回上限'
      else{
        perSource.set(x.file,count+1)
        final.push(x);x.finalRank=final.length
      }
    }
    return {sent,topN,timedOut,stop,reranked,returned,ordered,final,duration}
  }
  function contextualQuery(){
    const history=dialogue.map(turn=>({user:turn.user,assistant:turn.assistant}))
    const recent=history.slice(-3)
    const context=recent.flatMap(turn=>[turn.user,turn.assistant]).filter(Boolean).join('\n')
    const latestAssistant=[...dialogue].reverse().find(turn=>turn.assistant.trim())?.assistant.trim()||''
    const priorQuestions=recent.map(turn=>turn.user.trim()).filter(Boolean)
    const retrievalQuestion=[...priorQuestions,query.trim()].filter(Boolean).join(' ')
    return {context,retrievalQuestion,latestAssistant,history,used:priorQuestions.length>0}
  }
  function simulate(){
    const d={...trial},question=query.trim()
    const contextInfo=debugMode==='dialogue'?contextualQuery():null
    const retrievalQuestion=contextInfo?.retrievalQuestion||question
    const vectors=vectorCandidates(d,retrievalQuestion)
    const filtered=filterByDistance(d,vectors.raw)
    const ranked=scoreCandidates(d,filtered.passed)
    const times=[0,vectors.queries.length>1?8:2,22+vectors.hits*2,15,filtered.rounds.length*8,ranked.duration,1]
    const answer=debugMode==='dialogue'?dialogueAnswer(ranked.final,contextInfo):null
    const answerTime=debugMode==='dialogue'?460:0
    return {d,question,retrievalQuestion,contextInfo,answer,answerTime,scope,policy:current().name,...vectors,...filtered,...ranked,times,total:times.reduce((a,b)=>a+b)+answerTime}
  }
  function dialogueAnswer(final,contextInfo){
    if(!final.length)return {text:'当前检索范围内没有找到足够相关的知识片段，暂时无法基于资料回答。',sources:[]}
    const analysis=final.find(item=>item.file.includes('南粤分析汇'))
    if(contextInfo?.used&&analysis){
      return {text:'结合前文关于南粤分析汇的讨论，检索资料显示它包含数据看板、专题分析和报表管理 3 个模块。',sources:[analysis]}
    }
    return {text:`根据检索到的资料，${final.slice(0,2).map(item=>item.body).join(' ')}`,sources:final.slice(0,2)}
  }
  function historyEditor(){
    return dialogue.map((turn,index)=>`<article class="rp-turn">
      <div class="between"><span class="rp-turn-label">第 ${index+1} 轮</span><button type="button" class="link rp-remove-turn" data-rp="remove-turn:${index}" aria-label="删除第 ${index+1} 轮">移除</button></div>
      <label class="form"><span>用户</span><textarea data-history="${index}:user" rows="2" maxlength="500">${esc(turn.user)}</textarea></label>
      <label class="form"><span>助手</span><textarea data-history="${index}:assistant" rows="2" maxlength="1000">${esc(turn.assistant)}</textarea></label>
    </article>`).join('')
  }
  function modeSwitch(){
    return `<div class="rp-mode-switch" role="group" aria-label="调试场景">
      <button type="button" data-rp="mode:single" aria-pressed="${debugMode==='single'}">${ic('search',14)}独立检索</button>
      <button type="button" data-rp="mode:dialogue" aria-pressed="${debugMode==='dialogue'}">${ic('chat',14)}正式对话调试</button>
    </div>`
  }
  function debug(){
    return `<div class="box rp-page rp-debug"><aside class="rp-rail">
      <div class="between">${action('config','返回策略','back','btn ghost')}</div>${modeSwitch()}
      <div class="rp-fields stack"><div class="rp-readonly"><span>检索策略</span><b>${esc(current().name)}</b><small>全局适用</small></div>
      <label class="form">测试范围<select id="rp-scope">${scopes.map((s,i)=>`<option value="${i}" ${i===scope?'selected':''}>${s}</option>`).join('')}</select></label>
      ${debugMode==='dialogue'?`<section class="rp-history">
        <div class="between"><h3>对话历史</h3><button type="button" class="link" data-rp="load-dialogue">载入示例</button></div>
        <p class="rp-history-note">编辑最近的多轮对话，观察上下文如何影响本次检索。</p>
        <div class="rp-turn-list">${historyEditor()}</div>
        <button type="button" class="btn sm rp-add-turn" data-rp="add-turn">${ic('plus',14)}添加一轮历史</button>
      </section>`:''}
      <label class="form">${debugMode==='dialogue'?'当前问题':'测试问题'}<textarea id="rp-query" rows="3" maxlength="500" required>${esc(query)}</textarea></label>
      <div class="between"><h3>临时参数</h3>${action('reset','恢复策略值','','link')}</div>
      <div class="rp-trial rp-options">${controls(trial,true)}</div>
      <small>${debugMode==='dialogue'?'对话历史仅用于本次离线调试，不会写入真实会话。':'独立检索不读取会话历史。'}临时调整只在调试台生效。</small></div>
      <div class="rp-run">${action('run',debugMode==='dialogue'?'运行对话调试':'运行检索测试','play','btn pri wide')}${action('apply','带回策略草稿','','btn wide')}</div>
      </aside><section class="rp-main">${report()}</section></div>`
  }
  const retrievalStages=['请求参数','查询处理','混合候选','阈值筛选','一次回退','重排序','最终召回']
  const stages=()=>debugMode==='dialogue'?['请求参数','对话上下文',...retrievalStages.slice(1),'模型回答']:retrievalStages
  function report(){
    const t=trace
    const labels=stages()
    const counts=debugMode==='dialogue'
      ?['快照',t.contextInfo?.used?'已补全':'未补全',t.queries.length,t.raw.length,t.first.length,t.rounds.length?'+'+(t.passed.length-t.first.length):'跳过',t.timedOut?'超时':t.reranked?t.returned.length:'跳过',t.stop?'中断':t.final.length,'回答']
      :['快照',t.queries.length,t.raw.length,t.first.length,t.rounds.length?'+'+(t.passed.length-t.first.length):'跳过',t.timedOut?'超时':t.reranked?t.returned.length:'跳过',t.stop?'中断':t.final.length]
    return `<div class="rp-heading between wrap"><div><div class="inline"><h1>检索调试</h1><span class="token">离线示例</span><span id="rp-stale" hidden>${badge('待重新运行','warn')}</span></div>
       <p class="note">${debugMode==='dialogue'?'正式对话调试':'独立检索'} · ${esc(t.policy)} · ${scopes[t.scope]} · ${esc(t.question)}</p></div>
      <div class="inline wrap"><span class="rp-time">${ic('clock',15)} 总耗时 <b>${t.total} ms</b></span></div></div>
      <nav class="rp-stages" aria-label="检索阶段">${labels.map((title,i)=>`<button data-rp="step:${i}" aria-pressed="${i===stage}">
       <span>${ic(stageIcon(title),15)}${title}</span><span><b>${counts[i]}</b><small>${typeof counts[i]==='number'?(title==='查询处理'?'组':'条'):''}</small><small>${stageTime(t,i)} ms</small></span></button>`).join('')}</nav>
      <div class="rp-report">${stageContents()}</div>`
  }
  function stageIcon(title){
    return ({'请求参数':'tune','对话上下文':'chat','查询处理':'search','混合候选':'db','阈值筛选':'filter','一次回退':'history','重排序':'rank','最终召回':'check','模型回答':'chat'})[title]||'check'
  }
  function stageTime(t,index){
    if(debugMode==='dialogue'){
      if(index===1)return 3
      if(index===8)return t.answerTime
      return `${t.times[index>1?index-1:index]||0}`
    }
    return `${t.times[index]||0}`
  }
  const outcome=x=>!x.before?'距离超限':x.excluded||`已召回 · 第 ${x.finalRank} 条`
  function rank(x){
    const diff=x.before-x.after
    return `<span class="rp-rank">${x.before} → <b>${x.after}</b> <small class="${diff>0?'up':''}">${diff?`${diff>0?'↑':'↓'}${Math.abs(diff)}`:'—'}</small></span>`
  }
  function snapshot(t){
    const d=t.d
    const params={query:t.question,scope:scopes[t.scope],method:'hybrid',results:d.results,overfetch_factor:d.factor,max_cosine_distance:d.distance,
      query_expansion:d.expand,reranking:d.rerank,
      ...(debugMode==='dialogue'?{conversation_history:t.contextInfo.history,retrieval_query:t.retrievalQuestion}:{}),
      ...(d.rerank?{reranker_service:'KNOWLEDGE_RERANKER_URL',candidate_limit:50,top_n:t.topN}:{})}
    return `<div class="rp-scroll rp-request">${block('测试范围','tune',info('策略',esc(t.policy))+info('测试问题',esc(t.question))+(debugMode==='dialogue'?info('会话历史轮数',dialogue.length)+info('上下文检索问题',esc(t.retrievalQuestion)):'')+info('检索方式','混合检索（向量 + 全文，RRF）')+info('范围',scopes[t.scope])+info('每路候选上限',`${d.results} × ${d.factor} = ${projected(d)}`)+info('RRF 平滑常数',60)+info('距离阈值',d.distance)+info('重排模型',d.rerank?esc(modelLabel()):'关闭')+(d.rerank?info('实际送入 / top_n',`${t.sent.length} / ${t.topN}`):''))}
      ${block('本次请求快照','code',`<pre>${esc(JSON.stringify(params,null,2))}</pre>`)}</div>`
  }
  function queryStage(t){
    return `<div class="rp-scroll rp-request">${block('查询表达式','search',info('原始问题',esc(t.question))+(debugMode==='dialogue'?info('上下文补全后',esc(t.retrievalQuestion)):info('对话历史','独立测试不读取会话上下文'))+info('扩展表达式',esc(t.queries[1]||(t.d.expand?'与原文相同，已去重':'未开启'))))}
      ${block('送入检索','flow',t.queries.map((q,i)=>info(`查询 ${i+1}`,esc(q))).join('')+info('检索方式','向量检索与全文检索分别召回后融合')+info('单路候选上限',projected(t.d)))}</div>`
  }
  function contextStage(t){
    const ctx=t.contextInfo
    const recent=ctx.history.slice(-3)
    const firstNumber=ctx.history.length-recent.length+1
    const turns=recent.map((turn,index)=>info(`历史第 ${firstNumber+index} 轮`,
      `<span class="rp-context-turn"><b>用户</b> ${esc(turn.user||'（空）')}<br><b>助手</b> ${esc(turn.assistant||'（空）')}</span>`)).join('')
    return `<div class="rp-scroll rp-request">${block('会话上下文','chat',
      info('上下文状态',ctx.used?'已将历史用户问题与当前问题组合':'当前问题独立进入检索')+
      info('本轮问题',esc(t.question))+
      info('最近助手回复',esc(ctx.latestAssistant||'无'))+
      info('上下文检索表达式',esc(t.retrievalQuestion)))}
      ${block('参与判断的历史','history',turns||empty('chat','暂无对话历史','添加历史轮次后，可以测试上下文补全。'))}</div>`
  }
  function answerStage(t){
    const sources=t.answer.sources.map((source,index)=>`<div class="rp-answer-source">${action(`paragraph:${source.id}`,`<span class="rp-index">${index+1}</span><span><b>${esc(source.file)}</b><small>${esc(source.section)} · ${position(source)}</small><span class="rp-text">${esc(source.body)}</span></span>`,'','rp-source')}</div>`).join('')
    return `<div class="rp-scroll rp-answer-view">
      <section class="rp-answer-card"><div class="rp-answer-title">${ic('chat',17)}模型回答 <span class="token">离线模拟</span></div>
        <p>${esc(t.answer.text)}</p>
        <small>回答依据 ${t.answer.sources.length} 个最终召回分段 · 模拟生成耗时 ${t.answerTime} ms</small>
      </section>
      <section class="rp-block rp-answer-support"><h3>${ic('check',16)}回答依据</h3>${sources||empty('search','没有可引用的召回分段','检查本次检索结果后重新运行。')}</section>
      <p class="rp-answer-disclaimer">${ic('info',14)}此处只模拟正式对话的检索与回答链路，不调用真实模型、会话 API 或生产数据。</p>
    </div>`
  }
  const rankLabel=x=>x.vectorRank||'—'
  function stageContents(){
    const t=trace,d=t.d
    if(debugMode==='dialogue'&&stage===1)return contextStage(t)
    if(debugMode==='dialogue'&&stage===8)return answerStage(t)
    const logicalStage=debugMode==='dialogue'&&stage>=2?stage-1:stage
    if(logicalStage===0)return snapshot(t)
    if(logicalStage===1)return queryStage(t)
    const rerankNote=t.reranked?`${esc(modelLabel())} · 送入 ${t.sent.length} 条 · 返回 ${t.returned.length} 条`:'未开启 · 沿用 RRF 排序'
    const fallNote=t.rounds.length?`阈值从 ${d.distance.toFixed(2)} 放宽至 ${t.limit.toFixed(2)} · 新增 ${t.rounds[0].count} 条`:
      t.first.length>=d.results?'首轮已达到召回数':'已放宽一次，仍未达到召回数'
    const finalNote=`召回 ${t.final.length} / ${d.results} 条 · ${new Set(t.final.map(x=>x.file)).size} 份文档`
    const notes=[null,null,`向量 ${t.vectorRows.length} 条 · 全文 ${t.textRows.length} 条 · 合并后 ${t.raw.length} 条`,
      `RRF 融合后按距离 ≤ ${d.distance} 筛选 · 首轮保留 ${t.first.length} 条`,
      fallNote,rerankNote,finalNote]
    const items=[null,null,t.raw,t.raw,t.rounds.length?t.raw.filter(x=>x.distance>d.distance&&x.distance<=t.limit):[],[...t.ordered,...t.passed.filter(x=>!t.ordered.includes(x))],t.final][logicalStage]
    const headers=[null,null,['向量排名','全文排名','RRF 得分'],['向量距离','RRF 得分','首轮筛选'],['向量距离','回退结果'],['重排得分','排名变化','最终结果'],['重排得分','最终排名']][logicalStage]
    const rows=items.map((x,i)=>{
      const score=x.after?`<b class="rp-score">${x.score.toFixed(3)}</b>`:'—'
      const cells=[null,null,[x.vectorRank||'—',x.fulltextRank||'—',x.rrfScore.toFixed(5)],[x.distance.toFixed(3),x.rrfScore.toFixed(5),x.distance<=d.distance?badge('已保留','blue'):badge('距离超限','')],
        [x.distance.toFixed(3),x.round?badge('回退补入','blue'):badge('仍超限','')],
        [score,x.after?rank(x):'—',badge(x.excluded||'已召回',x.finalRank?'good':'')],[score,x.finalRank]][logicalStage]
      const source=action('paragraph:'+x.id,`<span class="rp-index">${i+1}</span><span><b>${esc(x.file)}</b><small>${contentType(x)} · ${esc(x.section)} · ${position(x)}</small><span class="rp-text">${esc(x.body)}</span></span>`,'','rp-source')
      return [source,...cells,action('detail:'+x.id,'查看详情','','link')]
    })
    const noItems=logicalStage===4&&!t.rounds.length?empty('history','未触发回退',notes[logicalStage]):empty('search','暂无召回分段','请检查测试范围或距离阈值。')
    return `<div class="rp-summary between wrap"><h3>${stages()[stage]}</h3><span>${notes[logicalStage]}</span></div>${items.length?table(['来源与首句',...headers,'操作'],rows,false):noItems}`
  }
  function tracePanel(t,x){
    const sent=x.before&&x.before<=t.sent.length
    return info('向量距离',x.distance.toFixed(3))+info('向量检索排名',x.vectorRank||'未命中')+info('全文检索排名',x.fulltextRank||'未命中')+
      info('RRF 融合得分',x.rrfScore.toFixed(5))+info('距离筛选',x.round?'一次回退后通过':x.before?'首轮通过':'超过当前阈值')+
      info('重排模型',t.d.rerank?esc(modelLabel()):'已关闭')+(sent?info('送入条数 / top_n',`${t.sent.length} / ${t.topN}`):'')+
      info('重排得分',!sent?'未参与':x.after?x.score.toFixed(3):'未返回')+
      info('RRF 排名 → 重排排名',x.after?rank(x):'—')+info('最终结果',outcome(x))
  }
  function detail(id,selected='trace'){
    const t=trace,x=t.raw.find(row=>row.id===id)
    const tabs=[['trace','召回轨迹'],['body','分段详情']]
    show('分段详情',`${identity('file',esc(x.file),esc(scopes[x.scope]+' / '+x.section))}
      <div class="tabs" role="tablist" aria-label="分段信息">${tabs.map(([key,title])=>`<button type="button" class="tab" role="tab" id="rp-tab-${key}" aria-controls="rp-panel-${key}" data-rp="drawer:${key}">${title}</button>`).join('')}</div>
      <section id="rp-panel-trace" role="tabpanel" aria-labelledby="rp-tab-trace" class="rp-block">
      ${tracePanel(t,x)}</section>
      <section id="rp-panel-body" role="tabpanel" aria-labelledby="rp-tab-body" class="stack">
        <div class="rp-block">${info('内容类型',contentType(x))}${info('知识库',scopes[x.scope])}${info('所在章节',esc(x.section))}${info('原文位置',position(x))}</div>
        <div class="rp-block"><h3 class="between">分段原文 <small>${original(x).replace(/\s/g,'').length} 字</small></h3>
        ${original(x).split('\n').map(text=>`<p>${esc(text)}</p>`).join('')}</div>
      </section>`,'',true)
    popup.classList.add('rp-detail')
    selectDetail(selected)
  }
  function selectDetail(key){
    popup.querySelectorAll('[role=tab]').forEach(button=>{
      const on=button.id==='rp-tab-'+key
      button.classList.toggle('on',on)
      button.setAttribute('aria-selected',on)
      button.tabIndex=on?0:-1
      document.getElementById(button.getAttribute('aria-controls')).hidden=!on
      if(on)button.focus({preventScroll:true})
    })
  }
  document.addEventListener('keydown',e=>{
    if(!e.target.matches('.rp-detail [role=tab]')||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
    e.preventDefault()
    selectDetail(e.key==='Home'?'trace':e.key==='End'?'body':e.target.id==='rp-tab-body'?'trace':'body')
  })
  function refresh(){
    view.innerHTML=render()
    $('.rp-list .on')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  function updateTrial(){
    if(!query.trim())query=example
    trial={...current().draft};trace=simulate();stage=trial.rerank?5:6
  }
  function valid(){
    const invalid=view.querySelector('[data-param]:invalid')
    if(!invalid)return true
    const group=invalid.closest('details')
    if(group)group.open=true
    return invalid.reportValidity()
  }
  document.addEventListener('input',e=>{
    const el=e.target
    if(el.id==='rp-search'){
      filter=el.value
      view.querySelectorAll('.rp-list .role').forEach((b,i)=>b.hidden=!matches(policies[i]))
      $('.rp-list p').hidden=policies.some(matches)
    }
    if(el.id==='rp-query'){query=el.value;el.setCustomValidity('')}
    if(el.id==='rp-scope')scope=Number(el.value)
    if(el.dataset.history){
      const [index,role]=el.dataset.history.split(':')
      if(dialogue[Number(index)])dialogue[Number(index)][role]=el.value
      $('#rp-stale').hidden=false
    }
    if(el.dataset.slider){
      const target=view.querySelector(`[data-param="${el.dataset.slider}"]`)
      target.value=el.value
      target.dispatchEvent(new Event('input',{bubbles:true}))
      return
    }
    if(el.dataset.param){
      if(!el.validity.valid){
        if(pane==='debug')$('#rp-stale').hidden=false
        return
      }
      const d=pane==='debug'?trial:current().draft
      const key=el.dataset.param
      if((key==='text'||key==='image')&&!el.checked&&!d[key==='text'?'image':'text']){
        el.checked=true
        toast('请至少保留一种检索内容')
        return
      }
      d[key]=el.type==='checkbox'?el.checked:el.type==='number'?el.valueAsNumber:el.value
      const slider=view.querySelector(`[data-slider="${key}"]`)
      if(slider){
        slider.value=el.value
        slider.style.setProperty('--progress',`${(d[key]-slider.min)*100/(slider.max-slider.min)}%`)
      }
      const child=view.querySelector(`[data-child="${key}"]`)
      if(child)child.innerHTML=dependent(d,key)
      hints(d)
      if(pane==='config'){
        $('.rp-flow').innerHTML=pipeline(d)
        $('.rp-main .foot').outerHTML=footer()
        $('.rp-list .on small').textContent=`全局适用 · ${changed(current())?'未保存':d.rerank?'重排序开启':'重排序关闭'}`
      }
    }
    if(el.matches('.rp-debug [data-param],#rp-query,#rp-scope'))$('#rp-stale').hidden=false
  })
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-rp]')
    if(!b)return
    const [cmd,id]=b.dataset.rp.split(':'),p=current()
    switch(cmd){
      case 'config':pane='config';break
      case 'save':
        if(!valid())return
        p.saved={...p.draft};p.updated='刚刚';toast('策略已保存到本次预览');break
      case 'undo':p.draft={...p.saved};break
      case 'debug':if(!valid())return;pane='debug';updateTrial();break
      case 'mode':
        if(id==='dialogue'&&query===example)query=dialogueFollowUp
        if(id==='single'&&query===dialogueFollowUp)query=example
        debugMode=id
        trace=simulate()
        stage=debugMode==='dialogue'?8:trial.rerank?5:6
        refresh()
        return
      case 'add-turn':
        dialogue.push({user:'',assistant:''})
        refresh()
        view.querySelector(`[data-history="${dialogue.length-1}:user"]`)?.focus()
        return
      case 'remove-turn':
        dialogue.splice(Number(id),1)
        refresh()
        $('#rp-stale').hidden=false
        return
      case 'load-dialogue':
        dialogue=dialogueExample.map(turn=>({...turn}))
        query=dialogueFollowUp
        trace=simulate()
        stage=8
        refresh()
        $('#rp-stale').hidden=false
        return
      case 'apply':if(!valid())return;p.draft={...trial};pane='config';toast('参数已带回草稿');break
      case 'reset':trial={...p.draft};refresh();$('#rp-stale').hidden=false;return
      case 'run':
        $('#rp-query').setCustomValidity(query.trim()?'':'请输入测试问题')
        if(!$('#rp-query').reportValidity()||!valid())return
        trace=simulate();stage=debugMode==='dialogue'?8:trace.timedOut||trace.reranked?5:6
        $('.rp-main').innerHTML=report()
        if(smallScreen.matches)$('.rp-main').scrollIntoView({block:'start'})
        toast(trace.stop?'重排超时 · 测试已中断':'测试完成 · 示例结果');return
      case 'step':
        stage=Number(id)
        view.querySelectorAll('.rp-stages button').forEach(el=>el.setAttribute('aria-pressed',el===b))
        $('.rp-report').innerHTML=stageContents();return
      case 'drawer':return selectDetail(id)
      case 'paragraph':return detail(Number(id),'body')
      case 'detail':return detail(Number(id))
    }
    refresh()
  })
  return {render,agentPicker,saveAgent}
})()
