"""Verify editor payloads against the real backend validators without starting the app."""
import ast
import json
from pathlib import Path
import subprocess
import unittest
import uuid
import sys
from typing import Any

EDITOR = Path(__file__).resolve().parents[1]
PROJECT = EDITOR.parents[1]
sys.path.insert(0, str(PROJECT))
from workflow_variables import normalize_variable_config, validate_variable_graph

FUNCTIONS = {"normalize_workflow_nodes", "normalize_workflow_graph", "normalize_workflow_position", "workflow_template"}
source = ast.parse((PROJECT / "app.py").read_text(encoding="utf-8-sig"))
namespace = {
    "Any": Any, "uuid": uuid, "WORKFLOW_MAX_NODES": 30,
    "WORKFLOW_MAX_EDGES": 120, "WORKFLOW_MAX_INPUT_CHARS": 12000,
    "KNOWLEDGE_SEARCH_RESULTS": 5, "normalize_variable_config": normalize_variable_config, "validate_variable_graph": validate_variable_graph,
}
exec(compile(ast.Module(body=[item for item in source.body if isinstance(item, ast.FunctionDef) and item.name in FUNCTIONS], type_ignores=[]), str(PROJECT / "app.py"), "exec"), namespace)


class WorkflowContractTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        script = """
import { createWorkflowStore } from './store.js';
import { serializeDocument } from './model.js';
const resources = {knowledge_folders: [{id: '22222222-2222-4222-8222-222222222222'}], http_tools: [{id: '33333333-3333-4333-8333-333333333333'}]};
const store = createWorkflowStore({id:'new-test',name:'Contract',description:'',status:'draft',nodes:[],edges:[]},resources);
const condition = store.getState().add('condition');
const knowledge = store.getState().add('knowledge', {x:600,y:0});
const http = store.getState().add('http', {x:600,y:300});
const agent = store.getState().add('agent', {x:950,y:0});
store.getState().edit(draft => { draft.nodes[0].config.value = 'yes'; draft.nodes[1].config.folder_ids = [resources.knowledge_folders[0].id]; });
store.getState().connect({source:condition,target:knowledge,sourceHandle:'true',targetHandle:'input'});
store.getState().connect({source:condition,target:http,sourceHandle:'false',targetHandle:'input'});
store.getState().connect({source:knowledge,target:agent,sourceHandle:'output',targetHandle:'input'});
console.log(JSON.stringify(serializeDocument(store.getState().document,'11111111-1111-4111-8111-111111111111')));
"""
        cls.payload = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=EDITOR, encoding="utf-8"))

    def test_editor_payload_is_accepted_without_backend_changes(self):
        graph = namespace["normalize_workflow_graph"](self.payload)
        self.assertEqual([len(level) for level in graph["levels"]], [1, 2, 1])
        self.assertEqual([edge["source_handle"] for edge in graph["edges"]], ["true", "false", "output"])
        self.assertEqual(graph["nodes"], self.payload["nodes"])
        self.assertNotIn("parametersText", graph["nodes"][2])

    def test_backend_rejects_cycle(self):
        payload = json.loads(json.dumps(self.payload))
        payload["edges"].append({"source": payload["nodes"][3]["id"], "target": payload["nodes"][0]["id"], "source_handle": "output"})
        with self.assertRaises(ValueError):
            namespace["normalize_workflow_graph"](payload)

    def test_entry_layout_roundtrip_does_not_change_execution_graph(self):
        original = namespace["normalize_workflow_graph"](self.payload)
        payload = {**self.payload, "entry_position": {"x": 30, "y": 470}}
        graph = namespace["normalize_workflow_graph"](payload)
        self.assertEqual(graph["levels"], original["levels"])
        self.assertEqual(graph["nodes"], original["nodes"])
        reloaded = namespace["normalize_workflow_graph"](json.loads(json.dumps(graph)))
        self.assertEqual(reloaded["entry_position"], payload["entry_position"])
        for position in ({"x": -1, "y": 0}, {"x": 0, "y": 10001}, {"x": True, "y": 0}, "invalid"):
            with self.subTest(position=position), self.assertRaises(ValueError):
                namespace["normalize_workflow_graph"]({**payload, "entry_position": position})

    def test_legacy_list_and_template_contract(self):
        nodes = [self.payload["nodes"][1], self.payload["nodes"][3]]
        graph = namespace["normalize_workflow_graph"](nodes)
        self.assertEqual(len(graph["edges"]), 1)
        self.assertEqual(namespace["workflow_template"]("{{input}} / {{previous}}", "question", "context"), "question / context")


if __name__ == "__main__":
    unittest.main()
