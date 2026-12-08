"""Load actual workflow API/engine functions with an isolated database and local HTTP peer."""
import ast
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import math
from pathlib import Path
import sqlite3
from threading import Thread
import time
from types import SimpleNamespace
from typing import Any
from urllib.parse import quote
import uuid

from fastapi import Depends, HTTPException, Query
from starlette.concurrency import run_in_threadpool

from tests.rbac_fixture import Fixture, ROOT, timestamp
from workflow_variables import normalize_variable_config, validate_variable_graph, resolve_node_config, validate_parameter_bindings, debug_input_preview


class WorkflowFixture(Fixture):
    def __init__(self):
        super().__init__()
        self.calls, self.prompts = [], []
        fixture = self

        class Peer(BaseHTTPRequestHandler):
            def do_POST(self):
                payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                fixture.calls.append(payload)
                body = payload if self.path == '/echo' else {"amount": 125.5, "count": 5, "paid": True, "order": {"id": "O-100"}, "items": [1, 2], "optional": None, "literal": "{{input}}", "long": "x" * 25000}
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps(body).encode('utf-8'))

            def log_message(self, *args):
                pass

        self.peer = ThreadingHTTPServer(('127.0.0.1', 0), Peer)
        self.peer_thread = Thread(target=self.peer.serve_forever, daemon=True)
        self.peer_thread.start()
        parameters = [{"name": name, "type": kind, "location": "body", "required": False, "description": ""} for name, kind in [("amount", "number"), ("count", "integer"), ("paid", "boolean"), ("orderId", "string")]]
        with self.connect() as connection:
            for name, endpoint in [('tool0', 'source'), ('tool2', 'echo')]:
                connection.execute('UPDATE http_tools SET method=?,url=?,parameters_json=? WHERE id=?', ('POST', f'http://127.0.0.1:{self.peer.server_port}/{endpoint}', json.dumps(parameters), self.ids[name]))

        def admin():
            return {"id": self.ids['admin'], "role": 'super_admin'}

        def get_agent(agent_id):
            with self.connect() as connection:
                row = connection.execute('SELECT * FROM agents WHERE id=?', (agent_id,)).fetchone()
            if row is None:
                raise HTTPException(404, 'Agent not found')
            return row

        def tool_row(tool_id, agent_id):
            with self.connect() as connection:
                row = connection.execute('SELECT * FROM http_tools WHERE id=? AND agent_id=?', (tool_id, agent_id)).fetchone()
            if row is None:
                raise HTTPException(404, 'Tool not found')
            return row

        def generate(prompt, stream=False):
            self.prompts.append(prompt)
            return SimpleNamespace(content=prompt)

        names = {'normalize_workflow_nodes', 'normalize_workflow_graph', 'normalize_workflow_position', 'workflow_template',
                 'run_workflow_execution', 'execute_http_tool', 'validate_workflow_resources', 'public_workflow',
                 'create_workflow', 'update_workflow', 'admin_workflows', 'publish_workflow', 'preview_workflow',
                 'admin_permission_resources', 'get_user_resource_scope'}
        namespace = dict(Any=Any, uuid=uuid, sqlite3=sqlite3, json=json, math=math, time=time, quote=quote,
                         ThreadPoolExecutor=ThreadPoolExecutor, HTTPException=HTTPException, Depends=Depends, Query=Query,
                         WORKFLOW_MAX_NODES=30, WORKFLOW_MAX_EDGES=120, WORKFLOW_MAX_INPUT_CHARS=12000,
                         WORKFLOW_MAX_OUTPUT_CHARS=24000, WORKFLOW_MAX_PARALLEL_NODES=4, KNOWLEDGE_SEARCH_RESULTS=5,
                         TOOL_ARGUMENT_MAX_CHARS=12000, TOOL_RESPONSE_PREVIEW_MAX_CHARS=12000, TOOL_TIMEOUT_SECONDS=10,
                         TOOL_RESPONSE_MAX_BYTES=4*1024*1024, SUPER_ADMIN_ROLE='super_admin', app=self.app,
                         database_connection=self.connect, utc_timestamp=timestamp, require_super_admin=admin,
                         normalize_agent_id=lambda value: str(uuid.UUID(value)), get_agent_row=get_agent, get_http_tool_row=tool_row,
                         validate_http_tool_configuration=lambda value: value, record_agent_call=lambda *args, **kwargs: None,
                         build_agent=lambda *args, **kwargs: SimpleNamespace(run=generate),
                         search_knowledge_with_log=lambda *args, **kwargs: [{"source_id": "fixture", "source_name": "Local", "content": "Scoped knowledge"}],
                         run_in_threadpool=run_in_threadpool, LOGGER=logging.getLogger('workflow-fixture'),
                         normalize_variable_config=normalize_variable_config, validate_variable_graph=validate_variable_graph,
                         resolve_node_config=resolve_node_config, validate_parameter_bindings=validate_parameter_bindings, debug_input_preview=debug_input_preview)
        from rbac_admin import user_resource_scope
        namespace['user_resource_scope'] = user_resource_scope
        source = ast.parse((ROOT / 'app.py').read_text(encoding='utf-8-sig'))
        functions = [node for node in source.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name in names]
        exec(compile(ast.Module(body=functions, type_ignores=[]), str(ROOT / 'app.py'), 'exec'), namespace)
        self.namespace = namespace

    def node(self, name, kind='http', config=None):
        return {"id": self.key(name), "name": name, "type": kind, "config": config or {"tool_id": self.ids['tool0'], "parameters": {"count": 1}}}

    def payload(self, nodes, edges=None):
        return {"agent_id": self.ids['agent'], "name": 'Variable execution', "nodes": nodes,
                "edges": edges if edges is not None else [{"source": left['id'], "target": right['id'], "source_handle": "output"} for left, right in zip(nodes, nodes[1:])]}

    def save(self, nodes, edges=None):
        return self.namespace['create_workflow'](self.payload(nodes, edges))

    def run(self, saved, user=None, preview=True):
        return self.namespace['run_workflow_execution'](saved['id'], 'question', user or {"id": self.ids['admin'], "role": 'super_admin'}, preview)

    def close(self):
        self.peer.shutdown()
        self.peer.server_close()
        self.peer_thread.join(timeout=2)
        super().close()


def browser_fixture():
    from fastapi.responses import FileResponse
    from fastapi.staticfiles import StaticFiles
    fixture = WorkflowFixture()
    app = fixture.app
    app.mount('/static', StaticFiles(directory=ROOT / 'static'), name='static')

    @app.get('/api/auth/me')
    def me():
        return {"authenticated": True, "user": {"username": "工作流验收", "is_super_admin": True}}

    @app.get('/api/admin/agents')
    def agents():
        with fixture.connect() as connection:
            return [dict(row) for row in connection.execute('SELECT id,name,slug,status FROM agents')]

    @app.get('/fixture/ids')
    def ids():
        return fixture.ids

    @app.get('/fixture/calls')
    def calls():
        return fixture.calls

    @app.get('/admin/{agent_id}')
    @app.get('/admin')
    def page():
        return FileResponse(ROOT / 'templates/admin.html')

    app.state.fixture = fixture
    return app


if __name__ == '__main__':
    import uvicorn
    server = browser_fixture()
    try:
        uvicorn.run(server, host='127.0.0.1', port=18779)
    finally:
        server.state.fixture.close()
