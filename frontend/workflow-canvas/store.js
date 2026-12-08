import { createStore } from "zustand/vanilla";
import { definitions } from "./nodes/definitions.js";
import { remapReferences } from "./variables.js";
import { clampPosition, connectionError, ENTRY_NODE_ID, fingerprint, loadDocument, MAX_EDGES, MAX_NODES, uniqueName } from "./model.js";

const HISTORY_LIMIT = 80;
export function createWorkflowStore(workflow, resources) {
  const document = loadDocument(workflow);
  let transaction = null;
  return createStore((set, get) => ({
    document, resources, baseline: workflow.id.startsWith("new-") ? "" : fingerprint(document),
    past: [], future: [], selection: [], edgeSelection: [], clipboard: null,
    busy: false, message: "", result: null, debugOpen: false, issues: [],
    begin() { transaction ??= structuredClone(get().document); },
    end() {
      if (!transaction) return;
      const before = transaction; transaction = null;
      if (fingerprint(before) !== fingerprint(get().document)) set({ past: [...get().past, before].slice(-HISTORY_LIMIT), future: [] });
    },
    edit(update) {
      if (get().busy) return;
      const before = get().document;
      const next = structuredClone(before);
      update(next);
      if (fingerprint(next) === fingerprint(before)) return;
      set({ document: next, issues: [], message: "", result: null,
        ...(transaction ? {} : { past: [...get().past, before].slice(-HISTORY_LIMIT), future: [] }),
      });
    },
    moveNodes(changes) {
      get().edit((draft) => {
        changes.forEach(({ id, position }) => {
          if (id === ENTRY_NODE_ID) draft.entry_position = clampPosition(position);
          else {
            const node = draft.nodes.find((item) => item.id === id);
            if (node) node.position = clampPosition(position);
          }
        });
      });
    },
    undo() {
      get().end();
      const { past, document, future, busy } = get();
      if (busy || !past.length) return;
      set({ document: { ...past.at(-1), id: document.id, status: document.status }, past: past.slice(0, -1), future: [document, ...future], selection: [], edgeSelection: [], result: null, issues: [] });
    },
    redo() {
      get().end();
      const { past, document, future, busy } = get();
      if (busy || !future.length) return;
      set({ document: { ...future[0], id: document.id, status: document.status }, past: [...past, document], future: future.slice(1), selection: [], edgeSelection: [], result: null, issues: [] });
    },
    add(type, position) {
      const state = get(), definition = definitions[type];
      if (!definition || state.busy) return;
      if (state.document.nodes.length >= MAX_NODES) { set({ message: `当前后端最多支持 ${MAX_NODES} 个节点` }); return; }
      const upstream = !position && state.selection.length === 1 ? state.document.nodes.find(({ id }) => id === state.selection[0]) : null;
      if (upstream && definitions[upstream.type]?.outputs.length === 1 && state.document.edges.length >= MAX_EDGES) { set({ message: `最多支持 ${MAX_EDGES} 条连线，请取消选择后添加独立节点` }); return; }
      let proposed = position || (upstream ? { x: upstream.position.x + 350, y: upstream.position.y } : { x: 280, y: 100 });
      proposed = clampPosition(proposed);
      for (let attempt = 0; attempt <= MAX_NODES && state.document.nodes.some(({ position: existing }) => Math.abs(existing.x - proposed.x) < 280 && Math.abs(existing.y - proposed.y) < 186); attempt++) {
        proposed = { x: proposed.x, y: (proposed.y + 206) % 10000 };
      }
      const id = crypto.randomUUID();
      get().edit((draft) => {
        const config = definition.defaults(state.resources);
        draft.nodes.push({ id, type, name: uniqueName(draft, definition.title), position: proposed, config, ...(type === "http" ? { parametersText: "{}" } : {}) });
        if (upstream && definitions[upstream.type]?.outputs.length === 1) draft.edges.push({ id: crypto.randomUUID(), source: upstream.id, target: id, source_handle: "output", target_handle: "input" });
      });
      set({ selection: [id], edgeSelection: [] });
      return id;
    },
    connect(connection, replacingId) {
      const error = connectionError(get().document, connection, replacingId);
      if (error) { set({ message: error }); return; }
      get().edit((draft) => {
        const edge = { id: replacingId || crypto.randomUUID(), source: connection.source, target: connection.target, source_handle: connection.sourceHandle, target_handle: "input" };
        draft.edges = replacingId ? draft.edges.map((old) => old.id === replacingId ? edge : old) : [...draft.edges, edge];
      });
    },
    remove(nodeIds = get().selection, edgeIds = get().edgeSelection) {
      get().edit((draft) => {
        draft.nodes = draft.nodes.filter(({ id }) => !nodeIds.includes(id));
        draft.edges = draft.edges.filter(({ id, source, target }) => !edgeIds.includes(id) && !nodeIds.includes(source) && !nodeIds.includes(target));
      });
      set({ selection: [], edgeSelection: [] });
    },
    copy() {
      const { document, selection } = get();
      if (!selection.length) return;
      set({ clipboard: structuredClone({ nodes: document.nodes.filter(({ id }) => selection.includes(id)), edges: document.edges.filter(({ source, target }) => selection.includes(source) && selection.includes(target)) }) });
    },
    paste() {
      const { clipboard, document, busy } = get();
      if (!clipboard || busy) return;
      if (clipboard.nodes.length + document.nodes.length > MAX_NODES) { set({ message: `复制后不能超过 ${MAX_NODES} 个节点` }); return; }
      if (clipboard.edges.length + document.edges.length > MAX_EDGES) { set({ message: `复制后不能超过 ${MAX_EDGES} 条连线` }); return; }
      const ids = new Map(clipboard.nodes.map(({ id }) => [id, crypto.randomUUID()]));
      get().edit((draft) => {
        clipboard.nodes.forEach((node) => {
          const config = remapReferences(node.config, ids);
          let parametersText = node.parametersText;
          if (node.type === "http") {
            try { parametersText = JSON.stringify(remapReferences({ parameters: JSON.parse(parametersText) }, ids).parameters, null, 2); }
            catch { /* Preserve invalid JSON verbatim so the user can repair it. */ }
          }
          draft.nodes.push({ ...structuredClone(node), config, ...(node.type === "http" ? { parametersText } : {}), id: ids.get(node.id), name: uniqueName(draft, node.name), position: clampPosition({ x: node.position.x + 48, y: node.position.y + 48 }) });
        });
        clipboard.edges.forEach((edge) => draft.edges.push({ ...edge, id: crypto.randomUUID(), source: ids.get(edge.source), target: ids.get(edge.target) }));
      });
      set({ selection: [...ids.values()], edgeSelection: [] });
    },
    acceptSaved(saved) {
      const next = loadDocument(saved);
      // The current backend regenerates edge IDs; preserve local identity by endpoints.
      next.edges = next.edges.map((edge) => ({ ...edge, id: get().document.edges.find((old) => old.source === edge.source && old.target === edge.target && old.source_handle === edge.source_handle)?.id || edge.id }));
      set({ document: next, baseline: fingerprint(next), message: "已保存" });
    },
  }));
}
