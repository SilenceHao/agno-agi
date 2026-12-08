import React, { useEffect, useState } from "react";
import { Checkbox, date, InlineError, Modal, Pagination, query, RemoteState, Search, sameIds, toggleIds, useDebounce, useRemote } from "./common.jsx";

export function MemberPanel({ api, role, refresh, busy, remove, add, preview }) {
  const [search, setSearch] = useState(""), [page, setPage] = useState(1), [selection, setSelection] = useState([]);
  const q = useDebounce(search);
  const remote = useRemote(api, `/users?${query({ q, page, role_id: role.id, membership: "assigned" })}`, refresh);
  useEffect(() => setSelection([]), [refresh]);
  const items = remote.data?.items || [], ids = items.map((item) => item.id), selected = new Set(selection);
  const count = ids.filter((id) => selected.has(id)).length;
  return <section><div className="iam-section-heading"><div><h3>关联用户</h3><p>移除只取消此角色，不影响用户的其他角色。</p></div><button className="iam-primary" disabled={busy} onClick={add}>添加用户</button></div><div className="iam-filters"><Search label="搜索关联用户" placeholder="搜索账号、用户 ID 或角色" value={search} onChange={(value) => { setSearch(value); setPage(1); }} /><span className="iam-muted">已选择 {selection.length} / 200 位</span><button disabled={busy || !selection.length} onClick={() => remove(selection)}>移除选中用户</button></div><RemoteState remote={remote} empty="此角色暂无匹配用户，可通过添加用户进行分配。"><div className="iam-table-scroll"><table><thead><tr><th className="iam-check-cell"><Checkbox aria-label="选择本页全部用户" checked={!!ids.length && count === ids.length} mixed={count > 0 && count < ids.length} disabled={busy || (count < ids.length && new Set([...selection, ...ids]).size > 200)} onChange={(event) => setSelection(toggleIds(selection, ids, event.target.checked))} /></th><th>用户账号</th><th>分配时间</th><th>操作</th></tr></thead><tbody>{items.map((user) => <tr key={user.id}><td><Checkbox aria-label={`选择用户 ${user.username}`} checked={selected.has(user.id)} disabled={busy || (!selected.has(user.id) && selection.length >= 200)} onChange={(event) => setSelection(toggleIds(selection, [user.id], event.target.checked))} /></td><td><strong>{user.username}</strong><small className="iam-mono">{user.id}</small></td><td>{date(user.assigned_at)}</td><td><div className="iam-row-actions"><button onClick={() => preview(user)}>最终权限</button><button disabled={busy} onClick={() => remove([user.id])}>移除</button></div></td></tr>)}</tbody></table></div></RemoteState><Pagination data={remote.data} change={setPage} disabled={busy} /></section>;
}

export function AddMembersDrawer({ api, role, close, changed, setDirty, setParentBusy }) {
  const [search, setSearch] = useState(""), [page, setPage] = useState(1), [ids, setIds] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [membersRevision, setMembersRevision] = useState(role.members_revision), [conflict, setConflict] = useState(false);
  const q = useDebounce(search);
  const remote = useRemote(api, `/users?${query({ q, page, role_id: role.id, membership: "unassigned" })}`);
  useEffect(() => { setDirty(ids.length > 0); return () => setDirty(false); }, [ids.length, setDirty]);
  async function save() {
    setBusy(true); setParentBusy(true); setError("");
    try {
      const response = await api(`/roles/${role.id}/members`, { method: "POST", body: JSON.stringify({ revision: membersRevision, action: "add", user_ids: ids }) });
      changed(response); setDirty(false);
    } catch (error) { setError(error.message); setConflict(error.status === 409); }
    finally { setBusy(false); setParentBusy(false); }
  }
  async function reload() {
    setBusy(true); setParentBusy(true);
    try { const current = await api(`/roles/${role.id}`); setMembersRevision(current.members_revision); setIds([]); setConflict(false); setError("成员列表已更新，请重新选择用户"); remote.reload(); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); setParentBusy(false); }
  }
  return <Modal drawer title={`添加用户 · ${role.name}`} close={close} busy={busy} footer={<><span>已选择 {ids.length} / 200 位</span><button disabled={busy} onClick={close}>取消</button><button className="iam-primary" disabled={busy || conflict || !ids.length || ids.length > 200} onClick={save}>{busy ? "正在分配…" : "确认分配"}</button></>}><Search value={search} label="搜索可添加用户" placeholder="搜索账号或用户 ID" onChange={(value) => { setSearch(value); setPage(1); }} /><InlineError error={error} />{conflict && <button disabled={busy} onClick={reload}>重新加载成员并重新选择</button>}<RemoteState remote={remote} empty="没有可添加的用户，或所有匹配用户已关联此角色。"><div className="iam-picker-list">{remote.data?.items.map((user) => <label key={user.id}><Checkbox checked={ids.includes(user.id)} disabled={busy || (!ids.includes(user.id) && ids.length >= 200)} onChange={(event) => setIds(toggleIds(ids, [user.id], event.target.checked))} /><span><strong>{user.username}</strong><small className="iam-mono">{user.id}</small></span></label>)}</div></RemoteState><Pagination data={remote.data} change={setPage} disabled={busy} /></Modal>;
}

export function UserRolesDrawer({ api, user, close, changed, setDirty, setParentBusy }) {
  const current = useRemote(api, `/users/${user.id}/roles`);
  const [draft, setDraft] = useState(null), [search, setSearch] = useState(""), [page, setPage] = useState(1), [busy, setBusy] = useState(false), [error, setError] = useState(""), [conflict, setConflict] = useState(false);
  const q = useDebounce(search), roles = useRemote(api, `/roles?${query({ q, page })}`);
  const baseline = current.data?.roles.map((role) => role.id) || [], ids = draft || baseline;
  const dirty = !!draft && !sameIds(ids, baseline);
  useEffect(() => { setDirty(dirty); return () => setDirty(false); }, [dirty, setDirty]);
  async function save() {
    setBusy(true); setParentBusy(true); setError("");
    try {
      await api(`/users/${user.id}/roles`, { method: "PUT", body: JSON.stringify({ role_ids: ids, revision: current.data.revision }) });
      setDirty(false); changed();
    } catch (error) { setError(error.message); setConflict(error.status === 409); }
    finally { setBusy(false); setParentBusy(false); }
  }
  return <Modal drawer title={`分配角色 · ${user.username}`} close={close} busy={busy} footer={<><span>已选择 {ids.length} 个角色</span><button disabled={busy} onClick={close}>取消</button><button className="iam-primary" disabled={busy || current.loading || !!current.error || !dirty || conflict} onClick={save}>{busy ? "正在保存…" : "保存角色分配"}</button></>}><p className="iam-muted">多个角色的授权合并生效。取消所有角色后，该用户将没有角色资源授权。</p><InlineError error={error || current.error} />{current.error && <button onClick={current.reload}>重新加载用户角色</button>}{conflict && <button onClick={() => { setDraft(null); setConflict(false); setError(""); current.reload(); }}>放弃本次选择并加载最新角色</button>}<Search label="搜索可分配角色" value={search} onChange={(value) => { setSearch(value); setPage(1); }} /><RemoteState remote={roles} empty="没有匹配角色"><div className="iam-picker-list">{roles.data?.items.map((role) => <label key={role.id}><Checkbox checked={ids.includes(role.id)} disabled={busy || current.loading || !!current.error} onChange={(event) => setDraft(toggleIds(ids, [role.id], event.target.checked))} /><span><strong>{role.name}</strong><small>{role.description || "未填写说明"}</small></span>{!!role.is_system && <span className="iam-badge">系统</span>}</label>)}</div></RemoteState><Pagination data={roles.data} change={setPage} disabled={busy} /></Modal>;
}
