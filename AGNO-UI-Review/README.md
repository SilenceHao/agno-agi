# AGNO 工作台 UI 验收记录

[打开深浅主题截图对照](index.html) · 2026 年 12 月 13 日 · 本机正式项目 `platform-resource-decoupling`

## 页面覆盖

| 分组 | 已有业务 | 预留入口，沿用原功能范围 |
|---|---|---|
| 工作台 | 总览、服务状态、最近运行与智能体 | |
| 智能体管理 | 智能体列表、新增、三栏配置与调试、检索策略 | 对话与工具调用策略、版本与发布 |
| 资源中心 | 全部资源、知识库、目录与文档、工具表单、工作流列表和画布 | MCP / 外部服务、数据源管理 |
| 安全与权限 | 用户、角色、资源授权、权限矩阵 | |
| 运维中心 | 运行监控、会话与调用日志 | 操作审计 |
| 独立入口 | 登录、对话工作区、智能体对话和注册入口、智能体详情、编辑器与内嵌预览 | |

角色管理默认显示工作台权限。分组和菜单的复选框用于批量操作，单独选择“查看”只开通菜单。取消“查看”会移除该菜单的子操作。保存需要在预览里确认变更。分组批量选择包含匹配菜单下全部操作，含危险操作。权限由现有服务校验。

## 文件清单

路径相对于 `platform-resource-decoupling`。

| 用途 | 文件 |
|---|---|
| 主题、布局、交互 | `static/theme.css`、`static/theme.js`、`static/admin/shell.css`、`static/admin/admin.css`、`static/admin/admin.js` |
| HTML 和预览资源版本 | `templates/admin.html`、`templates/admin-login.html`、`templates/agent-editor.html`、`static/index.html`、`app.py` |
| 导航、筛选和动态加载 | `static/admin/agents.js`、`static/admin/permissions.js`、`static/admin/platform.js`、`static/admin/workflows.js`、`static/knowledge.js` |
| 资源、对话和登录 | `static/knowledge.css`、`static/tools.css`、`static/styles.css`、`static/sidebar.css`、`static/settings.css`、`static/layout.css`、`static/auth.css`、`static/markdown.css`、`static/ui-polish.css`、`static/admin/agent-editor/preview.css` |
| 权限 | `frontend/workflow-canvas/permissions/` 中的 `app.jsx`、`roles.jsx`、`role-detail.jsx`、`workbench.jsx`、`permissions.css` |
| 画布与智能体编辑器 | `frontend/workflow-canvas/` 中的 `editor.jsx`、`editor.css`、`canvas.jsx`、`nodes/definitions.js`、`agent-editor/app.jsx`、`agent-editor/editor.css` |
| 重新构建的静态文件 | `static/admin/permissions/app.{css,js}`、`static/admin/agent-editor/editor.{css,js}`、`static/admin/workflow-canvas/flow.{css,js}` |

## 验证和限制

- 完成前端构建。工作流前端 18 项测试、公开路径 4 项测试及 `git diff --check` 通过。
- Chromium 在 1728 × 864 下检查了 18 个菜单，另在 1440 × 900、1920 × 1080、1024 × 768 抽查主要布局。截图包含 28 组深浅主题画面与 2 张交互截图。账号、会话、文档列表部分区域已遮挡。注册入口截图使用已登录状态，显示实际跳转结果。
- 浏览器验证了侧栏折叠、Ctrl + K 跳转和四个模块的搜索词传递、角色七个标签、勾选、重置、主题切换保留选择、变更预览、工具新增弹窗、文档目录、工作流新增节点、自动连线、拖动、缩放及离开提示。
- 独立测试脚本连接配置的 MySQL 失败。采用已运行的本地服务和已登录账号验证。未提交真实授权或发布操作，未做商城 OAuth 全链路、注册提交、上传和模型生成的端到端测试。通知入口沿用原提示。未部署服务器。
