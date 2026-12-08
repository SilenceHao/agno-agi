import React, { useEffect, useState } from "react";
import { date, InlineError, Modal, Pagination, query, RemoteState, Search, useDebounce, useRemote } from "./common.jsx";

export function RoleSidebar({ api, selectedId, select, create, refresh, busy }) {
  const [search, setSearch] = useState(""), [page, setPage] = useState(1), q = useDebounce(search);
  const remote = useRemote(api, `/roles?${query({ q, page })}`, refresh);
  useEffect(() => { if (!selectedId && remote.data?.items.length) select(remote.data.items[0].id); }, [remote.data, selectedId]);
  return <aside className="iam-sidebar"><header><h2>角色管理</h2><button className="iam-icon" aria-label="新建角色" title="新建角色" disabled={busy} onClick={create}>＋</button></header><Search label="搜索角色" placeholder="搜索角色名称或说明" value={search} onChange={(value) => { setSearch(value); setPage(1); }} /><div className="iam-role-list"><RemoteState remote={remote} empty="没有匹配角色，可调整搜索或新建角色。">{remote.data?.items.map((role) => <button className="iam-role-row" key={role.id} aria-pressed={selectedId === role.id} disabled={busy} onClick={() => select(role.id)}><strong>{role.name}{!!role.is_system && <span className="iam-badge">系统</span>}</strong><span title={role.description}>{role.description || "未填写说明"}</span><small>{role.user_count} 位关联用户</small></button>)}</RemoteState></div><Pagination data={remote.data} change={setPage} disabled={busy} /></aside>;
}

export function RoleBasicInfo({ role, edit }) {
  return <section className="iam-basic"><div className="iam-section-heading"><h3>角色资料</h3>{!role.is_system && <button onClick={edit}>编辑基本信息</button>}</div><dl><dt>角色名称</dt><dd>{role.name}</dd><dt>唯一标识</dt><dd className="iam-mono">{role.id}</dd><dt>角色说明</dt><dd>{role.description || "未填写说明"}</dd><dt>创建时间</dt><dd>{date(role.created_at)}</dd><dt>最近修改资料</dt><dd>{date(role.updated_at)}</dd><dt>关联情况</dt><dd>{role.user_count} 位用户 · {role.knowledge_folder_ids.length} 个知识库目录 · {role.http_tool_ids.length} 个工具</dd></dl>{!!role.is_system && <p className="iam-info">新注册的普通用户自动关联此默认角色。名称和说明不可修改、角色不可删除；资源授权仍可维护。</p>}</section>;
}

export function RoleEditDrawer({ api, role, close, saved, reloaded, setDirty, setParentBusy }) {
  const [name, setName] = useState(role?.name || ""), [description, setDescription] = useState(role?.description || ""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [baseline, setBaseline] = useState(role), [conflict, setConflict] = useState(false);
  const dirty = name !== (baseline?.name || "") || description !== (baseline?.description || "");
  useEffect(() => { setDirty(dirty); return () => setDirty(false); }, [dirty, setDirty]);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setParentBusy(true); setError("");
    try { const result = await api(role ? `/roles/${role.id}` : "/roles", { method: role ? "PUT" : "POST", body: JSON.stringify({ name, description, revision: baseline?.basic_revision }) }); setDirty(false); saved(result); }
    catch (error) { setError(error.message); setConflict(error.status === 409); }
    finally { setBusy(false); setParentBusy(false); }
  }
  async function reload() {
    setBusy(true); setParentBusy(true);
    try {
      const latest = await api(`/roles/${role.id}`);
      setBaseline(latest); setName(latest.name); setDescription(latest.description); setError(""); setConflict(false);
      reloaded?.(latest);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); setParentBusy(false); }
  }
  return <Modal drawer title={role ? "编辑角色基本信息" : "新建角色"} close={close} busy={busy} footer={<><button disabled={busy} onClick={close}>取消</button><button className="iam-primary" form="iam-role-form" type="submit" disabled={busy || !name.trim() || !dirty}>{busy ? "正在保存…" : role ? "保存资料" : "创建角色"}</button></>}><form id="iam-role-form" onSubmit={submit}><label className="iam-field">角色名称<input autoFocus maxLength={80} required value={name} disabled={busy} onChange={(event) => setName(event.target.value)} /></label><label className="iam-field">角色描述<textarea rows={5} maxLength={500} value={description} disabled={busy} onChange={(event) => setDescription(event.target.value)} /></label><InlineError error={error} />{role && conflict && <button type="button" disabled={busy} onClick={reload}>放弃编辑并加载最新资料</button>}</form></Modal>;
}

export function UserManagement({ api, refresh, assign, preview, registrationUrl }) {
  const [search, setSearch] = useState(""), [page, setPage] = useState(1), q = useDebounce(search);
  const remote = useRemote(api, `/users?${query({ q, page })}`, refresh);
  return <section className="iam-standalone"><div className="iam-section-heading"><div><h2>用户管理</h2><p>分配业务角色，查看用户实际可访问的资源。</p></div>{registrationUrl && <a className="iam-button" href={registrationUrl} target="_blank" rel="noopener">业务注册链接 ↗</a>}</div><div className="iam-filters"><Search label="搜索用户" placeholder="搜索账号、用户 ID 或角色" value={search} onChange={(value) => { setSearch(value); setPage(1); }} /><button onClick={remote.reload}>刷新</button></div><RemoteState remote={remote} empty="没有匹配用户，可调整搜索条件或通过业务注册链接注册。"><div className="iam-table-scroll"><table><thead><tr><th>用户账号 / 标识</th><th>已分配角色</th><th>注册时间</th><th>操作</th></tr></thead><tbody>{remote.data?.items.map((user) => <tr key={user.id}><td><strong>{user.username}</strong><small className="iam-mono">{user.id}</small></td><td>{user.is_super_admin ? <span className="iam-badge">超级管理员</span> : <><span>{user.roles.map((role) => role.name).join("、") || "未分配角色"}</span>{user.role_count > 3 && <small>共 {user.role_count} 个角色</small>}</>}</td><td>{date(user.created_at)}</td><td><div className="iam-row-actions">{!user.is_super_admin && <button onClick={() => assign(user)}>分配角色</button>}<button onClick={() => preview(user)}>最终权限</button></div></td></tr>)}</tbody></table></div></RemoteState><Pagination data={remote.data} change={setPage} /></section>;
}

export function PermissionMatrix({ api, refresh, open, preview }) {
  const [search, setSearch] = useState(""), [page, setPage] = useState(1), q = useDebounce(search);
  const remote = useRemote(api, `/roles?${query({ q, page })}`, refresh);
  return <section className="iam-standalone"><div className="iam-section-heading"><div><h2>权限矩阵</h2><p>按角色查看授权汇总，展开预览查看具体资源。</p></div></div><Search label="搜索矩阵角色" value={search} onChange={(value) => { setSearch(value); setPage(1); }} /><RemoteState remote={remote} empty="没有匹配角色"><table><thead><tr><th>角色</th><th>知识库目录</th><th>HTTP 工具</th><th>关联用户</th><th>操作</th></tr></thead><tbody>{remote.data?.items.map((role) => <tr key={role.id}><td><strong>{role.name}</strong><small>{role.description}</small></td><td>{role.folder_count}</td><td>{role.tool_count}</td><td>{role.user_count}</td><td><div className="iam-row-actions"><button onClick={() => preview(role)}>查看授权</button><button onClick={() => open(role.id)}>管理角色</button></div></td></tr>)}</tbody></table></RemoteState><Pagination data={remote.data} change={setPage} /></section>;
}
