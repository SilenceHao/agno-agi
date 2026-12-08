import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorkflowStore } from "../store.js";
import { serializeDocument, validateDocument } from "../model.js";
import { inferOutputFields, tokenFor, variableOptions } from "../variables.js";

const toolId = "33333333-3333-4333-8333-333333333333";
const resources = { knowledge_folders: [], http_tools: [{ id: toolId, parameters: [{ name: "amount", type: "number", required: false }] }] };
function fixture() {
  const store = createWorkflowStore({ id: "new-test", name: "Variables", nodes: [], edges: [] }, resources);
  const source = store.getState().add("http"), target = store.getState().add("http");
  const reference = { node_id: source, path: "/body/amount", type: "number" };
  store.getState().edit((draft) => {
    draft.nodes[0].config.output_fields = [{ path: "/body/amount", type: "number", label: "Amount" }];
    draft.nodes[1].parametersText = '{"amount":0}';
    draft.nodes[1].config.bindings = { "/parameters/amount": reference };
  });
  return { store, source, target, reference };
}
test("Picker only offers ancestors and input, including declared HTTP fields", () => {
  const { store, source, target } = fixture();
  const sibling = store.getState().add("agent", { x: 0, y: 500 });
  const choices = variableOptions(store.getState().document, target);
  assert.ok(choices.some((item) => item.node_id === source && item.path === "/body/amount"));
  assert.ok(!choices.some((item) => [target, sibling].includes(item.node_id)));
  assert.equal(variableOptions(store.getState().document, source).length, 1);
});
test("Typed binding roundtrips and node rename cannot break stable IDs", () => {
  const { store, reference } = fixture();
  assert.equal(validateDocument(store.getState().document, resources).length, 0);
  store.getState().edit((draft) => { draft.nodes[0].name = "Renamed"; });
  const serialized = serializeDocument(store.getState().document, "agent");
  const loaded = createWorkflowStore({ ...serialized, id: "saved" }, resources);
  assert.deepEqual(loaded.getState().document.nodes[1].config.bindings["/parameters/amount"], reference);
  assert.equal(validateDocument(loaded.getState().document, resources).length, 0);
});
test("Deleting a source, disconnecting it or changing its type invalidates references", () => {
  for (const operation of [draft => draft.edges.splice(0), draft => draft.nodes.splice(0, 1), draft => { draft.nodes[0].config.output_fields[0].type = "string"; }]) {
    const { store } = fixture(); store.getState().edit(operation);
    assert.ok(validateDocument(store.getState().document, resources).length);
  }
});
test("Copying connected nodes remaps both bound and template references", () => {
  const { store, source, target, reference } = fixture();
  const agent = store.getState().add("agent");
  store.getState().edit((draft) => { draft.nodes[2].config.prompt = `Answer ${tokenFor(reference)}`; });
  store.setState({ selection: [source, target, agent] }); store.getState().copy(); store.getState().paste();
  const copied = store.getState().document.nodes.slice(3);
  assert.equal(copied[1].config.bindings["/parameters/amount"].node_id, copied[0].id);
  assert.ok(copied[2].config.prompt.includes(copied[0].id));
  assert.equal(validateDocument(store.getState().document, resources).length, 0);
  store.getState().undo(); assert.equal(store.getState().document.nodes.length, 3);
  store.getState().redo(); assert.equal(store.getState().document.nodes.length, 6);
});
test("Sample inference keeps schema only, escapes pointers and avoids assuming array items", () => {
  const fields = inferOutputFields({ order: { amount: 12.5, paid: true }, items: [{ secret: "not persisted" }], "a/b~c": "sensitive", optional: null });
  assert.ok(fields.some((item) => item.path === "/body/a~1b~0c"));
  assert.ok(fields.some((item) => item.path === "/body/items" && item.type === "array"));
  assert.ok(!JSON.stringify(fields).includes("sensitive"));
  assert.ok(!fields.some((item) => item.path.includes("/items/0") || item.path.endsWith("optional")));
});
test("Type mismatch and required missing parameters are reported before save", () => {
  const { store } = fixture();
  store.getState().edit((draft) => {
    draft.nodes[0].config.output_fields[0].type = "string";
    draft.nodes[1].config.bindings["/parameters/amount"].type = "string";
  });
  assert.ok(validateDocument(store.getState().document, resources).some((issue) => issue.message.includes("number")));
  const required = structuredClone(resources); required.http_tools[0].parameters[0].required = true;
  assert.ok(validateDocument(store.getState().document, required).some((issue) => issue.message.includes("amount")));
});
