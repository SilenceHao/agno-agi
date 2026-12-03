import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import { ReactFlow, Background, BaseEdge, EdgeLabelRenderer, getBezierPath, Handle, MarkerType, MiniMap, Position, useReactFlow, useViewport } from "@xyflow/react";
import dagre from "@dagrejs/dagre";
import { definitions } from "./nodes/definitions.js";
import { clampPosition, connectionError, ENTRY_NODE_ID, initialEntryPosition, NODE_HEIGHT, NODE_WIDTH, nodeError } from "./model.js";
import { Icon, IconButton } from "./ui.jsx";

const CanvasContext = createContext(null);
export function arrangeDocument(document) {
  const graph = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  graph.setGraph({ rankdir: "LR", ranksep: 85, nodesep: 65, marginx: 260, marginy: 70 });
  document.nodes.forEach(({ id }) => graph.setNode(id, { width: NODE_WIDTH, height: NODE_HEIGHT }));
  document.edges.forEach(({ source, target }) => graph.setEdge(source, target));
  dagre.layout(graph);
  document.nodes.forEach((node) => { const point = graph.node(node.id); node.position = clampPosition({ x: point.x - NODE_WIDTH / 2, y: point.y - NODE_HEIGHT / 2 }); });
  document.entry_position = initialEntryPosition(document);
}

function StepNode({ id, data, selected, isConnectable }) {
  const store = useContext(CanvasContext), definition = definitions[data.kind];
  const outputs = definition?.outputs || [];
  return <article className={`ide-node ${selected ? "is-selected" : ""} ${data.error ? "has-error" : ""} ${data.status || ""}`} style={{ "--node-color": definition?.color || "#aaa" }}>
    <Handle type="target" position={Position.Left} id="input" isConnectable={isConnectable} aria-label={`${data.label} 输入`} />
    <header><span className="ide-node-icon"><Icon name={definition?.icon} /></span><div><strong title={data.label}>{data.label}</strong><small>{definition?.title || data.kind}</small></div><details className="ide-node-menu nodrag nopan"><summary aria-label={`${data.label} 更多操作`}><Icon name="more" /></summary><div><button onClick={() => { store.setState({ selection: [id] }); store.getState().copy(); store.getState().paste(); }}>复制节点</button><button onClick={() => store.getState().remove([id], [])}>删除节点</button></div></details></header>
    <p className="ide-node-description">{data.summary}</p>
    <div className="ide-node-io"><span>输入</span><b>{data.incoming ? `${data.incoming} 个上游结果` : "用户输入"}</b><span>输出</span><b>{outputs.map(({ label }) => label).join(" / ")}</b></div>
    <footer title={data.error || ""}><span className="ide-status-dot" />{data.error ? "配置待完善" : data.status === "completed" ? "执行完成" : data.status === "skipped" ? "分支已跳过" : "配置就绪"}</footer>
    {outputs.map((output, index) => <React.Fragment key={output.id}>{outputs.length > 1 && <span className="ide-port-label" style={{ top: index ? "74%" : "38%" }}>{output.label}</span>}<Handle type="source" position={Position.Right} id={output.id} isConnectable={isConnectable} style={{ top: outputs.length > 1 ? index ? "74%" : "38%" : "50%" }} aria-label={`${data.label} ${output.label}`} /></React.Fragment>)}
  </article>;
}
function EntryNode({ selected }) { return <div className={`ide-entry${selected ? " is-selected" : ""}`}><Icon name="play" size={15} />用户输入<Handle type="source" position={Position.Right} isConnectable={false} /></div>; }
function WorkflowEdge(props) {
  const store = useContext(CanvasContext);
  const busy = useStore(store, (state) => state.busy);
  const [path, x, y] = getBezierPath(props);
  return <><BaseEdge {...props} path={path} /><EdgeLabelRenderer><div className={`ide-edge-label nodrag nopan ${props.selected ? "selected" : ""}`} style={{ transform: `translate(-50%, -50%) translate(${x}px,${y}px)` }}>{props.data?.label && <span>{props.data.label}</span>}<button disabled={busy} aria-label="删除连线" title="删除连线" onClick={() => store.getState().remove([], [props.id])}><Icon name="close" size={12} /></button></div></EdgeLabelRenderer></>;
}
const nodeTypes = { step: StepNode, entry: EntryNode };
const edgeTypes = { workflow: WorkflowEdge };

export function WorkflowCanvas({ store }) {
  const { document, selection, edgeSelection, resources, result, busy } = useStore(store);
  const flow = useReactFlow(), { zoom } = useViewport(), reconnecting = useRef(null);
  const [menu, setMenu] = useState(null);
  const previousCount = useRef(document.nodes.length);
  useEffect(() => {
    if (document.nodes.length > previousCount.current) {
      const frame = requestAnimationFrame(() => flow.fitView({ padding: 0.22, maxZoom: 1, duration: 0 }));
      previousCount.current = document.nodes.length;
      return () => cancelAnimationFrame(frame);
    }
    previousCount.current = document.nodes.length;
  }, [document.nodes.length, flow]);
  const graph = useMemo(() => {
    const nodes = document.nodes.map((node) => ({ id: node.id, type: "step", position: node.position, width: NODE_WIDTH, height: NODE_HEIGHT, selected: selection.includes(node.id), extent: [[0, 0], [10260, 10166]], data: { label: node.name, kind: node.type, summary: definitions[node.type]?.summary(node.config, resources) || "未知类型", incoming: document.edges.filter((edge) => edge.target === node.id).length, error: nodeError(node, document, resources), status: result?.steps?.find((step) => step.node_id === node.id)?.status } }));
    const edges = document.edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target, sourceHandle: edge.source_handle, targetHandle: "input", type: "workflow", selected: edgeSelection.includes(edge.id), markerEnd: { type: MarkerType.ArrowClosed, color: "#7d899a", width: 16, height: 16 }, data: { label: edge.source_handle === "true" ? "成立" : edge.source_handle === "false" ? "不成立" : "" } }));
    const roots = nodes.filter((node) => !edges.some((edge) => edge.target === node.id));
    if (roots.length) {
      nodes.unshift({ id: ENTRY_NODE_ID, type: "entry", position: document.entry_position, width: 140, height: 44, selected: selection.includes(ENTRY_NODE_ID), extent: [[0, 0], [10140, 10044]], deletable: false, data: {} });
      roots.forEach((node) => edges.push({ id: `entry-${node.id}`, source: "workflow-entry", target: node.id, targetHandle: "input", type: "default", selectable: false, deletable: false, reconnectable: false, style: { strokeDasharray: "4 5", stroke: "#424b5a" } }));
    }
    return { nodes, edges };
  }, [document, selection, edgeSelection, resources, result]);
  function nodesChange(changes) {
    const positions = changes.filter((change) => change.type === "position" && change.position);
    if (positions.length) store.getState().moveNodes(positions);
    const selected = new Set(store.getState().selection);
    changes.filter((change) => change.type === "select").forEach((change) => change.selected ? selected.add(change.id) : selected.delete(change.id));
    if (changes.some((change) => change.type === "select")) store.setState({ selection: [...selected] });
  }
  function contextMenu(event, node) {
    event.preventDefault();
    if (node?.id === "workflow-entry") return;
    if (node && !selection.includes(node.id)) store.setState({ selection: [node.id], edgeSelection: [] });
    setMenu({ x: Math.min(event.clientX, window.innerWidth - 190), y: Math.min(event.clientY, window.innerHeight - 210), node: !!node });
  }
  return <CanvasContext.Provider value={store}><div className="ide-canvas" aria-label="工作流画布" onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }} onDrop={(event) => { event.preventDefault(); const type = event.dataTransfer.getData("application/agno-node"); if (definitions[type]) store.getState().add(type, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })); }}>
    <ReactFlow nodes={graph.nodes} edges={graph.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={nodesChange} onEdgesChange={(changes) => { const ids = new Set(store.getState().edgeSelection); changes.filter((change) => change.type === "select" && !change.id.startsWith("entry-")).forEach((change) => change.selected ? ids.add(change.id) : ids.delete(change.id)); store.setState({ edgeSelection: [...ids] }); }} onNodeDragStart={() => store.getState().begin()} onNodeDragStop={() => store.getState().end()} onSelectionDragStart={() => store.getState().begin()} onSelectionDragStop={() => store.getState().end()} onConnect={(connection) => store.getState().connect(connection)} isValidConnection={(connection) => !connectionError(store.getState().document, connection, reconnecting.current)} onReconnectStart={(_, edge) => { reconnecting.current = edge.id; }} onReconnect={(edge, connection) => store.getState().connect(connection, edge.id)} onReconnectEnd={() => { reconnecting.current = null; }} onPaneContextMenu={(event) => contextMenu(event)} onNodeContextMenu={contextMenu} onPaneClick={() => { setMenu(null); store.setState({ selection: [], edgeSelection: [] }); }} nodesDraggable={!busy} nodesConnectable={!busy} edgesReconnectable={!busy} deleteKeyCode={null} selectionOnDrag={false} selectionKeyCode="Shift" panOnDrag={[0, 1]} panActivationKeyCode="Space" multiSelectionKeyCode={["Control", "Meta", "Shift"]} fitView fitViewOptions={{ padding: 0.22, maxZoom: 1 }} minZoom={0.15} maxZoom={1.8} zoomOnDoubleClick={false} colorMode="dark">
      <Background color="#303540" gap={22} size={1} /><MiniMap pannable zoomable nodeColor={(node) => definitions[node.data.kind]?.color || "#8e98a8"} maskColor="rgba(12,15,20,.65)" />
    </ReactFlow>
    {!document.nodes.length && <div className="ide-empty-canvas"><Icon name="layout" size={32} /><h2>从一个节点开始</h2><p>点击或拖入左侧节点，构建工作流</p></div>}
    <div className="ide-canvas-controls"><IconButton icon="minus" label="缩小" onClick={() => flow.zoomOut({ duration: 150 })} /><span>{Math.round(zoom * 100)}%</span><IconButton icon="plus" label="放大" onClick={() => flow.zoomIn({ duration: 150 })} /><i /><IconButton icon="fit" label="适应画布" onClick={() => flow.fitView({ padding: 0.22, maxZoom: 1, duration: 200 })} /></div><span className="ide-canvas-help">拖动空白处平移 · Shift 拖拽框选 · Shift 点击多选</span>
    {menu && <><button className="ide-menu-dismiss" aria-label="关闭画布菜单" onClick={() => setMenu(null)} /><div className="ide-context-menu" role="menu" style={{ left: menu.x, top: menu.y }}>{menu.node && <><button disabled={busy} onClick={() => { store.getState().copy(); setMenu(null); }}>复制节点 <kbd>Ctrl C</kbd></button><button disabled={busy} onClick={() => { store.getState().remove(); setMenu(null); }}>删除选中 <kbd>Del</kbd></button></>}<button disabled={busy || !store.getState().clipboard} onClick={() => { store.getState().paste(); setMenu(null); }}>粘贴节点 <kbd>Ctrl V</kbd></button><button onClick={() => { flow.fitView({ padding: 0.22, maxZoom: 1 }); setMenu(null); }}>适应画布</button></div></>}
  </div></CanvasContext.Provider>;
}
