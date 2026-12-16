# AGNO 工作台界面复核

打开同目录的 `index.html` 可在左右对照和叠图之间切换。左侧取自 `AGNO-UI-Demo/screens`，右侧来自本地运行的正式前端。点击图片可查看原尺寸。真实业务记录与样例内容不同。

## 页面清单

|分组|实测场景|实际差异|
|---|---|---|
|工作台|总览|真实调用趋势、服务及资源统计。独立加载健康状态。数据库检查替代没有真实探活的 RustFS 项。|
|智能体|管理、编辑器、对话、检索策略|保留实际可配置的模型、检索参数、消息附件和三栏宽度调节。通过工作台入口打开编辑器和对话时使用同源内嵌页面，直接访问原链接仍是独立页面。|
|资源|全部资源、知识库、文档、工具列表、工具配置、工作流列表、画布|默认选中首目录。工具、工作流没有现成记录，使用空列表和新建页。画布保留节点库和 React Flow 交互。|
|权限|用户管理、角色管理、资源授权、权限矩阵|保留真实授权与成员操作，批量勾选收在批量操作中。授权确认截图后放弃草稿。|
|运维|运行监控、会话与调用日志|保留状态筛选、刷新和资源统计。没有可靠统计的 Token 显示为横线。|
|预留|对话与工具调用策略、版本与发布、MCP / 外部服务、数据源管理、操作审计|五个现有入口只做空状态。|
|登录|工作台登录|未登录窗口，按实际授权方式显示登录按钮，无管理员菜单。|

24 个桌面场景均有深色和亮色截图。额外检查了 375 × 812 的总览、角色和智能体管理，以及上传、文档详情、确认授权窗口。当前没有失败日志，未验证错误详情。总览、知识库在 1440 × 900、1728 × 864、1920 × 1080 下无内容区整体溢出。

## 本轮核心文件

以下路径相对 `platform-resource-decoupling`。

- `templates/admin.html`、`templates/admin-login.html`、`templates/agent-editor.html`、`static/index.html` 负责布局、入口和静态资源引用。
- `static/admin/workspace.css`、`static/admin/workspace.js` 负责工作区样式和通用表格、分页、状态、筛选、详情等组件。
- `static/admin/dashboard.js`、`static/admin/admin.js`、`static/admin/agents.js`、`static/admin/platform.js`、`static/admin/monitoring.js`、`static/admin/call-logs.js`、`static/admin/retrieval.js`、`static/admin/workflows.js`、`static/admin/permissions.js` 负责页面渲染、权限入口和路由。
- `static/knowledge.js`、`static/tools.js`、`static/ui-polish.css`、`static/auth.css` 负责知识库、工具、聊天和登录界面。
- `frontend/workflow-canvas/` 下的 `editor.jsx`、`agent-editor/app.jsx`、`agent-editor/editor.css`、`permissions/app.jsx`、`permissions/roles.jsx`、`permissions/resources.jsx` 和 `permissions/permissions.css` 为 React 源文件。构建输出位于 `static/admin/` 下的 `agent-editor`、`workflow-canvas` 和 `permissions` 目录。
- `app.py`、`rbac_admin.py` 提供文档筛选、检索测试、调用趋势、资源及权限计数。没有修改数据表结构。

## 验证范围

前端构建成功，18 项前端测试、4 项部署路径测试通过。Python 文件已通过编译检查。浏览器使用现有 8000 端口服务。独立后端在初始化时连接 MySQL 遇到 WinError 10013，新增接口与聚合字段仍需连库验证。截图里的资源计数和名称可能显示横线。暂未验证真实上传、模型调用、工具请求、工作流发布与权限写入。
