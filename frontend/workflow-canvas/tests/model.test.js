import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorkflowStore } from "../store.js";
import { connectionError, ENTRY_NODE_ID, serializeDocument, validateDocument, fingerprint, loadDocument } from "../model.js";

const resources = { knowledge_folders: [{ id: "22222222-2222-4222-8222-222222222222" }], http_tools: [{ id: "33333333-3333-4333-8333-333333333333" }] };
const fresh = () => createWorkflowStore({ id: "new-test", name: "Test", description: "", status: "draft", nodes: [], edges: [] }, resources);
const connect = (source, target, sourceHandle = "output") => ({ source, target, sourceHandle, targetHandle: "input" });

test("Moving a business node does not move the independent entry or other nodes", () => {
  const store = fresh(), first = store.getState().add("agent"), second = store.getState().add("agent");
  const before = structuredClone(store.getState().document);
  store.getState().moveNodes([{ id: first, position: { x: 420, y: 270 } }]);
  assert.deepEqual(store.getState().document.entry_position, before.entry_position);
  assert.deepEqual(store.getState().document.nodes.find(({ id }) => id === second), before.nodes[1]);
  store.getState().moveNodes([{ id: ENTRY_NODE_ID, position: { x: 20, y: 30 } }]);
  assert.deepEqual(store.getState().document.nodes[0].position, { x: 420, y: 270 });
  const payload = serializeDocument(store.getState().document, "agent");
  assert.deepEqual(loadDocument(payload).entry_position, { x: 20, y: 30 });
  assert.equal(payload.nodes.length, 2);
});

test("Grouped drag including entry can be undone and redone in one operation", () => {
  const store = fresh(), first = store.getState().add("agent");
  const before = structuredClone(store.getState().document);
  store.getState().begin();
  store.getState().moveNodes([{ id: ENTRY_NODE_ID, position: { x: 100, y: 200 } }, { id: first, position: { x: 400, y: 300 } }]);
  store.getState().end();
  store.getState().undo();
  assert.deepEqual(store.getState().document, before);
  store.getState().redo();
  assert.deepEqual(store.getState().document.entry_position, { x: 100, y: 200 });
  assert.deepEqual(store.getState().document.nodes[0].position, { x: 400, y: 300 });
});

test("Adding from selected upstream connects once; explicit drop stays independent", () => {
  const store = fresh(), first = store.getState().add("agent"), second = store.getState().add("knowledge");
  store.getState().add("agent", { x: 0, y: 300 });
  assert.equal(store.getState().document.edges.length, 1);
  assert.equal(store.getState().document.edges[0].source, first);
  assert.equal(store.getState().document.edges[0].target, second);
});

test("Reject cycles, duplicate connections, invalid ports; allow reconnect replacement", () => {
  const store = fresh(), first = store.getState().add("agent"), second = store.getState().add("agent");
  const document = store.getState().document, edge = document.edges[0];
  assert.ok(connectionError(document, connect(second, first)));
  assert.ok(connectionError(document, connect(first, second)));
  assert.ok(connectionError(document, connect(first, second, "true")));
  assert.equal(connectionError(document, connect(first, second), edge.id), "");
  const third = store.getState().add("condition", { x: 800, y: 300 });
  store.getState().connect(connect(first, third), edge.id);
  assert.equal(store.getState().document.edges.length, 1);
  assert.equal(store.getState().document.edges[0].target, third);
});

test("Condition branch must be explicit; true and false handles are preserved", () => {
  const store = fresh(), branch = store.getState().add("condition"), target = store.getState().add("agent");
  assert.equal(store.getState().document.edges.length, 0);
  store.getState().connect(connect(branch, target, "true"));
  store.getState().connect(connect(branch, target, "false"));
  assert.deepEqual(store.getState().document.edges.map((edge) => edge.source_handle), ["true", "false"]);
});

test("Drag and text transactions undo as one operation; edits invalidate redo", () => {
  const store = fresh(), id = store.getState().add("agent");
  const original = store.getState().document.nodes[0].position;
  store.getState().begin();
  for (let x = 500; x < 600; x++) store.getState().edit((draft) => { draft.nodes[0].position.x = x; });
  store.getState().end(); store.getState().undo();
  assert.deepEqual(store.getState().document.nodes[0].position, original);
  store.getState().redo(); assert.equal(store.getState().document.nodes[0].position.x, 599);
  store.getState().undo(); store.getState().edit((draft) => { draft.nodes.find((node) => node.id === id).name = "Renamed"; });
  assert.equal(store.getState().future.length, 0);
});

test("Undo after first save never restores temporary workflow ID or published status", () => {
  const store = fresh(); store.getState().add("agent");
  store.getState().acceptSaved({ ...store.getState().document, id: "44444444-4444-4444-8444-444444444444", status: "published" });
  store.getState().undo(); store.getState().redo();
  assert.equal(store.getState().document.id, "44444444-4444-4444-8444-444444444444");
  assert.equal(store.getState().document.status, "published");
});

test("Copy remaps internal edges without copying outside edges; deletion undoes intact", () => {
  const store = fresh(), a = store.getState().add("agent"), b = store.getState().add("agent"), c = store.getState().add("agent");
  store.setState({ selection: [a, b] }); store.getState().copy(); store.getState().paste();
  const document = store.getState().document;
  assert.equal(document.nodes.length, 5); assert.equal(document.edges.length, 3);
  const [newA, newB] = store.getState().selection;
  assert.ok(document.edges.some((edge) => edge.source === newA && edge.target === newB));
  assert.ok(!document.edges.some((edge) => edge.source === newB && edge.target === c));
  assert.equal(new Set(document.nodes.map((node) => node.name)).size, 5);
  store.getState().remove([b]); assert.equal(store.getState().document.edges.length, 1);
  store.getState().undo(); assert.equal(store.getState().document.edges.length, 3);
});

test("Invalid JSON is retained in editor and blocks save, valid nested values serialize untouched", () => {
  const store = fresh(); store.getState().add("http");
  store.getState().edit((draft) => { draft.nodes[0].parametersText = '{"broken":'; });
  assert.ok(validateDocument(store.getState().document, resources).length);
  assert.throws(() => serializeDocument(store.getState().document, "agent"));
  store.getState().edit((draft) => { draft.nodes[0].parametersText = '{"input":"{{input}}","items":[1,true,{"key":"value"}]}'; });
  const payload = serializeDocument(store.getState().document, "agent");
  assert.equal(validateDocument(store.getState().document, resources).length, 0);
  assert.equal(payload.nodes[0].parametersText, undefined);
  assert.deepEqual(payload.nodes[0].config.parameters.items, [1, true, { key: "value" }]);
});

test("Missing resources, duplicate names and invalid counts block submission", () => {
  const store = fresh(); store.getState().add("knowledge"); store.getState().add("knowledge");
  store.getState().edit((draft) => { draft.nodes[1].name = draft.nodes[0].name; draft.nodes[0].config.max_results = 1.5; });
  assert.equal(validateDocument(store.getState().document, resources).length, 2);
  store.getState().edit((draft) => { draft.nodes[1].name = "Other"; draft.nodes[0].config.max_results = 5; draft.nodes[0].config.folder_ids = ["missing"]; });
  assert.equal(validateDocument(store.getState().document, resources).length, 1);
});

test("Legacy graph defaults and save normalization do not produce false dirty state", () => {
  const store = fresh(); store.getState().add("agent"); store.getState().add("agent");
  const original = store.getState().document, originalEdge = original.edges[0].id;
  const saved = structuredClone(original); saved.id = "saved"; saved.edges[0].id = "server-regenerated";
  store.getState().acceptSaved(saved);
  assert.equal(store.getState().document.edges[0].id, originalEdge);
  assert.equal(fingerprint(store.getState().document), store.getState().baseline);
  const legacy = loadDocument({ ...original, edges: undefined });
  assert.equal(legacy.edges.length, 1);
});

test("Busy state prevents mutations and the backend node limit is respected", () => {
  const store = fresh(); store.getState().add("agent"); const before = fingerprint(store.getState().document);
  store.setState({ busy: true }); store.getState().add("agent"); store.getState().remove(); store.getState().undo();
  assert.equal(fingerprint(store.getState().document), before);
  store.setState({ busy: false }); for (let i = 0; i < 35; i++) store.getState().add("agent");
  assert.equal(store.getState().document.nodes.length, 30);
});
