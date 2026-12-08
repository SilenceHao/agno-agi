import React from "react";
import { operators } from "./definitions.js";
import { BoundField, HttpOutputFields, TemplateInput } from "./variables.jsx";
import { escapePointer } from "../variables.js";

export function Field({ label, children, hint }) {
  const id = React.useId();
  return <label className="ide-field"><span id={id}>{label}</span>{React.cloneElement(children, { "aria-labelledby": id, "aria-describedby": hint ? `${id}-hint` : undefined })}{hint && <small id={`${id}-hint`}>{hint}</small>}</label>;
}

export function AgentConfig({ node, update }) {
  return <><TemplateInput label="提示词" target="/prompt" value={node.config.prompt} change={(prompt) => update({ prompt })} /><details><summary>高级配置</summary><label className="ide-check"><input type="checkbox" checked={node.config.deep_thinking} onChange={(event) => update({ deep_thinking: event.target.checked })} />深度思考</label><p className="ide-hint">使用当前智能体已配置的模型和工具权限。</p></details></>;
}

export function KnowledgeConfig({ node, update, resources }) {
  return <><TemplateInput label="检索问题" target="/query" value={node.config.query} change={(query) => update({ query })} /><Field label="知识库目录" hint="不选目录时，检索运行用户有权限访问的范围。"><select multiple size={Math.min(6, Math.max(3, resources.knowledge_folders.length))} value={node.config.folder_ids} onChange={(event) => update({ folder_ids: [...event.target.selectedOptions].map((option) => option.value) })}>{resources.knowledge_folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select></Field><Field label="返回片段数量"><input type="number" min={1} max={20} step={1} value={node.config.max_results} onChange={(event) => update({ max_results: event.target.value === "" ? "" : Number(event.target.value) })} /></Field></>;
}

export function HttpConfig({ node, update, updateNode, resources }) {
  const tool = resources.http_tools.find((item) => item.id === node.config.tool_id);
  let parameters = null;
  try { const parsed = JSON.parse(node.parametersText); if (parsed && !Array.isArray(parsed) && typeof parsed === "object") parameters = parsed; } catch { /* Invalid JSON stays editable in the raw editor. */ }
  function setParameter(name, value, remove = false) {
    const next = { ...parameters }, bindings = { ...node.config.bindings };
    if (remove) { delete next[name]; delete bindings[`/parameters/${escapePointer(name)}`]; }
    else Object.defineProperty(next, name, { value, enumerable: true, configurable: true, writable: true });
    updateNode({ parametersText: JSON.stringify(next, null, 2), config: { ...node.config, parameters: next, bindings } });
  }
  return <><Field label="HTTP 工具"><select value={node.config.tool_id} onChange={(event) => update({ tool_id: event.target.value })}><option value="">选择接口</option>{resources.http_tools.map((tool) => <option key={tool.id} value={tool.id}>{tool.name} · {tool.method}</option>)}</select></Field>
    {parameters && tool?.parameters?.map((parameter) => {
      const present = Object.hasOwn(parameters, parameter.name), target = `/parameters/${escapePointer(parameter.name)}`;
      return <div className="ide-http-parameter" key={parameter.name}><div className="ide-parameter-presence"><small>{parameter.required ? "必填" : "可选"} · {parameter.location}</small><button type="button" onClick={() => setParameter(parameter.name, parameter.type === "boolean" ? false : ["integer", "number"].includes(parameter.type) ? 0 : "", present)}>{present ? "移除参数" : `配置 ${parameter.name}`}</button></div>
        {present && <BoundField label={parameter.name} target={target} expected={parameter.type}>
          {parameter.type === "boolean" ? <select aria-label={`参数 ${parameter.name}`} value={String(parameters[parameter.name])} onChange={(event) => setParameter(parameter.name, event.target.value === "true")}><option value="true">true</option><option value="false">false</option></select> : <input aria-label={`参数 ${parameter.name}`} type={parameter.type === "string" ? "text" : "number"} step={parameter.type === "integer" ? 1 : "any"} value={parameters[parameter.name] ?? ""} onChange={(event) => setParameter(parameter.name, parameter.type === "string" || event.target.value === "" ? event.target.value : Number(event.target.value))} />}
        </BoundField>}{parameter.description && <small className="ide-hint">{parameter.description}</small>}</div>;
    })}
    <details open={!tool?.parameters?.length || !parameters}><summary>请求参数 · JSON</summary><Field label="请求参数 · JSON" hint="固定参数保留在 JSON 中，变量绑定优先于同名固定值；数值和布尔引用保留原类型。"><textarea className="ide-code" spellCheck={false} rows={8} value={node.parametersText} onChange={(event) => updateNode({ parametersText: event.target.value })} /></Field></details>
    <HttpOutputFields node={node} update={update} />
    <details><summary>调用说明</summary><p className="ide-hint">接口地址与鉴权沿用工具管理配置。预览会真实调用接口，写请求可能改变外部数据。</p></details></>;
}

export function ConditionConfig({ node, update, updateNode }) {
  return <><Field label="判断方式"><select value={node.config.operator} onChange={(event) => update({ operator: event.target.value })}>{Object.entries(operators).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    <label className="ide-check"><input type="checkbox" checked={Object.hasOwn(node.config, "subject")} onChange={(event) => {
      if (event.target.checked) update({ subject: "{{previous}}" });
      else { const bindings = { ...node.config.bindings }; delete bindings["/subject"]; const config = { ...node.config, bindings }; delete config.subject; updateNode({ config }); }
    }} />指定判断对象</label>
    {Object.hasOwn(node.config, "subject") && <TemplateInput label="判断对象" target="/subject" rows={3} value={node.config.subject} change={(subject) => update({ subject })} />}
    <TemplateInput label="比较内容" target="/value" rows={3} value={node.config.value} change={(value) => update({ value })} />
    <p className="ide-hint">未指定对象时沿用上游汇总文本，无上游结果时使用用户输入。比较仍按文本规则执行。</p></>;
}

export const configComponents = { agent: AgentConfig, knowledge: KnowledgeConfig, http: HttpConfig, condition: ConditionConfig };
