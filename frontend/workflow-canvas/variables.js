export const variableTypes = ["string", "integer", "number", "boolean", "object", "array"];
const field = (path, type, label) => ({ path, type, label });
const output = [field("", "object", "完整节点结果"), field("/output", "string", "输出文本")];
export const outputDefinitions = {
  agent: output,
  knowledge: [...output, field("/documents", "array", "检索片段列表")],
  http: [...output, field("/status_code", "integer", "HTTP 状态码"), field("/content_type", "string", "响应内容类型"), field("/body", "any", "响应正文（类型取决于接口）")],
  condition: [...output, field("/matched", "boolean", "条件是否成立")],
};
export function nodeOutputFields(node) {
  return [...new Map([...(outputDefinitions[node.type] || []), ...(node.config.output_fields || [])].map((item) => [item.path, item])).values()];
}
export const escapePointer = (value) => value.replaceAll("~", "~0").replaceAll("/", "~1");
export const pointerParts = (path) => path ? path.slice(1).split("/").map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~")) : [];
export const validPointer = (path) => typeof path === "string" && path.length <= 500 && (!path || path.startsWith("/")) && !/[{}\x00-\x1f]|~(?![01])/.test(path);
export const tokenFor = (ref) => `{{node:${ref.node_id}:${ref.path}}}`;
export const compatibleType = (actual, expected) => !expected || expected === "any" || actual === expected || (actual === "integer" && expected === "number");
export function upstreamIds(document, id) {
  const found = new Set(), pending = [id];
  while (pending.length) {
    const target = pending.pop();
    for (const edge of document.edges) if (edge.target === target && !found.has(edge.source)) { found.add(edge.source); pending.push(edge.source); }
  }
  found.delete(id); return found;
}
export function variableOptions(document, nodeId) {
  const ancestors = upstreamIds(document, nodeId);
  return [{ node_id: "input", path: "", type: "string", label: "用户输入", nodeName: "流程入口" },
    ...document.nodes.filter((node) => ancestors.has(node.id)).flatMap((node) =>
      nodeOutputFields(node).map((item) => ({ ...item, node_id: node.id, nodeName: node.name })))];
}
export function referenceLabel(reference, document) {
  const source = document.nodes.find((node) => node.id === reference.node_id);
  if (reference.node_id === "input") return "流程入口 / 用户输入";
  const output = source && nodeOutputFields(source).find((item) => item.path === reference.path);
  return `${source?.name || "已删除节点"} / ${output?.label || reference.path || "完整结果"}`;
}
function templateStrings(value) {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(templateStrings);
  return [];
}
export function variableError(node, document, resources) {
  const fields = node.config.output_fields || [], seen = new Set();
  if (fields.length > 100) return "输出字段最多 100 项";
  for (const item of fields) {
    if (!validPointer(item.path) || (item.path !== "/body" && !item.path.startsWith("/body/")) || seen.has(item.path) || !variableTypes.includes(item.type) || item.label.length > 100) return "输出字段须使用唯一的 /body 或其子路径，并选择类型与有效名称";
    seen.add(item.path);
  }
  const options = variableOptions(document, node.id);
  const bindings = node.config.bindings || {};
  const references = Object.entries(bindings).map(([target, ref]) => ({ ...ref, target }));
  let values;
  if (node.type === "http") {
    try { values = JSON.parse(node.parametersText); } catch { return "参数 JSON 格式不正确"; }
    const definitions = resources.http_tools.find((tool) => tool.id === node.config.tool_id)?.parameters;
    if (definitions) {
      for (const name of Object.keys(values)) if (!definitions.some((item) => item.name === name)) return `参数 ${name} 未在工具中定义`;
      for (const parameter of definitions) {
        const present = Object.hasOwn(values, parameter.name);
        if (!present && parameter.required) return `请配置必填参数 ${parameter.name}`;
        if (!present || bindings[`/parameters/${escapePointer(parameter.name)}`]) continue;
        const value = values[parameter.name];
        const actual = Array.isArray(value) ? "array" : value === null ? "null" : typeof value === "number" && Number.isInteger(value) ? "integer" : typeof value;
        if (!compatibleType(actual, parameter.type)) return `参数 ${parameter.name} 的固定值必须是 ${parameter.type}`;
      }
    }
    // Exclude dormant values replaced by bindings, including nested parameters.
    for (const target of Object.keys(bindings)) {
      const parts = pointerParts(target).slice(1); let parent = values;
      for (const part of parts.slice(0, -1)) parent = parent && Object.hasOwn(parent, part) ? parent[part] : undefined;
      if (!parent || !Object.hasOwn(parent, parts.at(-1))) return `引用目标 ${target} 已不存在`;
      parent[parts.at(-1)] = null;
    }
  } else {
    const keys = { agent: ["prompt"], knowledge: ["query"], condition: ["subject", "value"] }[node.type];
    values = keys.filter((key) => !bindings[`/${key}`]).map((key) => node.config[key]);
  }
  for (const text of templateStrings(values)) {
    const pattern = /\{\{node:([^:{}]+):([^{}]*)\}\}/g;
    for (const match of text.matchAll(pattern)) references.push({ node_id: match[1], path: match[2] });
    if (text.replace(pattern, "").includes("{{node:")) return "变量占位符格式不正确，请重新插入变量";
  }
  for (const ref of references) {
    const source = options.find((item) => item.node_id === ref.node_id && item.path === ref.path);
    if (!source) return "引用的节点不是当前上游，或输出字段已删除，请重新选择变量";
    if (ref.type && ref.type !== source.type) return "上游字段类型已改变，请重新选择变量";
    if (node.type === "http" && ref.target) {
      const parameter = resources.http_tools.find((tool) => tool.id === node.config.tool_id)?.parameters?.find((item) => `/parameters/${escapePointer(item.name)}` === ref.target);
      if (parameter && !compatibleType(source.type, parameter.type)) return `参数 ${parameter.name} 需要 ${parameter.type}，引用变量为 ${source.type}`;
    }
  }
  return "";
}

export function inferOutputFields(body) {
  const fields = [];
  function visit(value, path, depth) {
    if (fields.length >= 100 || depth > 8 || value === null) return;
    const type = Array.isArray(value) ? "array" : typeof value === "number" ? Number.isInteger(value) ? "integer" : "number" : typeof value;
    if (path !== "/body" && variableTypes.includes(type)) fields.push(field(path, type, pointerParts(path).at(-1)));
    if (type === "object") for (const [key, child] of Object.entries(value)) visit(child, `${path}/${escapePointer(key)}`, depth + 1);
    // List elements are not guaranteed to exist. Only expose the array itself by default.
  }
  visit(body, "/body", 0);
  return fields;
}

export function remapReferences(config, ids) {
  const next = structuredClone(config);
  for (const ref of Object.values(next.bindings || {})) ref.node_id = ids.get(ref.node_id) || ref.node_id;
  function rewrite(value) {
    if (typeof value === "string") return value.replace(/\{\{node:([^:{}]+):([^{}]*)\}\}/g, (token, id, path) => ids.has(id) ? tokenFor({ node_id: ids.get(id), path }) : token);
    if (Array.isArray(value)) return value.map(rewrite);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rewrite(child)]));
    return value;
  }
  for (const key of ["prompt", "query", "subject", "value", "parameters"]) if (Object.hasOwn(next, key)) next[key] = rewrite(next[key]);
  return next;
}
