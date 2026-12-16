Object.assign(IC,{
 monitor:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4M5 11h3l2-5 4 8 2-4h3"/>',
 file:'<path d="M14 2H5v20h14V7l-5-5zm0 0v6h5M8 12h8m-8 4h6"/>',
 chat:'<path d="M21 14a4 4 0 0 1-4 4H9l-6 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3z"/><path d="M7 9h10M7 13h6"/>',
 send:'<path d="M12 20V4m-7 7 7-7 7 7"/>',play:'<path d="M6 4v16l13-8z"/>',
 folder:'<path d="M3 5h7l2 3h9v12H3z"/>',database:IC.db,document:IC.file,history:IC.clock,
 pulse:'<path d="M2 12h5l3-9 4 18 3-9h5"/>',back:'<path d="M20 12H4m7-7-7 7 7 7"/>',sendfile:'<path d="M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>'
});
const groupNames=['工作台','智能体管理','资源中心','安全与权限','运维中心'];
const routes=routeGroups.flatMap((group,i)=>group.map(([id,name,icon])=>({id,name,icon:IC[icon]?icon:'file',group:groupNames[i]})));
const modules={editor:['智能体配置','agent-picker'],canvas:['工作流编辑器','workflows'],chat:['智能体对话','agent-picker'],login:['工作台登录','overview'],documents:['文档管理','knowledge'],tool:['工具配置','tools']};
const descriptions=['查看工作台指标与概况','创建、配置与发布智能体','控制知识检索与召回方式','浏览已接入的共享资源','管理文档、目录和索引','配置与测试 HTTP 接口','编排与运行工作流','查看服务运行状态','查看会话与资源调用明细'];
let descriptionIndex=0;
const SECTIONS=permissionData.map(({group,menus},idx)=>({name:group,id:['wb','agent','res','ops','sec'][idx],mods:menus.map(m=>m.locked?{id:m.title,name:m.title,acts:[],locked:true,desc:''}:{id:m.code.split('.')[0],name:m.title,desc:descriptions[descriptionIndex++],acts:[{id:'view',name:'查看'},...m.actions.map(([code,name])=>({id:code.split('.').slice(1).join('-'),name,danger:/删除|停用/.test(name)}))]})}));
