const workflowList = document.querySelector("#workflow-list");
const workflowListPage = document.querySelector("#workflow-list-page");
const workflowEditorPanel = document.querySelector("#workflow-editor-panel");
const workflowForm = document.querySelector("#workflow-form");
const workflowSearch = document.querySelector("#workflow-search");
const workflowCount = document.querySelector("#workflow-count");
const workflowCanvasViewport = document.querySelector("#workflow-canvas-viewport");
const workflowCanvas = document.querySelector("#workflow-canvas");
const workflowCanvasNodes = document.querySelector("#workflow-canvas-nodes");
const workflowEdgesSvg = document.querySelector("#workflow-edges");
const workflowInspector = document.querySelector("#workflow-node-inspector");
const workflowNodeDialog = document.querySelector("#workflow-node-dialog");
const workflowFlowSection = document.querySelector("#workflow-flow-section");
const workflowFullscreenButton = document.querySelector("#workflow-fullscreen");
const workflowResources = { knowledge_folders: [], http_tools: [] };
const NODE_WIDTH = 250;
const NODE_HEIGHT = 118;
let workflows = [];
let selectedWorkflowId = null;
let selectedNodeId = null;
let selectedEdgeId = null;
let workflowSearchTerm = "";
let pendingConnection = null;
let dragState = null;
let workflowPan = null;

async function workflowRequest(url, options = {}) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) {
    window.location.replace("/admin/login");
    throw new Error("登录状态已失效。");
  }
  if (!response.ok) throw new Error(payload.detail || "工作流请求失败。");
  return payload;
}

function workflowToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2600);
}

function currentWorkflow() {
  return workflows.find((item) => item.id === selectedWorkflowId) || null;
}

function selectedNode() {
  return currentWorkflow()?.nodes.find((node) => node.id === selectedNodeId) || null;
}

function openWorkflowNodeConfig(node) {
  selectWorkflowNode(node.id);
  renderNodeConfig(workflowInspector, node);
  if (!workflowNodeDialog.open) workflowNodeDialog.showModal();
}

function selectWorkflowNode(nodeId) {
  selectedNodeId = nodeId;
  selectedEdgeId = null;
  workflowCanvasNodes.querySelectorAll(".workflow-canvas-node").forEach((card) => {
    card.classList.toggle("selected", card.dataset.nodeId === nodeId);
  });
}

function beginWorkflowConnection(source, handle) {
  pendingConnection = { source, handle };
  workflowCanvas.classList.add("is-connecting");
}

function clearWorkflowConnection() {
  pendingConnection = null;
  workflowCanvas.classList.remove("is-connecting");
}

function completeWorkflowConnection(targetId) {
  if (!pendingConnection) return;
  if (pendingConnection.source === targetId) {
    clearWorkflowConnection();
    return;
  }
  const workflow = currentWorkflow();
  if (wouldCreateCycle(workflow, pendingConnection.source, targetId)) {
    clearWorkflowConnection();
    workflowToast("不能连接到上游节点，否则工作流会形成循环。");
    return;
  }
  if (workflow.edges.some((edge) => edge.source === pendingConnection.source && edge.target === targetId && edge.source_handle === pendingConnection.handle)) {
    clearWorkflowConnection();
    return;
  }
  workflow.edges.push({
    id: crypto.randomUUID(),
    source: pendingConnection.source,
    target: targetId,
    source_handle: pendingConnection.handle,
    target_handle: "input",
  });
  clearWorkflowConnection();
  selectedEdgeId = null;
  renderWorkflowEditor(workflow);
}

function openWorkflowEditor(workflow) {
  selectedWorkflowId = workflow.id;
  selectedNodeId = workflow.nodes[0]?.id || null;
  selectedEdgeId = null;
  workflowListPage.hidden = true;
  workflowEditorPanel.hidden = false;
  document.body.classList.add("workflow-editing");
  document.querySelector("#breadcrumb-title").textContent = "工作流编辑";
  renderWorkflowList();
  renderWorkflowEditor(workflow);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function returnToWorkflowList() {
  const workflow = currentWorkflow();
  if (workflow) {
    workflow.name = workflowForm.elements.name.value.trim() || workflow.name;
    workflow.description = workflowForm.elements.description.value.trim();
  }
  selectedWorkflowId = null;
  selectedNodeId = null;
  workflowEditorPanel.hidden = true;
  workflowListPage.hidden = false;
  document.body.classList.remove("workflow-editing");
  document.querySelector("#breadcrumb-title").textContent = "工作流管理";
  renderWorkflowList();
}

function defaultNode(type, index = 0) {
  const base = {
    id: crypto.randomUUID(),
    type,
    name: type === "agent" ? "智能体回答" : type === "knowledge" ? "检索知识库" : type === "http" ? "调用 HTTP 工具" : "条件判断",
    position: { x: 360 + (index % 3) * 300, y: 100 + Math.floor(index / 3) * 210 },
  };
  if (type === "agent") base.config = { prompt: "请根据以下输入回答：\n{{input}}\n\n上游节点结果：\n{{previous}}", deep_thinking: false };
  if (type === "knowledge") base.config = { query: "{{input}}\n{{previous}}", folder_ids: [], max_results: 5 };
  if (type === "http") base.config = { tool_id: workflowResources.http_tools[0]?.id || "", parameters: {} };
  if (type === "condition") base.config = { operator: "contains", value: "" };
  return base;
}

function ensureGraph(workflow) {
  workflow.nodes ||= [];
  workflow.edges ||= workflow.nodes.slice(1).map((node, index) => ({
    id: crypto.randomUUID(),
    source: workflow.nodes[index].id,
    target: node.id,
    source_handle: "output",
    target_handle: "input",
  }));
  workflow.nodes.forEach((node, index) => {
    node.position ||= { x: 360 + index * 300, y: 100 };
  });
}

function renderWorkflowList() {
  workflowList.replaceChildren();
  const filtered = workflows.filter((item) => `${item.name} ${item.description}`.toLocaleLowerCase().includes(workflowSearchTerm));
  workflowCount.textContent = workflowSearchTerm ? `${filtered.length} / ${workflows.length} 个工作流` : `${workflows.length} 个工作流`;
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "workflow-list-empty";
    empty.textContent = workflows.length ? "没有匹配的工作流。" : "还没有工作流，请先新建。";
    workflowList.append(empty);
    return;
  }
  filtered.forEach((workflow) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `workflow-card${workflow.id === selectedWorkflowId ? " is-active" : ""}`;
    const title = document.createElement("strong");
    title.textContent = workflow.name;
    const description = document.createElement("span");
    description.textContent = workflow.description || "未填写说明";
    const meta = document.createElement("small");
    meta.textContent = `${workflow.node_count} 个节点 · ${workflow.status === "published" ? "已发布" : workflow.status === "disabled" ? "已停用" : "草稿"}`;
    item.append(title, description, meta);
    item.addEventListener("click", () => openWorkflowEditor(workflow));
    workflowList.append(item);
  });
}

function appendLabel(parent, text, control) {
  const label = document.createElement("label");
  label.textContent = text;
  label.append(control);
  parent.append(label);
}

function renderNodeConfig(container, node) {
  container.replaceChildren();
  const heading = document.createElement("div");
  heading.className = "workflow-inspector-heading";
  const title = document.createElement("strong");
  title.id = "workflow-node-dialog-title";
  title.textContent = "节点配置";
  const actions = document.createElement("div");
  actions.className = "workflow-inspector-actions";
  const close = document.createElement("button");
  close.type = "button";
  close.id = "workflow-node-config-close";
  close.className = "btn";
  close.textContent = "完成";
  close.addEventListener("click", () => workflowNodeDialog.close());
  actions.append(close);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "workflow-node-remove";
  remove.textContent = "删除节点";
  remove.addEventListener("click", () => {
    const workflow = currentWorkflow();
    workflow.nodes = workflow.nodes.filter((item) => item.id !== node.id);
    workflow.edges = workflow.edges.filter((edge) => edge.source !== node.id && edge.target !== node.id);
    selectedNodeId = workflow.nodes[0]?.id || null;
    if (workflowNodeDialog.open) workflowNodeDialog.close();
    renderWorkflowEditor(workflow);
  });
  actions.append(remove);
  heading.append(title, actions);
  container.append(heading);
  const name = document.createElement("input");
  name.maxLength = 80;
  name.value = node.name;
  name.setAttribute("aria-label", "节点名称");
  name.addEventListener("input", () => {
    node.name = name.value;
    const card = workflowCanvasNodes.querySelector(`[data-node-id="${CSS.escape(node.id)}"]`);
    if (card) card.querySelector(".workflow-canvas-node-header strong").textContent = node.name;
  });
  appendLabel(container, "节点名称", name);

  if (node.type === "agent") {
    const prompt = document.createElement("textarea");
    prompt.rows = 5;
    prompt.value = node.config.prompt || "{{input}}";
    prompt.addEventListener("input", () => { node.config.prompt = prompt.value; });
    appendLabel(container, "提示词（{{input}} 为用户问题，{{previous}} 为上游节点结果）", prompt);
    const thinkingLabel = document.createElement("label");
    thinkingLabel.className = "workflow-checkbox-label";
    const thinking = document.createElement("input");
    thinking.type = "checkbox";
    thinking.checked = Boolean(node.config.deep_thinking);
    thinking.addEventListener("change", () => { node.config.deep_thinking = thinking.checked; });
    thinkingLabel.append(thinking, document.createTextNode("启用深度思考"));
    container.append(thinkingLabel);
  } else if (node.type === "knowledge") {
    const query = document.createElement("input");
    query.value = node.config.query || "{{input}}";
    query.addEventListener("input", () => { node.config.query = query.value; });
    appendLabel(container, "检索问题（可用 {{input}} 和 {{previous}}）", query);
    const folders = document.createElement("select");
    folders.multiple = true;
    folders.size = Math.min(5, Math.max(2, workflowResources.knowledge_folders.length));
    workflowResources.knowledge_folders.forEach((folder) => {
      const option = document.createElement("option");
      option.value = folder.id;
      option.textContent = folder.name;
      option.selected = (node.config.folder_ids || []).includes(folder.id);
      folders.append(option);
    });
    folders.addEventListener("change", () => { node.config.folder_ids = [...folders.selectedOptions].map((option) => option.value); });
    appendLabel(container, "限定知识库目录（留空时使用用户授权范围）", folders);
    const max = document.createElement("input");
    max.type = "number";
    max.min = "1";
    max.max = "20";
    max.value = node.config.max_results || 5;
    max.addEventListener("input", () => { node.config.max_results = Number(max.value) || 5; });
    appendLabel(container, "最多返回片段", max);
  } else if (node.type === "http") {
    const tool = document.createElement("select");
    workflowResources.http_tools.forEach((item) => {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = `${item.name} · ${item.method}`;
      option.selected = item.id === node.config.tool_id;
      tool.append(option);
    });
    tool.addEventListener("change", () => { node.config.tool_id = tool.value; });
    appendLabel(container, "HTTP 工具", tool);
    const params = document.createElement("textarea");
    params.rows = 4;
    params.value = JSON.stringify(node.config.parameters || {}, null, 2);
    params.addEventListener("change", () => {
      try { node.config.parameters = JSON.parse(params.value || "{}"); params.classList.remove("is-invalid"); }
      catch { params.classList.add("is-invalid"); }
    });
    appendLabel(container, "参数 JSON（字符串可使用 {{input}} / {{previous}}）", params);
  } else {
    const operator = document.createElement("select");
    [["contains", "包含"], ["not_contains", "不包含"], ["equals", "等于"], ["not_equals", "不等于"]].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      option.selected = node.config.operator === value;
      operator.append(option);
    });
    operator.addEventListener("change", () => { node.config.operator = operator.value; });
    appendLabel(container, "判断方式", operator);
    const value = document.createElement("input");
    value.value = node.config.value || "";
    value.addEventListener("input", () => { node.config.value = value.value; });
    appendLabel(container, "与上游结果比较", value);
    const note = document.createElement("p");
    note.className = "workflow-inspector-note";
    note.textContent = "从条件节点的“成立”和“不成立”出口分别连线。比较内容取所有已执行上游节点的输出。";
    container.append(note);
  }
}

function renderWorkflowCanvas() {
  const workflow = currentWorkflow();
  if (!workflow) return;
  ensureGraph(workflow);
  workflowCanvasNodes.replaceChildren();
  workflowEdgesSvg.replaceChildren();
  document.querySelector("#workflow-node-count").textContent = `${workflow.nodes.length} 个节点 · ${workflow.edges.length} 条连线`;
  document.querySelector("#workflow-delete-edge").disabled = !selectedEdgeId;

  const maxX = Math.max(1500, ...workflow.nodes.map((node) => node.position.x + NODE_WIDTH + 100));
  const maxY = Math.max(900, ...workflow.nodes.map((node) => node.position.y + NODE_HEIGHT + 100));
  workflowCanvas.style.width = `${maxX}px`;
  workflowCanvas.style.height = `${maxY}px`;
  workflowEdgesSvg.setAttribute("width", String(maxX));
  workflowEdgesSvg.setAttribute("height", String(maxY));
  workflowEdgesSvg.setAttribute("viewBox", `0 0 ${maxX} ${maxY}`);

  renderWorkflowEdgesOnly();

  workflow.nodes.forEach((node) => {
    const card = document.createElement("article");
    card.className = `workflow-canvas-node type-${node.type}${node.id === selectedNodeId ? " selected" : ""}`;
    card.dataset.nodeId = node.id;
    card.style.left = `${node.position.x}px`;
    card.style.top = `${node.position.y}px`;
    const header = document.createElement("div");
    header.className = "workflow-canvas-node-header";
    const kind = document.createElement("span");
    kind.textContent = { agent: "智能体", knowledge: "知识库", http: "HTTP 工具", condition: "条件" }[node.type];
    const name = document.createElement("strong");
    name.textContent = node.name;
    header.append(kind, name);
    const hint = document.createElement("small");
    hint.textContent = node.type === "condition" ? "按上游结果选择执行分支" : "双击配置节点";
    const inputPort = document.createElement("button");
    inputPort.type = "button";
    inputPort.className = "workflow-port input-port";
    inputPort.setAttribute("aria-label", `连接到${node.name}`);
    inputPort.addEventListener("pointerup", () => completeWorkflowConnection(node.id));
    inputPort.addEventListener("click", () => completeWorkflowConnection(node.id));
    card.append(inputPort, header, hint);

    const outputHandles = node.type === "condition" ? [["true", "成立"], ["false", "不成立"]] : [["output", "输出"]];
    outputHandles.forEach(([handle, label]) => {
      const port = document.createElement("button");
      port.type = "button";
      port.className = `workflow-port output-port handle-${handle}`;
      port.dataset.handle = handle;
      port.setAttribute("aria-label", `${node.name}的${label}出口`);
      port.title = `拖动到目标节点入口 · ${label}`;
      port.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
        beginWorkflowConnection(node.id, handle);
      });
      port.addEventListener("click", () => beginWorkflowConnection(node.id, handle));
      card.append(port);
      if (node.type === "condition") {
        const portLabel = document.createElement("span");
        portLabel.className = `workflow-port-label label-${handle}`;
        portLabel.textContent = label;
        card.append(portLabel);
      }
    });
    card.addEventListener("click", () => {
      selectWorkflowNode(node.id);
    });
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `${node.name}，${kind.textContent}节点，双击编辑配置`);
    card.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openWorkflowNodeConfig(node);
    });
    card.addEventListener("dblclick", () => {
      openWorkflowNodeConfig(node);
    });
    card.addEventListener("pointerdown", (event) => {
      if (event.target.closest("button")) return;
      if (event.button !== 0) return;
      dragState = {
        nodeId: node.id,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: node.position.x,
        originY: node.position.y,
      };
      card.setPointerCapture(event.pointerId);
    });
    card.addEventListener("pointermove", (event) => {
      if (!dragState || dragState.nodeId !== node.id || dragState.pointerId !== event.pointerId) return;
      const scale = workflowCanvas.getBoundingClientRect().width / workflowCanvas.offsetWidth || 1;
      node.position.x = Math.max(0, Math.round(dragState.originX + (event.clientX - dragState.startX) / scale));
      node.position.y = Math.max(0, Math.round(dragState.originY + (event.clientY - dragState.startY) / scale));
      card.style.left = `${node.position.x}px`;
      card.style.top = `${node.position.y}px`;
      renderWorkflowEdgesOnly();
    });
    card.addEventListener("pointerup", () => { dragState = null; });
    workflowCanvasNodes.append(card);
  });

}

function renderWorkflowEdgesOnly() {
  const workflow = currentWorkflow();
  if (!workflow) return;
  workflowEdgesSvg.replaceChildren();
  const makePath = (x1, y1, x2, y2) => {
    const control = Math.max(55, Math.abs(x2 - x1) * 0.45);
    return `M ${x1} ${y1} C ${x1 + control} ${y1}, ${x2 - control} ${y2}, ${x2} ${y2}`;
  };
  const nodeById = new Map(workflow.nodes.map((node) => [node.id, node]));
  workflow.edges.forEach((edge) => {
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (!source || !target) return;
    const offset = source.type === "condition" ? (edge.source_handle === "true" ? 37 : 81) : NODE_HEIGHT / 2;
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", makePath(source.position.x + NODE_WIDTH, source.position.y + offset, target.position.x, target.position.y + NODE_HEIGHT / 2));
    path.setAttribute("class", `workflow-edge${edge.id === selectedEdgeId ? " selected" : ""}`);
    path.addEventListener("click", () => { selectedEdgeId = edge.id; renderWorkflowCanvas(); });
    workflowEdgesSvg.append(path);
    if (source.type === "condition") {
      const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
      label.setAttribute("x", String(source.position.x + NODE_WIDTH + 20));
      label.setAttribute("y", String(source.position.y + offset - 7));
      label.setAttribute("class", "workflow-edge-label");
      label.textContent = edge.source_handle === "true" ? "成立" : "不成立";
      workflowEdgesSvg.append(label);
    }
  });
  const roots = workflow.nodes.filter((node) => !workflow.edges.some((edge) => edge.target === node.id));
  roots.forEach((node, index) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", makePath(190, 120 + index * 68, node.position.x, node.position.y + NODE_HEIGHT / 2));
    path.setAttribute("class", "workflow-edge workflow-start-edge");
    workflowEdgesSvg.append(path);
  });
}

function wouldCreateCycle(workflow, sourceId, targetId) {
  const pending = [targetId];
  const visited = new Set();
  while (pending.length) {
    const current = pending.pop();
    if (current === sourceId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    workflow.edges
      .filter((edge) => edge.source === current)
      .forEach((edge) => pending.push(edge.target));
  }
  return false;
}

function setWorkflowZoom(zoom) {
  const next = Math.max(0.5, Math.min(1.5, zoom));
  workflowCanvas.dataset.zoom = String(next);
  workflowCanvas.style.transform = `scale(${next})`;
  workflowCanvas.style.transformOrigin = "top left";
  document.querySelector("#workflow-zoom-reset").textContent = `${Math.round(next * 100)}%`;
}

function updateWorkflowFullscreenState() {
  const isFullscreen = document.fullscreenElement === workflowFlowSection
    || workflowFlowSection.classList.contains("is-fullscreen");
  workflowFullscreenButton.textContent = isFullscreen ? "退出全屏" : "全屏编辑";
  workflowFullscreenButton.setAttribute("aria-pressed", String(isFullscreen));
  document.body.classList.toggle("workflow-canvas-fullscreen", isFullscreen);
}

async function toggleWorkflowFullscreen() {
  if (document.fullscreenElement === workflowFlowSection) {
    await document.exitFullscreen();
    return;
  }
  if (workflowFlowSection.classList.contains("is-fullscreen")) {
    workflowFlowSection.classList.remove("is-fullscreen");
    updateWorkflowFullscreenState();
    workflowFullscreenButton.focus();
    return;
  }
  try {
    await workflowFlowSection.requestFullscreen();
  } catch {
    workflowFlowSection.classList.add("is-fullscreen");
    updateWorkflowFullscreenState();
  }
}

function autoArrangeWorkflow() {
  const workflow = currentWorkflow();
  if (!workflow) return;
  const incoming = new Map(workflow.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(workflow.nodes.map((node) => [node.id, []]));
  workflow.edges.forEach((edge) => {
    incoming.set(edge.target, incoming.get(edge.target) + 1);
    outgoing.get(edge.source).push(edge.target);
  });
  let frontier = workflow.nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id);
  let column = 0;
  const placed = new Set();
  while (frontier.length) {
    const next = [];
    frontier.forEach((nodeId, row) => {
      const node = workflow.nodes.find((item) => item.id === nodeId);
      if (placed.has(nodeId)) return;
      placed.add(nodeId);
      node.position = { x: 330 + column * 330, y: 70 + row * 190 };
      outgoing.get(nodeId).forEach((target) => {
        incoming.set(target, incoming.get(target) - 1);
        if (incoming.get(target) === 0) next.push(target);
      });
    });
    frontier = next;
    column += 1;
  }
  workflow.nodes.filter((node) => !placed.has(node.id)).forEach((node, index) => {
    node.position = { x: 330 + index * 330, y: 800 };
  });
  renderWorkflowCanvas();
}

function renderWorkflowEditor(workflow) {
  if (!workflow) return;
  ensureGraph(workflow);
  workflowForm.elements.id.value = workflow.id;
  workflowForm.elements.name.value = workflow.name;
  workflowForm.elements.description.value = workflow.description || "";
  document.querySelector("#workflow-editor-title").textContent = workflow.name;
  const status = document.querySelector("#workflow-editor-status");
  status.textContent = workflow.status === "published" ? "已发布" : workflow.status === "disabled" ? "已停用" : "草稿";
  status.className = `status-chip ${workflow.status === "draft" ? "neutral" : ""}`;
  document.querySelector("#workflow-disable").hidden = workflow.status !== "published";
  document.querySelector("#workflow-publish").hidden = workflow.status === "published";
  renderWorkflowCanvas();
}

async function fetchWorkflowSettings() {
  const agentId = window.getSelectedAgentId?.() || "";
  if (!agentId) throw new Error("请先新增一个智能体。");
  const agentQuery = `agent_id=${encodeURIComponent(agentId)}`;
  const [listResult, resourceResult] = await Promise.allSettled([
    workflowRequest(`/api/admin/workflows?${agentQuery}`),
    workflowRequest(`/api/admin/resources?${agentQuery}`),
  ]);
  if (listResult.status === "rejected") throw listResult.reason;
  workflows = listResult.value;
  workflows.forEach(ensureGraph);
  renderWorkflowList();
  if (resourceResult.status === "fulfilled") {
    workflowResources.knowledge_folders = resourceResult.value.knowledge_folders || [];
    workflowResources.http_tools = resourceResult.value.http_tools || [];
  }
  if (currentWorkflow()) renderWorkflowEditor(currentWorkflow());
  if (resourceResult.status === "rejected") {
    workflowToast(`工作流列表已加载，但资源选项加载失败：${resourceResult.reason.message}`);
  }
}

window.loadWorkflowSettings = () => fetchWorkflowSettings().catch((error) => workflowToast(error.message));
workflowSearch.addEventListener("input", () => {
  workflowSearchTerm = workflowSearch.value.trim().toLocaleLowerCase();
  renderWorkflowList();
});
document.querySelector("#workflow-create").addEventListener("click", () => {
  const node = defaultNode("agent");
  const draft = { id: `new-${crypto.randomUUID()}`, name: "新工作流", description: "", status: "draft", nodes: [node], edges: [], node_count: 1 };
  workflows.unshift(draft);
  openWorkflowEditor(draft);
});
document.querySelector("#workflow-back").addEventListener("click", returnToWorkflowList);
document.querySelectorAll("[data-add-node]").forEach((button) => button.addEventListener("click", () => {
  const workflow = currentWorkflow();
  if (!workflow) return;
  const node = defaultNode(button.dataset.addNode, workflow.nodes.length);
  workflow.nodes.push(node);
  selectedNodeId = node.id;
  selectedEdgeId = null;
  renderWorkflowEditor(workflow);
  openWorkflowNodeConfig(node);
}));
document.querySelector("#workflow-auto-layout").addEventListener("click", autoArrangeWorkflow);
document.querySelector("#workflow-zoom-in").addEventListener("click", () => {
  setWorkflowZoom(Number(workflowCanvas.dataset.zoom || 1) + 0.1);
});
document.querySelector("#workflow-zoom-out").addEventListener("click", () => {
  setWorkflowZoom(Number(workflowCanvas.dataset.zoom || 1) - 0.1);
});
document.querySelector("#workflow-zoom-reset").addEventListener("click", () => setWorkflowZoom(1));
workflowFullscreenButton.addEventListener("click", toggleWorkflowFullscreen);
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) workflowFullscreenButton.focus();
  updateWorkflowFullscreenState();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && workflowFlowSection.classList.contains("is-fullscreen")) {
    workflowFlowSection.classList.remove("is-fullscreen");
    updateWorkflowFullscreenState();
    workflowFullscreenButton.focus();
  }
});
document.querySelector("#workflow-delete-edge").addEventListener("click", () => {
  const workflow = currentWorkflow();
  if (!workflow || !selectedEdgeId) return;
  workflow.edges = workflow.edges.filter((edge) => edge.id !== selectedEdgeId);
  selectedEdgeId = null;
  renderWorkflowCanvas();
});
workflowCanvasViewport.addEventListener("pointerdown", (event) => {
  if (event.target.closest(".workflow-canvas-node") || event.target.closest(".workflow-start-node")) return;
  workflowPan = { x: event.clientX, y: event.clientY, left: workflowCanvasViewport.scrollLeft, top: workflowCanvasViewport.scrollTop };
  workflowCanvasViewport.classList.add("panning");
  workflowCanvasViewport.setPointerCapture(event.pointerId);
});
workflowCanvasViewport.addEventListener("pointermove", (event) => {
  if (!workflowPan) return;
  workflowCanvasViewport.scrollLeft = workflowPan.left - (event.clientX - workflowPan.x);
  workflowCanvasViewport.scrollTop = workflowPan.top - (event.clientY - workflowPan.y);
});
workflowCanvasViewport.addEventListener("pointerup", () => {
  workflowPan = null;
  workflowCanvasViewport.classList.remove("panning");
});
workflowCanvasViewport.addEventListener("wheel", (event) => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  const current = Number(workflowCanvas.dataset.zoom || 1);
  setWorkflowZoom(current * (event.deltaY < 0 ? 1.1 : 0.9));
}, { passive: false });
workflowCanvas.addEventListener("pointerup", (event) => {
  if (pendingConnection && !event.target.closest(".input-port")) clearWorkflowConnection();
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Delete" && event.key !== "Backspace") return;
  if (event.target.matches("input,textarea,select,[contenteditable=true]")) return;
  if (selectedEdgeId) document.querySelector("#workflow-delete-edge").click();
  else if (selectedNode()) {
    openWorkflowNodeConfig(selectedNode());
    workflowInspector.querySelector(".workflow-node-remove")?.click();
  }
});
workflowNodeDialog.addEventListener("click", (event) => {
  if (event.target === workflowNodeDialog) workflowNodeDialog.close();
});

workflowForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const workflow = currentWorkflow();
  if (!workflow) return;
  try {
    const payload = {
      agent_id: window.getSelectedAgentId?.() || "",
      name: workflowForm.elements.name.value.trim(),
      description: workflowForm.elements.description.value.trim(),
      nodes: workflow.nodes,
      edges: workflow.edges,
    };
    const isNew = workflow.id.startsWith("new-");
    const saved = await workflowRequest(isNew ? "/api/admin/workflows" : `/api/admin/workflows/${encodeURIComponent(workflow.id)}`, {
      method: isNew ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    workflows = workflows.filter((item) => item.id !== workflow.id);
    workflows.unshift(saved);
    selectedWorkflowId = saved.id;
    selectedNodeId = saved.nodes[0]?.id || null;
    renderWorkflowList();
    renderWorkflowEditor(saved);
    workflowToast("工作流草稿已保存。");
  } catch (error) {
    workflowToast(error.message);
  }
});
document.querySelector("#workflow-publish").addEventListener("click", async () => {
  const workflow = currentWorkflow();
  if (!workflow || workflow.id.startsWith("new-")) { workflowToast("请先保存工作流草稿。"); return; }
  try {
    const saved = await workflowRequest(`/api/admin/workflows/${encodeURIComponent(workflow.id)}/publish?agent_id=${encodeURIComponent(window.getSelectedAgentId?.() || "")}`, { method: "POST" });
    workflows = workflows.map((item) => item.id === saved.id ? saved : item);
    renderWorkflowList();
    renderWorkflowEditor(saved);
    workflowToast("工作流已发布。");
  } catch (error) {
    workflowToast(error.message);
  }
});
document.querySelector("#workflow-disable").addEventListener("click", async () => {
  const workflow = currentWorkflow();
  if (!workflow) return;
  try {
    const saved = await workflowRequest(`/api/admin/workflows/${encodeURIComponent(workflow.id)}/disable?agent_id=${encodeURIComponent(window.getSelectedAgentId?.() || "")}`, { method: "POST" });
    workflows = workflows.map((item) => item.id === saved.id ? saved : item);
    renderWorkflowList();
    renderWorkflowEditor(saved);
    workflowToast("工作流已停用。");
  } catch (error) {
    workflowToast(error.message);
  }
});
document.querySelector("#workflow-run").addEventListener("click", async (event) => {
  const workflow = currentWorkflow();
  const input = document.querySelector("#workflow-run-input").value.trim();
  const result = document.querySelector("#workflow-run-result");
  if (!workflow || workflow.id.startsWith("new-")) { workflowToast("请先保存工作流。"); return; }
  if (!input) { workflowToast("请输入测试内容。"); return; }
  event.currentTarget.disabled = true;
  result.hidden = false;
  result.textContent = "正在执行…";
  try {
    const payload = await workflowRequest(`/api/admin/workflows/${encodeURIComponent(workflow.id)}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input }),
    });
    result.textContent = (payload.steps || []).map((step) => `${step.index}. ${step.name} · ${step.status === "skipped" ? "已跳过" : "已完成"}\n${step.output}`).join("\n\n") || payload.output || "工作流没有返回文本。";
  } catch (error) {
    result.textContent = error.message;
  } finally {
    event.currentTarget.disabled = false;
  }
});
document.querySelector("#workflow-delete").addEventListener("click", async () => {
  const workflow = currentWorkflow();
  if (!workflow) return;
  if (workflow.id.startsWith("new-")) {
    workflows = workflows.filter((item) => item.id !== workflow.id);
    returnToWorkflowList();
    return;
  }
  const deleteDialog = document.querySelector("#workflow-delete-dialog");
  document.querySelector("#workflow-delete-message").textContent = `确定删除“${workflow.name}”吗？删除后无法恢复。`;
  const confirmed = new Promise((resolve) => {
    deleteDialog.addEventListener("close", () => resolve(deleteDialog.returnValue === "confirm"), { once: true });
  });
  deleteDialog.showModal();
  if (!(await confirmed)) return;
  try {
    await workflowRequest(`/api/admin/workflows/${encodeURIComponent(workflow.id)}?agent_id=${encodeURIComponent(window.getSelectedAgentId?.() || "")}`, { method: "DELETE" });
    workflows = workflows.filter((item) => item.id !== workflow.id);
    selectedWorkflowId = null;
    returnToWorkflowList();
    workflowToast("工作流已删除。");
  } catch (error) {
    workflowToast(error.message);
  }
});
