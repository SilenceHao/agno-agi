import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useStore } from "zustand";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./editor.css";
import { WorkflowCanvas, arrangeDocument } from "./canvas.jsx";
import { createWorkflowStore } from "./store.js";
import { fingerprint, serializeDocument, validateDocument } from "./model.js";
import { NodeLibrary, Inspector, DebugPanel } from "./panels.jsx";
import { ConfirmDialog, FullscreenButton, Icon, IconButton } from "./ui.jsx";

function Editor({ store, options, controller }) {
  const state = useStore(store), flow = useReactFlow();
  const [libraryOpen, setLibraryOpen] = useState(() => window.innerWidth > 800), [inspectorOpen, setInspectorOpen] = useState(() => window.innerWidth > 800);
  const [input, setInput] = useState(""), [confirmation, setConfirmation] = useState(null);
  const alive = useRef(true);
  const editorRef = useRef(null);
  const dirty = fingerprint(state.document) !== state.baseline;
  const query = `agent_id=${encodeURIComponent(options.agentId)}`;
  const resourceUrl = (id) => `/api/admin/workflows/${encodeURIComponent(id)}`;
  const dirtyNow = () => fingerprint(store.getState().document) !== store.getState().baseline;

  function requestClose(callback) {
    if (store.getState().busy) { store.setState({ message: "请求正在处理，请完成后再离开" }); return; }
    if (dirtyNow()) setConfirmation({ title: "离开编辑器？", message: "尚有未保存的更改。离开后这些更改会丢失。", confirmLabel: "放弃更改并离开", action: callback });
    else callback();
  }
  controller.requestClose = requestClose;

  async function saveCurrent() {
    const document = store.getState().document;
    if (!dirtyNow()) return document;
    const isNew = document.id.startsWith("new-");
    const saved = await options.request(isNew ? "/api/admin/workflows" : resourceUrl(document.id), { method: isNew ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(serializeDocument(document, options.agentId)) });
    if (!alive.current) return saved;
    store.getState().acceptSaved(saved);
    options.onSaved(saved, document.id);
    return saved;
  }
  async function executeAction(action) {
    if (store.getState().busy) return;
    store.getState().end();
    if (["save", "publish", "run"].includes(action)) {
      const issues = validateDocument(store.getState().document, store.getState().resources);
      if (issues.length) { store.setState({ issues, message: "请完善配置后继续" }); if (issues[0].nodeId) store.setState({ selection: [issues[0].nodeId] }); setInspectorOpen(true); return; }
    }
    if (action === "run" && !input.trim()) { store.setState({ debugOpen: true, message: "请在调试面板填写测试输入" }); return; }
    store.setState({ busy: true, message: "", issues: [], ...(action === "run" ? { result: null, debugOpen: true } : {}) });
    const started = performance.now();
    try {
      let document = store.getState().document;
      if (["save", "publish", "run"].includes(action)) document = await saveCurrent();
      if (action === "publish" || action === "disable") {
        const saved = await options.request(`${resourceUrl(document.id)}/${action}?${query}`, { method: "POST" });
        if (alive.current) {
          // Disabling changes server status only; retain any unsaved local edits.
          if (action === "disable") store.setState({ document: { ...store.getState().document, status: saved.status } });
          else store.getState().acceptSaved(saved);
          options.onSaved(saved, document.id);
          store.setState({ message: action === "publish" ? "已发布" : "已停用" });
        }
      } else if (action === "run") {
        const result = await options.request(`${resourceUrl(document.id)}/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: input.trim() }) });
        if (alive.current) store.setState({ result: { ...result, elapsed: ((performance.now() - started) / 1000).toFixed(2) }, message: "调试运行完成" });
      } else if (action === "delete") {
        if (!document.id.startsWith("new-")) await options.request(`${resourceUrl(document.id)}?${query}`, { method: "DELETE" });
        if (alive.current) { options.onDeleted(document.id); options.onBack(); }
      } else if (alive.current) store.setState({ message: "已保存" });
    } catch (error) {
      if (alive.current) store.setState({ message: error.message, ...(action === "run" ? { result: { error: error.message, elapsed: ((performance.now() - started) / 1000).toFixed(2) } } : {}) });
    } finally { if (alive.current) store.setState({ busy: false }); }
  }
  function act(action) {
    const current = store.getState();
    if (current.busy) return;
    if (action === "delete") { setConfirmation({ title: "删除工作流？", message: `“${current.document.name}”将被删除，无法恢复。`, confirmLabel: "删除", action: () => executeAction(action) }); return; }
    if (["save", "run"].includes(action) && current.document.status === "published" && dirtyNow()) {
      setConfirmation({ title: "保存将转为草稿", message: "当前工作流已发布。保存修改会取消当前发布状态，需要重新发布后用户才能使用。", confirmLabel: "保存并继续", action: () => executeAction(action) }); return;
    }
    executeAction(action);
  }
  const handlers = useRef({});
  handlers.current = { act };
  useEffect(() => {
    alive.current = true;
    const unload = (event) => { if (dirtyNow() || store.getState().busy) { event.preventDefault(); event.returnValue = ""; } };
    const keydown = (event) => {
      if (window.document.querySelector(".ide-dialog[open]")) return;
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === "s") { event.preventDefault(); handlers.current.act("save"); return; }
      if (event.target.closest("input,textarea,select,[contenteditable=true]")) return;
      if (modifier && event.key.toLowerCase() === "z") { event.preventDefault(); store.getState()[event.shiftKey ? "redo" : "undo"](); }
      else if (modifier && event.key.toLowerCase() === "y") { event.preventDefault(); store.getState().redo(); }
      else if (modifier && event.key.toLowerCase() === "c" && !window.getSelection()?.toString()) { event.preventDefault(); store.getState().copy(); }
      else if (modifier && event.key.toLowerCase() === "v") { event.preventDefault(); store.getState().paste(); }
      else if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); store.getState().remove(); }
    };
    window.addEventListener("beforeunload", unload); window.addEventListener("keydown", keydown);
    return () => { alive.current = false; window.removeEventListener("beforeunload", unload); window.removeEventListener("keydown", keydown); };
  }, [store]);
  useEffect(() => { if (state.selection.length) setInspectorOpen(true); }, [state.selection.join(",")]);
  return <div ref={editorRef} className="workflow-ide" aria-label="工作流编辑器">
    <header className="ide-toolbar"><IconButton icon="back" label="返回工作流列表" disabled={state.busy} onClick={() => requestClose(options.onBack)} /><span className="ide-toolbar-divider" /><div className="ide-workflow-title"><strong title={state.document.name}>{state.document.name || "未命名工作流"}</strong><span><i className={dirty ? "dirty" : ""} />{state.busy ? "处理中…" : dirty ? "有未保存的更改" : "已保存"}<b>{state.document.status === "published" ? "已发布" : state.document.status === "disabled" ? "已停用" : "草稿"}</b></span></div><div className="ide-toolbar-tools"><IconButton icon="undo" label="撤销 (Ctrl Z)" disabled={state.busy || !state.past.length} onClick={() => store.getState().undo()} /><IconButton icon="redo" label="重做 (Ctrl Shift Z)" disabled={state.busy || !state.future.length} onClick={() => store.getState().redo()} /><span className="ide-toolbar-divider" /><IconButton icon="layout" label="自动布局" disabled={state.busy || !state.document.nodes.length} onClick={() => { store.getState().edit(arrangeDocument); requestAnimationFrame(() => flow.fitView({ padding: 0.22, maxZoom: 1, duration: 0 })); }} /><span className="ide-fullscreen-control"><FullscreenButton targetRef={editorRef} onError={(message) => store.setState({ message })} /></span></div><div className="ide-toolbar-actions"><button disabled={state.busy} onClick={() => store.setState({ debugOpen: !state.debugOpen })}><Icon name="play" size={15} />调试</button><button disabled={state.busy || !dirty} onClick={() => act("save")}>保存</button><button className="ide-primary" disabled={state.busy || (!dirty && state.document.status === "published")} onClick={() => act("publish")}>发布</button><details className="ide-workflow-menu"><summary aria-label="工作流更多操作"><Icon name="more" /></summary><div>{state.document.status === "published" && <button disabled={state.busy} onClick={() => act("disable")}>停用工作流</button>}<button className="ide-danger" disabled={state.busy} onClick={() => act("delete")}>删除工作流</button></div></details></div></header>
    {state.message && <div className="ide-notice" role="status"><span>{state.message}</span><IconButton icon="close" label="关闭提示" onClick={() => store.setState({ message: "", issues: [] })} /></div>}
    {state.issues.length > 0 && <div className="ide-issues">{state.issues.map((issue, index) => <button key={index} onClick={() => { store.setState({ selection: issue.nodeId ? [issue.nodeId] : [] }); setInspectorOpen(true); }}>{issue.message}</button>)}</div>}
    <div className="ide-workspace">{libraryOpen ? <NodeLibrary store={store} close={() => setLibraryOpen(false)} /> : <div className="ide-collapsed-panel"><IconButton icon="plus" label="展开节点库" onClick={() => setLibraryOpen(true)} /></div>}<div className="ide-center"><WorkflowCanvas store={store} />{state.debugOpen && <DebugPanel store={store} input={input} setInput={setInput} run={() => act("run")} />}</div>{inspectorOpen ? <Inspector store={store} close={() => setInspectorOpen(false)} /> : <div className="ide-collapsed-panel"><IconButton icon="settings" label="展开配置面板" onClick={() => setInspectorOpen(true)} /></div>}</div>
    {confirmation && <ConfirmDialog {...confirmation} onCancel={() => setConfirmation(null)} onConfirm={() => { const action = confirmation.action; setConfirmation(null); action(); }} />}
  </div>;
}

export function mountWorkflowEditor(container, options) {
  const store = createWorkflowStore(options.workflow, options.resources), root = createRoot(container), controller = {};
  root.render(<ReactFlowProvider><Editor store={store} options={options} controller={controller} /></ReactFlowProvider>);
  return { requestClose: (callback) => controller.requestClose?.(callback), dispose: () => root.unmount() };
}
