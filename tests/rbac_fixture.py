"""Isolated RBAC fixtures using the application's actual schema and administrator gate.

Run `python -m tests.rbac_fixture` for an ephemeral UI fixture on 127.0.0.1:18778.
It never imports app.py (which initializes the real data directory at import time).
"""
import ast
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from typing import Any
import uuid

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from rbac_admin import create_rbac_router

ROOT = Path(__file__).resolve().parents[1]


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


class Fixture:
    def __init__(self):
        self.directory = TemporaryDirectory(prefix="agno-iam-")
        self.path = Path(self.directory.name) / "fixture.db"
        self.ids = {}
        source = ast.parse((ROOT / "app.py").read_text(encoding="utf-8-sig"))
        functions = [node for node in source.body if isinstance(node, ast.FunctionDef) and node.name in {"initialize_database", "require_super_admin"}]

        def current_user(x_test_identity: str = Header("super_admin")):
            if x_test_identity == "anonymous":
                raise HTTPException(401, "Not authenticated")
            return {"role": x_test_identity}

        namespace = {"database_connection": self.connect, "utc_timestamp": timestamp, "SUPER_ADMIN_ROLE": "super_admin",
                     "SUPER_ADMIN_ACCOUNT": "fixture-admin", "Depends": Depends, "require_current_user": current_user,
                     "HTTPException": HTTPException, "Any": Any}
        exec(compile(ast.Module(body=functions, type_ignores=[]), str(ROOT / "app.py"), "exec"), namespace)
        namespace["initialize_database"]()
        self.seed()
        self.app = FastAPI()
        self.app.include_router(create_rbac_router(self.connect, namespace["require_super_admin"], timestamp))

    @contextmanager
    def connect(self):
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def key(self, name):
        self.ids.setdefault(name, str(uuid.uuid5(uuid.NAMESPACE_URL, f"agno-iam-fixture/{name}")))
        return self.ids[name]

    def seed(self):
        now = timestamp()
        with self.connect() as connection:
            for scope in ("agent", "other_agent"):
                connection.execute("INSERT INTO agents(id,name,slug,provider,model,vision_model,base_url,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (self.key(scope), "权限验收工作区" if scope == "agent" else "隔离工作区", scope, "deepseek", "fixture", "fixture", "http://127.0.0.1", "published", now, now))
            for name, label, system, scope in [("default", "默认用户", 1, "agent"), ("tech", "技术部", 0, "agent"), ("finance", "财务部", 0, "agent"), ("other_role", "隔离角色", 0, "other_agent")] + [(f"role{i}", f"业务角色 {i:02d}", 0, "agent") for i in range(23)]:
                connection.execute("INSERT INTO access_roles(id,agent_id,name,description,is_system,created_at,updated_at) VALUES (?,?,?,?,?,?,?)", (self.key(name), self.key(scope), label, "维护业务知识与接口访问范围", system, now, now))
            for index in range(27):
                scope = "other_agent" if index == 26 else "agent"
                connection.execute("INSERT INTO knowledge_folders(id,agent_id,name,created_at) VALUES (?,?,?,?)", (self.key(f"folder{index}"), self.key(scope), f"知识目录 {index:02d}", now))
                connection.execute("INSERT INTO http_tools(id,agent_id,name,description,method,url,enabled,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)", (self.key(f"tool{index}"), self.key(scope), f"查询接口 {index:02d}", "订单与业务数据查询", "GET", "http://127.0.0.1/fixture", int(index != 1), now, now))
            for name, scope, role in [(f"user{i}", "agent", "user") for i in range(27)] + [("outsider", "other_agent", "user"), ("admin", None, "super_admin")]:
                connection.execute("INSERT INTO users(id,agent_id,username,username_key,password_hash,role,created_at) VALUES (?,?,?,?,?,?,?)", (self.key(name), self.key(scope) if scope else None, name, name, "not-a-login-hash", role, now))
            connection.executemany("INSERT INTO user_access_roles(user_id,role_id,created_at) VALUES (?,?,?)", [(self.key("user0"), self.key(role), now) for role in ("tech", "finance")])
            for role, kind, resource in [("tech", "knowledge_folder", "folder0"), ("finance", "knowledge_folder", "folder0"), ("finance", "knowledge_folder", "folder1"), ("tech", "http_tool", "tool0"), ("finance", "http_tool", "tool1")]:
                connection.execute("INSERT INTO role_resource_grants VALUES (?,?,?,?)", (self.key(role), kind, self.key(resource), now))

    def close(self):
        self.directory.cleanup()


def browser_fixture():
    fixture = Fixture()
    app = fixture.app
    app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")

    @app.get("/api/auth/me")
    def me():
        return {"authenticated": True, "user": {"username": "IAM 测试管理员", "is_super_admin": True}}

    @app.get("/api/admin/agents")
    def agents():
        with fixture.connect() as connection:
            return [dict(row) for row in connection.execute("SELECT id,name,slug,status,description,created_at,updated_at FROM agents")]

    @app.get("/fixture/ids")
    def ids():
        return fixture.ids

    @app.get("/admin")
    @app.get("/admin/{agent_id}")
    def page():
        return FileResponse(ROOT / "templates/admin.html")

    app.state.fixture = fixture
    return app


if __name__ == "__main__":
    import uvicorn
    server = browser_fixture()
    try:
        uvicorn.run(server, host="127.0.0.1", port=18778)
    finally:
        server.state.fixture.close()
