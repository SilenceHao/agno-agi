// The admin list owns navigation and requests; React owns the complete editor document.
(() => {
  const list = document.querySelector("#workflow-list");
  const listPage = document.querySelector("#workflow-list-page");
  const editorPanel = document.querySelector("#workflow-editor-panel");
  const search = document.querySelector("#workflow-search");
  const count = document.querySelector("#workflow-count");
  const create = document.querySelector("#workflow-create");
  let workflows = [], resources = null, workspaceId = "", loadVersion = 0, openVersion = 0;
  let controller = null, moduleRequest = null;
  create.disabled = true;

  async function request(url, options = {}) {
    const response = await fetch(url, { cache: "no-store", ...options });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) { window.location.replace("/admin/login"); throw new Error("登录状态已失效"); }
    if (!response.ok) throw new Error(typeof payload.detail === "string" ? payload.detail : `工作流请求失败 (${response.status})`);
    return payload;
  }
  function toast(message) {
    const element = document.querySelector("#toast");
    element.textContent = message; element.classList.add("show");
    window.setTimeout(() => element.classList.remove("show"), 3200);
  }
  function renderList() {
    list.replaceChildren();
    const term = search.value.trim().toLocaleLowerCase();
    const filtered = workflows.filter((workflow) => `${workflow.name} ${workflow.description}`.toLocaleLowerCase().includes(term));
    count.textContent = term ? `${filtered.length} / ${workflows.length} 个工作流` : `${workflows.length} 个工作流`;
    if (!filtered.length) {
      const empty = document.createElement("div"); empty.className = "workflow-list-empty";
      empty.textContent = term ? "没有匹配的工作流" : "还没有工作流，点击新建开始编排"; list.append(empty);
    }
    filtered.forEach((workflow) => {
      const card = document.createElement("button"); card.type = "button"; card.className = "workflow-card";
      const title = document.createElement("strong"); title.textContent = workflow.name;
      const description = document.createElement("span"); description.textContent = workflow.description || "未填写说明";
      const meta = document.createElement("small"); meta.textContent = `${workflow.nodes.length} 个节点 · ${workflow.status === "published" ? "已发布" : workflow.status === "disabled" ? "已停用" : "草稿"}`;
      card.append(title, description, meta); card.addEventListener("click", () => openEditor(workflow)); list.append(card);
    });
  }
  function disposeEditor() {
    openVersion++;
    controller?.dispose(); controller = null;
    editorPanel.hidden = true; listPage.hidden = false;
    document.body.classList.remove("workflow-editing");
  }
  async function openEditor(workflow) {
    if (!resources) { toast("资源选项尚未加载，请重新进入工作流管理后重试"); return; }
    const version = ++openVersion, agentId = workspaceId;
    try {
      moduleRequest ||= import("/static/admin/workflow-canvas/flow.js?v=workflow-ide-fullscreen-7").catch((error) => { moduleRequest = null; throw error; });
      const module = await moduleRequest;
      if (version !== openVersion || agentId !== window.getSelectedAgentId?.() || window.currentAdminRoute !== "workflows") return;
      controller?.dispose(); editorPanel.hidden = false; listPage.hidden = true; document.body.classList.add("workflow-editing");
      controller = module.mountWorkflowEditor(editorPanel, { workflow, resources, agentId, request,
        onSaved(saved, previousId) { workflows = [saved, ...workflows.filter((item) => item.id !== previousId && item.id !== saved.id)]; renderList(); },
        onDeleted(id) { workflows = workflows.filter((item) => item.id !== id); renderList(); },
        onBack: disposeEditor,
      });
    } catch (error) { toast(`编辑器加载失败：${error.message}`); }
  }
  async function loadSettings() {
    const agentId = window.getSelectedAgentId?.();
    if (!agentId) return;
    const version = ++loadVersion;
    if (workspaceId !== agentId) { workflows = []; resources = null; workspaceId = agentId; renderList(); }
    create.disabled = true;
    const query = `agent_id=${encodeURIComponent(agentId)}`;
    const results = await Promise.allSettled([request(`/api/admin/workflows?${query}`), request(`/api/admin/resources?${query}`)]);
    if (version !== loadVersion || agentId !== window.getSelectedAgentId?.()) return;
    if (results[0].status === "fulfilled") { workflows = results[0].value; renderList(); }
    else toast(results[0].reason.message);
    if (results[1].status === "fulfilled") { resources = results[1].value; create.disabled = false; }
    else { resources = null; toast(`资源加载失败：${results[1].reason.message}`); }
  }
  window.closeWorkflowEditor = (resume) => {
    if (!controller) { openVersion++; return true; }
    controller.requestClose(() => { disposeEditor(); resume?.(); });
    return false;
  };
  window.loadWorkflowSettings = () => loadSettings().catch((error) => toast(error.message));
  search.addEventListener("input", renderList);
  create.addEventListener("click", () => openEditor({ id: `new-${crypto.randomUUID()}`, name: "新工作流", description: "", status: "draft", nodes: [], edges: [] }));
})();
