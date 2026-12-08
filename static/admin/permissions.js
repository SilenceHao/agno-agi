(() => {
  const element = document.querySelector("#permission-root");
  let controller = null, version = 0, mountedAgent = "", mountedView = "";
  function dispose() {
    version++;
    controller?.dispose(); controller = null;
    mountedAgent = ""; mountedView = "";
  }
  window.hasPermissionEditor = () => !!controller;
  window.reusePermissionRoleView = (view) => {
    if (!controller || !["roles", "grants"].includes(view) || !["roles", "grants"].includes(mountedView)) return false;
    mountedView = view;
    controller.setRoleView(view);
    return true;
  };
  window.closePermissionEditor = (resume) => {
    if (!controller) { version++; return true; }
    controller.requestClose(() => { dispose(); resume?.(); });
    return false;
  };
  window.loadPermissionView = async (view) => {
    const agentId = window.getSelectedAgentId?.();
    if (!agentId) { element.textContent = "请先选择智能体。"; return; }
    if (controller && mountedAgent === agentId && mountedView === view) return;
    const token = ++version;
    element.textContent = "正在加载权限管理…";
    try {
      const { mountPermissions } = await import("/static/admin/permissions/app.js?v=iam-1");
      if (token !== version || agentId !== window.getSelectedAgentId?.() || view !== window.currentAdminRoute) return;
      element.textContent = "";
      mountedAgent = agentId; mountedView = view;
      controller = mountPermissions(element, {
        agentId, initialView: view,
        registrationUrl: window.getSelectedAgent()?.status === "published" ? `/agno/${encodeURIComponent(agentId)}/register` : null,
        onView(next) {
          mountedView = next; window.currentAdminRoute = next;
          document.querySelectorAll(".nav-item").forEach((item) => {
            if (item.dataset.view === next) item.setAttribute("aria-current", "page");
            else item.removeAttribute("aria-current");
          });
          document.querySelector("#breadcrumb-title").textContent = "角色管理";
        },
      });
    } catch (error) {
      if (token !== version) return;
      element.textContent = `权限管理加载失败：${error.message}`;
      const retry = document.createElement("button"); retry.textContent = "重新加载";
      retry.addEventListener("click", () => window.loadPermissionView(view)); element.append(retry);
    }
  };
  window.reloadPermissionData = () => controller?.refresh();
})();
