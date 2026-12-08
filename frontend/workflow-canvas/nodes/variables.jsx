import React, { createContext, useContext, useId, useState } from "react";
import { compatibleType, inferOutputFields, referenceLabel, tokenFor, variableOptions, variableTypes } from "../variables.js";
import { Icon } from "../ui.jsx";

export const VariableContext = createContext(null);

export function VariablePicker({ expected, choose, close }) {
  const { document, node } = useContext(VariableContext);
  const [search, setSearch] = useState("");
  const terms = search.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const options = variableOptions(document, node.id).filter((item) => terms.every((term) => `${item.nodeName} ${item.label} ${item.path} ${item.type}`.toLocaleLowerCase().includes(term)));
  return <section className="ide-variable-picker" aria-label="选择上游变量">
    <header><strong>选择上游变量</strong><button type="button" aria-label="关闭变量选择" onClick={close}><Icon name="close" size={14} /></button></header>
    <input autoFocus type="search" aria-label="搜索变量" placeholder="搜索节点、字段或类型" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }} />
    <div className="ide-variable-options">{options.map((item) => {
      const allowed = compatibleType(item.type, expected);
      return <button type="button" key={`${item.node_id}:${item.path}`} disabled={!allowed} title={!allowed ? `需要 ${expected} 类型` : item.path || "完整结果"} onClick={() => choose({ node_id: item.node_id, path: item.path, type: item.type })}>
        <span><small>{item.nodeName}</small><strong>{item.label}</strong><code>{item.path || "/"}</code></span><em>{item.type}</em>
      </button>;
    })}{!options.length && <p className="ide-hint">没有匹配变量。请先连接上游节点，并配置 HTTP 输出字段。</p>}</div>
    <small>只列出沿连线可到达的上游节点。被分支跳过的输出不可读取。</small>
  </section>;
}

export function BoundField({ label, target, expected, children }) {
  const { document, node, update } = useContext(VariableContext), id = useId();
  const binding = node.config.bindings?.[target];
  const [open, setOpen] = useState(false);
  function choose(reference) { update({ bindings: { ...node.config.bindings, [target]: reference } }); setOpen(false); }
  function fixed() {
    if (!binding) { setOpen(false); return; }
    const bindings = { ...node.config.bindings }; delete bindings[target]; update({ bindings }); setOpen(false);
  }
  return <div className="ide-bound-field">
    <div className="ide-bound-heading"><span id={id}>{label}{expected && <small>{expected}</small>}</span><div className="ide-value-mode" aria-label={`${label}输入方式`}>
      <button type="button" aria-pressed={!binding} onClick={fixed}>固定值</button><button type="button" aria-pressed={!!binding} onClick={() => setOpen(!open)}>变量</button>
    </div></div>
    {binding ? <button type="button" className="ide-reference-value" aria-labelledby={id} onClick={() => setOpen(!open)}><Icon name="link" size={14} /><span>{referenceLabel(binding, document)}</span><small>{binding.type}</small></button> : children}
    {open && <VariablePicker expected={expected} choose={choose} close={() => setOpen(false)} />}
  </div>;
}

export function TemplateInput({ label, target, value, change, rows = 6 }) {
  const { node } = useContext(VariableContext);
  const [picker, setPicker] = useState(false);
  return <BoundField label={label} target={target}>
    <textarea aria-label={label} rows={rows} maxLength={12000} value={value} onChange={(event) => change(event.target.value)} />
    {!node.config.bindings?.[target] && <div className="ide-variables">
      <button type="button" onClick={() => change(`${value}{{input}}`)}>用户输入</button>
      <button type="button" onClick={() => change(`${value}{{previous}}`)}>上游汇总</button>
      <button type="button" onClick={() => setPicker(!picker)}>插入字段变量</button>
    </div>}
    {picker && <VariablePicker choose={(ref) => { change(`${value}${tokenFor(ref)}`); setPicker(false); }} close={() => setPicker(false)} />}
  </BoundField>;
}

export function HttpOutputFields({ node, update }) {
  const [sample, setSample] = useState(""), [candidates, setCandidates] = useState(null), [error, setError] = useState("");
  const fields = node.config.output_fields || [];
  function edit(index, patch) { update({ output_fields: fields.map((field, position) => position === index ? { ...field, ...patch } : field) }); }
  function infer() {
    try { const next = inferOutputFields(JSON.parse(sample)); setCandidates(next); setError(next.length ? "" : "样例中没有可识别的字段；响应正文仍可作为整体引用。"); }
    catch { setError("请输入有效的接口响应正文 JSON。"); setCandidates(null); }
  }
  return <section className="ide-output-fields"><div className="ide-section-title"><strong>响应输出字段</strong><button type="button" disabled={fields.length >= 100} onClick={() => update({ output_fields: [...fields, { path: "/body/", label: "", type: "string" }] })}>添加字段</button></div>
    <p className="ide-hint">状态码、完整响应与正文已内置。声明正文路径后，下游即可引用具体字段；不改变接口返回值。</p>
    {fields.map((field, index) => <div className="ide-output-field" key={index}>
      <input aria-label={`输出字段 ${index + 1} 名称`} placeholder="字段名称" maxLength={100} value={field.label} onChange={(event) => edit(index, { label: event.target.value })} />
      <select aria-label={`输出字段 ${index + 1} 类型`} value={field.type} onChange={(event) => edit(index, { type: event.target.value })}>{variableTypes.map((type) => <option key={type}>{type}</option>)}</select>
      <button type="button" aria-label={`删除输出字段 ${index + 1}`} onClick={() => update({ output_fields: fields.filter((_, position) => position !== index) })}><Icon name="trash" size={14} /></button>
      <input className="ide-code" aria-label={`输出字段 ${index + 1} 路径`} placeholder="/body/data/amount" maxLength={500} value={field.path} onChange={(event) => edit(index, { path: event.target.value })} />
    </div>)}
    <details><summary>从响应样例生成字段</summary><p className="ide-hint">粘贴接口响应正文，仅提取字段名称和类型。样例值不会保存；数组默认声明为整体。</p>
      <textarea className="ide-code" aria-label="响应正文 JSON 样例" rows={7} maxLength={100000} spellCheck={false} value={sample} onChange={(event) => { setSample(event.target.value); setCandidates(null); }} />
      <button type="button" onClick={infer}>识别字段</button>
      {error && <p className="ide-validation" role="alert">{error}</p>}
      {candidates?.length > 0 && <div className="ide-output-candidates"><p>识别到 {candidates.length} 个候选字段（最多 100 个）</p><div>{candidates.map((field) => <code key={field.path}>{field.path}<span>{field.type}</span></code>)}</div><button type="button" onClick={() => { update({ output_fields: candidates }); setCandidates(null); setSample(""); }}>确认替换输出字段</button></div>}
    </details>
  </section>;
}
