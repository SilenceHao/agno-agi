import React from "react";
import { sameIds } from "./common.jsx";

const tabs = [
  { id: "basic", label: "基本信息" },
  { id: "knowledge", label: "知识库权限", grantKey: "knowledge_folder_ids" },
  { id: "tools", label: "工具权限", grantKey: "http_tool_ids" },
  { id: "members", label: "关联用户" },
];

export function RoleDetailHeader({ role, busy, edit, remove, preview }) {
  return (
    <header className="iam-detail-header">
      <div className="iam-role-heading">
        <div><h1>{role.name}</h1><span className="iam-badge">{role.is_system ? "系统角色" : "业务角色"}</span></div>
        <p>{role.description || "未填写角色说明"}</p>
        <div className="iam-summary">
          <span>{role.knowledge_folder_ids.length} 个目录</span>
          <span>{role.http_tool_ids.length} 个工具</span>
          <span>{role.user_count} 位用户</span>
          <button onClick={preview}>查看已生效授权 ↗</button>
        </div>
      </div>
      {!role.is_system && (
        <div className="iam-row-actions">
          <button disabled={busy} onClick={edit}>编辑</button>
          <button className="iam-danger" disabled={busy} onClick={remove}>删除</button>
        </div>
      )}
    </header>
  );
}

export function RoleTabs({ tab, change, role, draft }) {
  function navigate(event) {
    const index = tabs.findIndex((item) => item.id === tab);
    const offset = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!offset) return;
    event.preventDefault();
    const next = tabs[(index + offset + tabs.length) % tabs.length].id;
    change(next);
    document.getElementById(`iam-tab-${next}`)?.focus();
  }
  return (
    <div className="iam-tabs" role="tablist" aria-label="角色详情">
      {tabs.map(({ id, label, grantKey }) => (
        <button
          key={id} id={`iam-tab-${id}`} role="tab" aria-controls="iam-role-panel"
          aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
          onKeyDown={navigate} onClick={() => change(id)}
        >
          {label}
          {grantKey && !sameIds(draft[grantKey], role[grantKey]) && <i aria-label="有未保存修改" />}
        </button>
      ))}
    </div>
  );
}
