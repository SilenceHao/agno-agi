import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createApi, InlineError, Modal, sameIds } from "./common.jsx";
import { PermissionMatrix, RoleBasicInfo, RoleEditDrawer, RoleSidebar, UserManagement } from "./roles.jsx";
import { ResourcePermissionPanel } from "./resources.jsx";
import { AddMembersDrawer, MemberPanel, UserRolesDrawer } from "./members.jsx";
import { EffectivePermissionPreview } from "./preview.jsx";
import { RoleDetailHeader, RoleTabs } from "./role-detail.jsx";
import "./permissions.css";

const grantsOf = (role) => ({ knowledge_folder_ids: role.knowledge_folder_ids, http_tool_ids: role.http_tool_ids });

function PermissionApp({ agentId, initialView, registrationUrl, controller, onView }) {
  const api = useMemo(() => createApi(agentId), [agentId]);
  const [view, setView] = useState(initialView), [selectedId, setSelectedId] = useState(null);
  const [role, setRole] = useState(null), [draft, setDraft] = useState(null), [tab, setTab] = useState(initialView === "grants" ? "knowledge" : "basic");
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [refresh, setRefresh] = useState(0);
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [conflict, setConflict] = useState(false);
  const [drawer, setDrawer] = useState(null), [drawerDirty, setDrawerDirty] = useState(false), [confirmation, setConfirmation] = useState(null);
  const request = useRef(null);
  const dirty = !!role && !!draft && (!sameIds(role.knowledge_folder_ids, draft.knowledge_folder_ids) || !sameIds(role.http_tool_ids, draft.http_tool_ids));
  const needsProtection = dirty || drawerDirty;

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const protect = (event) => { if (needsProtection || busy) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [needsProtection, busy]);

  async function loadRole(id) {
    request.current?.abort();
    const abort = new AbortController(); request.current = abort;
    setSelectedId(id); setRole(null); setDraft(null); setLoading(true); setError(""); setNotice(""); setConflict(false);
    try {
      const next = await api(`/roles/${id}`, { signal: abort.signal });
      if (!abort.signal.aborted) { setRole(next); setDraft(grantsOf(next)); }
    } catch (error) { if (!abort.signal.aborted) setError(error.message); }
    finally { if (!abort.signal.aborted) setLoading(false); }
  }

  function guard(action, onlyDrawer = false) {
    if (busy) { setNotice("正在提交，请稍候再切换。"); return false; }
    if (drawerDirty || (!onlyDrawer && dirty)) {
      setConfirmation({ kind: "leave", title: "有尚未保存的修改", message: onlyDrawer ? "关闭后将丢弃此窗口中的修改。" : "离开前可保存资源授权，或放弃本次修改。", action, onlyDrawer });
      return false;
    }
    action(); return true;
  }
  function closeDrawer() { guard(() => { setDrawer(null); setDrawerDirty(false); }, true); }
  function changeRole(id) { if (id !== selectedId) guard(() => loadRole(id)); }
  function openDrawer(next) { if (!busy) { setDrawerDirty(false); setDrawer(next); } }
  function preview(subject, type) { openDrawer({ kind: "preview", subject: { type, id: subject.id, name: subject.name || subject.username } }); }
  function mergeRole(next, area) {
    // A member or basic-info save must not reset another tab's pending grant draft or its revision.
    setRole((previous) => {
      if (!previous || previous.id !== next.id) return previous;
      const keys = area === "members" ? ["members_revision", "user_count"] : ["name", "description", "updated_at", "basic_revision"];
      return { ...previous, ...Object.fromEntries(keys.map((key) => [key, next[key]])) };
    });
    setRefresh((value) => value + 1);
  }
  async function saveGrants() {
    setBusy(true); setError("");
    try {
      const next = await api(`/roles/${role.id}/grants`, { method: "PUT", body: JSON.stringify({ ...draft, revision: role.grants_revision }) });
      setRole(next); setDraft(grantsOf(next)); setConflict(false); setRefresh((value) => value + 1); setNotice("资源授权已保存并生效。");
      return true;
    } catch (error) { setError(error.message); setConflict(error.status === 409); return false; }
    finally { setBusy(false); }
  }
  function resetDraft() {
    setConfirmation({ kind: "discard", title: "放弃授权修改？", message: "将重新加载服务端最新授权，当前尚未保存的选择会被丢弃。", action: () => loadRole(role.id) });
  }
  async function prepareDelete() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const snapshot = await api(`/roles/${role.id}/deletion`);
      setConfirmation({ kind: "delete", title: `删除角色“${snapshot.name}”？`, message: `删除后会取消 ${snapshot.user_count} 位用户与此角色的关联及其资源授权，不会删除用户或资源。`, snapshot });
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  async function executeConfirmation() {
    const pending = confirmation;
    if (["leave", "discard"].includes(pending.kind)) {
      setConfirmation(null); setDrawerDirty(false);
      if (!pending.onlyDrawer) { setDraft(role ? grantsOf(role) : null); setDrawer(null); }
      pending.action(); return;
    }
    setBusy(true); setError("");
    try {
      if (pending.kind === "delete") {
        await api(`/roles/${role.id}?expected=${pending.snapshot.revision}`, { method: "DELETE" });
        setRole(null); setDraft(null); setSelectedId(null); setRefresh((value) => value + 1); setNotice("角色已删除。");
      } else {
        const response = await api(`/roles/${role.id}/members`, { method: "POST", body: JSON.stringify({ action: "remove", user_ids: pending.ids, revision: role.members_revision }) });
        mergeRole(response.role, "members"); setNotice(`已移除 ${response.affected} 位用户的角色关联。`);
      }
      setConfirmation(null);
    } catch (error) { setConfirmation({ ...pending, error: error.message }); }
    finally { setBusy(false); }
  }
  async function reloadConfirmation() {
    if (confirmation.kind === "delete") { await prepareDelete(); return; }
    setBusy(true);
    try {
      const latest = await api(`/roles/${role.id}`);
      mergeRole(latest, "members"); setConfirmation(null); setNotice("成员列表已更新，请重新选择要移除的用户。");
    } catch (error) { setConfirmation((current) => ({ ...current, error: error.message })); }
    finally { setBusy(false); }
  }
  controller.current = {
    requestClose: (resume) => guard(resume),
    refresh: () => guard(() => { if (selectedId) loadRole(selectedId); setRefresh((value) => value + 1); }),
    setRoleView: (next) => { setView(next); if (next === "grants") setTab("knowledge"); },
  };

  const roleView = view === "roles" || view === "grants";
  const drawerProps = { api, close: closeDrawer, setDirty: setDrawerDirty, setParentBusy: setBusy };
  return <div className="iam-page">
    {roleView ? <div className="iam-workspace">
      <RoleSidebar api={api} selectedId={selectedId} select={changeRole} create={() => guard(() => openDrawer({ kind: "create" }))} refresh={refresh} busy={busy} />
      <main className="iam-detail" aria-busy={loading || busy}>
        {loading ? <div className="iam-empty" role="status">正在加载角色…</div> : role ? <>
          <RoleDetailHeader role={role} busy={busy} edit={() => openDrawer({ kind: "edit", role })}
            remove={prepareDelete} preview={() => preview(role, "role")} />
          <RoleTabs tab={tab} change={setTab} role={role} draft={draft} />
          <div className="iam-feedback"><InlineError error={error} />{notice && <p role="status">{notice}</p>}</div>
          <div className="iam-detail-body" id="iam-role-panel" role="tabpanel" aria-labelledby={`iam-tab-${tab}`} key={role.id}>
            {tab === "basic" && <RoleBasicInfo role={role} edit={() => openDrawer({ kind: "edit", role })} />}
            {["knowledge", "tools"].includes(tab) && <ResourcePermissionPanel key={tab} api={api} kind={tab === "knowledge" ? "knowledge_folder" : "http_tool"} ids={draft[tab === "knowledge" ? "knowledge_folder_ids" : "http_tool_ids"]} update={(ids) => setDraft((current) => ({ ...current, [tab === "knowledge" ? "knowledge_folder_ids" : "http_tool_ids"]: ids }))} busy={busy} refresh={refresh} setBusy={setBusy} report={setNotice} />}
            {tab === "members" && <MemberPanel api={api} role={role} refresh={refresh} busy={busy} add={() => openDrawer({ kind: "members" })} preview={(user) => preview(user, "user")} remove={(ids) => setConfirmation({ kind: "remove", title: "移除用户的角色关联？", message: `将取消 ${ids.length} 位用户的此角色，其他角色保持不变。`, ids })} />}
          </div>
          {(dirty || conflict) && <footer className="iam-save-bar"><span>{conflict ? "存在配置冲突，请重新加载后核对" : "有未保存的资源授权修改"}</span><button disabled={busy} onClick={resetDraft}>放弃修改并重新加载</button><button className="iam-primary" disabled={busy || conflict} onClick={saveGrants}>{busy ? "正在保存…" : "保存授权"}</button></footer>}
        </> : <div className="iam-empty"><InlineError error={error} />{selectedId ? <button onClick={() => loadRole(selectedId)}>重新加载角色</button> : "从左侧选择角色，或新建一个角色。"}</div>}
      </main>
    </div> : <><div className="iam-feedback"><InlineError error={error} />{notice && <p role="status">{notice}</p>}</div>{view === "users" ? <UserManagement api={api} refresh={refresh} registrationUrl={registrationUrl} assign={(user) => openDrawer({ kind: "userRoles", user })} preview={(user) => preview(user, "user")} /> : <PermissionMatrix api={api} refresh={refresh} preview={(item) => preview(item, "role")} open={(id) => { setView("roles"); setTab("basic"); onView?.("roles"); loadRole(id); }} />}</>}
    {["create", "edit"].includes(drawer?.kind) && <RoleEditDrawer {...drawerProps} role={drawer.role} reloaded={(latest) => mergeRole(latest, "basic")} saved={(next) => { setDrawer(null); setDrawerDirty(false); if (drawer.kind === "create") { loadRole(next.id); setRefresh((value) => value + 1); } else mergeRole(next, "basic"); setNotice("角色资料已保存。"); }} />}
    {drawer?.kind === "members" && <AddMembersDrawer {...drawerProps} role={role} changed={(response) => { setDrawer(null); setDrawerDirty(false); mergeRole(response.role, "members"); setNotice(`已分配 ${response.affected} 位用户。`); }} />}
    {drawer?.kind === "userRoles" && <UserRolesDrawer {...drawerProps} user={drawer.user} changed={() => { setDrawer(null); setDrawerDirty(false); setRefresh((value) => value + 1); setNotice("用户角色已保存并生效。"); }} />}
    {drawer?.kind === "preview" && <EffectivePermissionPreview api={api} subject={drawer.subject} close={closeDrawer} />}
    {confirmation && <Modal title={confirmation.title} busy={busy} close={() => setConfirmation(null)} footer={<><button disabled={busy} onClick={() => setConfirmation(null)}>继续编辑</button><button className={confirmation.kind === "delete" || confirmation.kind === "remove" ? "iam-danger" : ""} disabled={busy} onClick={executeConfirmation}>{busy ? "正在处理…" : ["delete", "remove"].includes(confirmation.kind) ? "确认操作" : "放弃修改"}</button>{confirmation.kind === "leave" && !drawerDirty && !confirmation.onlyDrawer && !conflict && <button className="iam-primary" disabled={busy} onClick={async () => { const action = confirmation.action; if (await saveGrants()) { setConfirmation(null); action(); } else setConfirmation(null); }}>保存授权并离开</button>}</>}><p>{confirmation.message}</p><InlineError error={confirmation.error} />{confirmation.error && <button disabled={busy} onClick={reloadConfirmation}>重新检查最新状态</button>}</Modal>}
  </div>;
}

export function mountPermissions(element, options) {
  const root = createRoot(element), controller = { current: null };
  root.render(<PermissionApp {...options} controller={controller} />);
  return {
    requestClose(resume) { return controller.current ? controller.current.requestClose(resume) : (resume(), true); },
    refresh() { controller.current?.refresh(); },
    setRoleView(view) { controller.current?.setRoleView(view); },
    dispose() { root.unmount(); },
  };
}
