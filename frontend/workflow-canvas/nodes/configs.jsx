import React from "react";
import { operators } from "./definitions.js";

export function Field({ label, children, hint }) {
  const id = React.useId();
  return <label className="ide-field"><span id={id}>{label}</span>{React.cloneElement(children, { "aria-labelledby": id, "aria-describedby": hint ? `${id}-hint` : undefined })}{hint && <small id={`${id}-hint`}>{hint}</small>}</label>;
}
function Variables({ value, change }) {
  return <div className="ide-variables"><span>插入变量</span><button type="button" onClick={() => change(`${value}{{input}}`)}>用户输入</button><button type="button" onClick={() => change(`${value}{{previous}}`)}>上游结果</button></div>;
}
function TemplateField({ label, value, change, multiline = true }) {
  return <div><Field label={label}>{multiline ? <textarea rows={6} value={value} maxLength={12000} onChange={(event) => change(event.target.value)} /> : <input value={value} maxLength={12000} onChange={(event) => change(event.target.value)} />}</Field><Variables value={value} change={change} /></div>;
}

export function AgentConfig({ node, update }) {
  return <><TemplateField label="提示词" value={node.config.prompt} change={(prompt) => update({ prompt })} /><details><summary>高级配置</summary><label className="ide-check"><input type="checkbox" checked={node.config.deep_thinking} onChange={(event) => update({ deep_thinking: event.target.checked })} />深度思考</label><p className="ide-hint">使用当前智能体已配置的模型和工具权限。</p></details></>;
}

export function KnowledgeConfig({ node, update, resources }) {
  return <><TemplateField label="检索问题" value={node.config.query} change={(query) => update({ query })} /><Field label="知识库目录" hint="不选目录时，检索运行用户有权限访问的范围。"><select multiple size={Math.min(6, Math.max(3, resources.knowledge_folders.length))} value={node.config.folder_ids} onChange={(event) => update({ folder_ids: [...event.target.selectedOptions].map((option) => option.value) })}>{resources.knowledge_folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select></Field><Field label="返回片段数量"><input type="number" min={1} max={20} step={1} value={node.config.max_results} onChange={(event) => update({ max_results: event.target.value === "" ? "" : Number(event.target.value) })} /></Field></>;
}

export function HttpConfig({ node, update, updateNode, resources }) {
  return <><Field label="HTTP 工具"><select value={node.config.tool_id} onChange={(event) => update({ tool_id: event.target.value })}><option value="">选择接口</option>{resources.http_tools.map((tool) => <option key={tool.id} value={tool.id}>{tool.name} · {tool.method}</option>)}</select></Field><Field label="请求参数 · JSON" hint="参数必须是 JSON 对象；顶层字符串支持 {{input}} 和 {{previous}}。"><textarea className="ide-code" spellCheck={false} rows={12} value={node.parametersText} onChange={(event) => updateNode({ parametersText: event.target.value })} /></Field><details><summary>调用说明</summary><p className="ide-hint">接口地址与鉴权沿用工具管理配置。预览会真实调用接口，写请求可能改变外部数据。</p></details></>;
}

export function ConditionConfig({ node, update }) {
  return <><Field label="判断方式"><select value={node.config.operator} onChange={(event) => update({ operator: event.target.value })}>{Object.entries(operators).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field><Field label="比较内容"><textarea rows={4} maxLength={12000} value={node.config.value} onChange={(event) => update({ value: event.target.value })} /></Field><p className="ide-hint">比较所有已执行上游节点的文本；无上游时比较用户输入。请分别连接「成立」和「不成立」出口。</p></>;
}

export const configComponents = { agent: AgentConfig, knowledge: KnowledgeConfig, http: HttpConfig, condition: ConditionConfig };
