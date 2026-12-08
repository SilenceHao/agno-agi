import { definitions } from "./nodes/definitions.js";
import { variableError } from "./variables.js";

export const NODE_WIDTH = 260;
export const NODE_HEIGHT = 166;
export const MAX_NODES = 30;
export const MAX_EDGES = 120;
export const ENTRY_NODE_ID = "workflow-entry";
export const clampPosition = ({ x, y }) => ({ x: Math.round(Math.max(0, Math.min(10000, x))), y: Math.round(Math.max(0, Math.min(10000, y))) });

export function initialEntryPosition(document) {
  const roots = document.nodes.filter((node) => !document.edges.some((edge) => edge.target === node.id));
  return roots.length ? clampPosition({ x: Math.min(...roots.map((node) => node.position.x)) - 210, y: Math.min(...roots.map((node) => node.position.y)) + 60 }) : { x: 70, y: 160 };
}

export function loadDocument(workflow) {
  const document = structuredClone(workflow);
  document.description ||= "";
  document.nodes ||= [];
  document.edges ||= document.nodes.slice(1).map((node, index) => ({
    id: crypto.randomUUID(), source: document.nodes[index].id, target: node.id, source_handle: "output", target_handle: "input",
  }));
  document.nodes.forEach((node, index) => {
    node.position ||= { x: 280 + index * 320, y: 120 };
    if (node.type === "http") node.parametersText = JSON.stringify(node.config.parameters || {}, null, 2);
  });
  document.entry_position ||= initialEntryPosition(document);
  return document;
}

export function uniqueName(document, base) {
  const names = new Set(document.nodes.map((node) => node.name.trim().toLowerCase()));
  let name = base, suffix = 2;
  while (names.has(name.toLowerCase())) name = `${base.slice(0, 70)} ${suffix++}`;
  return name;
}

export function connectionError(document, connection, replacingId) {
  const { source, target, sourceHandle, targetHandle } = connection;
  const from = document.nodes.find((node) => node.id === source);
  if (!from || !document.nodes.some((node) => node.id === target) || targetHandle !== "input") return "请连接到有效节点的输入端口";
  if (!definitions[from.type]?.outputs.some(({ id }) => id === sourceHandle)) return "请选择有效的输出端口";
  const edges = document.edges.filter((edge) => edge.id !== replacingId);
  if (edges.length >= MAX_EDGES) return `最多支持 ${MAX_EDGES} 条连线`;
  if (edges.some((edge) => edge.source === source && edge.target === target && edge.source_handle === sourceHandle)) return "两个端口已经连接";
  const pending = [target], visited = new Set();
  while (pending.length) {
    const id = pending.pop();
    if (id === source) return "不能连接到自身或上游节点";
    if (visited.has(id)) continue;
    visited.add(id);
    edges.filter((edge) => edge.source === id).forEach((edge) => pending.push(edge.target));
  }
  return "";
}

export function nodeError(node, document, resources) {
  const definition = definitions[node.type];
  if (!definition) return "当前编辑器不支持此节点类型";
  if (!node.name.trim() || node.name.trim().length > 80) return "名称必填，且不能超过 80 字符";
  if (document.nodes.some((other) => other.id !== node.id && other.name.trim().toLowerCase() === node.name.trim().toLowerCase())) return "节点名称不能重复";
  if (node.type === "http") {
    try {
      const parameters = JSON.parse(node.parametersText);
      if (!parameters || Array.isArray(parameters) || typeof parameters !== "object") return "参数必须为 JSON 对象";
    } catch { return "参数 JSON 格式不正确"; }
  }
  const config = { ...node.config };
  for (const key of ["prompt", "query", "value"]) if (config.bindings?.[`/${key}`]) config[key] = "variable";
  return definition.validate(config, resources) || variableError(node, document, resources);
}

export function validateDocument(document, resources) {
  const issues = [];
  if (!document.name.trim() || document.name.trim().length > 100) issues.push({ message: "工作流名称必填，且不能超过 100 字符" });
  if (document.description.length > 500) issues.push({ message: "说明不能超过 500 字符" });
  if (!document.nodes.length || document.nodes.length > MAX_NODES) issues.push({ message: `工作流需要 1–${MAX_NODES} 个节点` });
  for (const node of document.nodes) {
    const message = nodeError(node, document, resources);
    if (message) issues.push({ nodeId: node.id, message: `${node.name || "未命名节点"}：${message}` });
  }
  for (const edge of document.edges) {
    const message = connectionError(document, { source: edge.source, target: edge.target, sourceHandle: edge.source_handle, targetHandle: edge.target_handle || "input" }, edge.id);
    if (message) issues.push({ nodeId: edge.source, message });
  }
  return issues;
}

// Entry coordinates are layout metadata; executable nodes retain their existing contract.
export function serializeDocument(document, agentId) {
  return {
    agent_id: agentId, name: document.name.trim(), description: document.description.trim(),
    entry_position: clampPosition(document.entry_position),
    nodes: document.nodes.map((node) => ({
      id: node.id, type: node.type, name: node.name.trim(), position: clampPosition(node.position),
      config: node.type === "http" ? { ...node.config, parameters: JSON.parse(node.parametersText) } : structuredClone(node.config),
    })),
    edges: document.edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target, source_handle: edge.source_handle, target_handle: "input" })),
  };
}

export function fingerprint(document) {
  return JSON.stringify({ name: document.name, description: document.description, nodes: document.nodes, edges: document.edges, entry_position: document.entry_position });
}
