import React, { useState } from "react";
import { Checkbox, InlineError, Pagination, query, RemoteState, Search, toggleIds, useDebounce, useRemote } from "./common.jsx";

export function ResourcePermissionPanel({ api, kind, ids, update, busy, refresh, setBusy, report }) {
  const knowledge = kind === "knowledge_folder";
  const [search, setSearch] = useState(""), [page, setPage] = useState(1), [onlySelected, setOnlySelected] = useState(false), [expanded, setExpanded] = useState(true);
  const q = useDebounce(search);
  const [error, setError] = useState("");
  const remote = useRemote(api, "/resource-page", refresh, { kind, q, page, selected_ids: onlySelected ? ids : null });
  const items = remote.data?.items || [], visibleIds = items.map((item) => item.id);
  const selected = new Set(ids), selectedCount = visibleIds.filter((id) => selected.has(id)).length;
  async function selectMatching() {
    setBusy(true); setError("");
    try {
      const result = await api(`/resources?${query({ kind, q, ids_only: true })}`);
      update(toggleIds(ids, result.ids, true)); report(`已选择 ${result.ids.length} 个匹配${knowledge ? "目录" : "工具"}，保存授权后生效`);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <section className="iam-resource-panel"><div className="iam-section-heading"><div><h3>{knowledge ? "知识库访问权限" : "工具调用权限"}</h3><p>{knowledge ? "授权范围按目录生效，包含目录中的文档。" : "授权决定用户的调用资格；工具启停和接口配置在工具管理维护。"}</p></div><span>已选择 {ids.length} 项</span></div>
    <div className="iam-filters"><Search value={search} onChange={(value) => { setSearch(value); setPage(1); }} label={knowledge ? "搜索知识库目录" : "搜索工具"} /><div className="iam-segments"><button aria-pressed={!onlySelected} onClick={() => { setOnlySelected(false); setPage(1); }}>全部</button><button aria-pressed={onlySelected} onClick={() => { setOnlySelected(true); setPage(1); }}>已选择</button></div>{!knowledge && <span className="iam-badge">HTTP</span>}</div>
    <div className="iam-bulk"><button disabled={busy || remote.loading || !items.length} onClick={selectMatching}>{q ? "选择全部搜索结果" : "选择全部资源"}</button><button disabled={busy || !selectedCount} onClick={() => update(toggleIds(ids, visibleIds, false))}>取消本页授权</button><button disabled={busy || !ids.length} onClick={() => { update([]); report("已清空当前类型的授权草稿，保存后生效；可取消修改恢复"); }}>清空此类授权</button><small>勾选只修改草稿，保存后生效</small></div><InlineError error={error} />
    {knowledge && <div className="iam-tree-root"><button className="iam-icon" aria-label={expanded ? "收起目录" : "展开目录"} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "⌄" : "›"}</button><Checkbox aria-label="选择本页全部目录" disabled={busy || !items.length} checked={!!items.length && selectedCount === items.length} mixed={selectedCount > 0 && selectedCount < items.length} onChange={(event) => update(toggleIds(ids, visibleIds, event.target.checked))} /><strong>当前智能体知识库</strong><span>本页 {selectedCount} / {items.length}</span></div>}
    {(!knowledge || expanded) && <RemoteState remote={remote} empty={onlySelected ? "没有匹配的已选资源，可切换到全部进行授权。" : "没有匹配资源。请调整搜索，或先在资源中心创建。"}><div className="iam-table-scroll"><table><thead><tr><th className="iam-check-cell">{!knowledge && <Checkbox aria-label="选择本页全部工具" disabled={busy} checked={!!items.length && selectedCount === items.length} mixed={selectedCount > 0 && selectedCount < items.length} onChange={(event) => update(toggleIds(ids, visibleIds, event.target.checked))} />}</th><th>{knowledge ? "目录名称" : "工具名称 / 说明"}</th><th>{knowledge ? "文档数" : "类型 / 状态"}</th><th>授权状态</th></tr></thead><tbody>{items.map((item) => <tr key={item.id} className={selected.has(item.id) ? "is-checked" : ""}><td><Checkbox aria-label={`授权 ${item.name}`} disabled={busy} checked={selected.has(item.id)} onChange={(event) => update(toggleIds(ids, [item.id], event.target.checked))} /></td><td><strong>{knowledge && <span className="iam-folder-mark">▱ </span>}{item.name}</strong>{!knowledge && <small>{item.description || "未填写说明"}</small>}</td><td>{knowledge ? `${item.document_count} 份` : <><span>HTTP · {item.method}</span><small className={item.enabled ? "" : "iam-warning"}>{item.enabled ? "工具已启用" : "工具已停用，授权后仍不可调用"}</small></>}</td><td><span className={selected.has(item.id) ? "iam-status granted" : "iam-status"}>{selected.has(item.id) ? "已选择" : "未授权"}</span></td></tr>)}</tbody></table></div></RemoteState>}
    <Pagination data={remote.data} change={setPage} disabled={busy || remote.loading} />
  </section>;
}
