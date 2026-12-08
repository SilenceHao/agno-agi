"""Role administration over the existing agent-scoped RBAC model.

Read models are paginated; mutations hold a SQLite write reservation while checking
their revision, so concurrent administrators cannot silently overwrite one another.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field


class RoleChange(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    revision: str | None = None


class GrantChange(BaseModel):
    revision: str
    knowledge_folder_ids: list[uuid.UUID] = Field(max_length=20000)
    http_tool_ids: list[uuid.UUID] = Field(max_length=20000)


class MemberChange(BaseModel):
    revision: str
    action: Literal["add", "remove"]
    user_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)


class UserRoleChange(BaseModel):
    revision: str
    role_ids: list[uuid.UUID] = Field(max_length=20000)


class ResourcePage(BaseModel):
    kind: Literal["knowledge_folder", "http_tool"]
    q: str = Field(default="", max_length=100)
    selected_ids: list[uuid.UUID] | None = Field(default=None, max_length=20000)
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)


def user_resource_scope(connection, user_id):
    """Shared with runtime: union grants only from roles in the user's workspace."""
    rows = connection.execute(
        "SELECT DISTINCT g.resource_type, g.resource_id FROM user_access_roles ur "
        "JOIN role_resource_grants g ON g.role_id=ur.role_id JOIN users u ON u.id=ur.user_id "
        "JOIN access_roles r ON r.id=ur.role_id AND r.agent_id=u.agent_id WHERE ur.user_id=?",
        (user_id,),
    )
    scope = {"knowledge_folder": set(), "http_tool": set()}
    for row in rows:
        scope[row["resource_type"]].add(row["resource_id"])
    return scope


def revision(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()


def require_revision(expected, actual):
    if not expected or expected != actual:
        raise HTTPException(409, "配置已被其他操作更新。你的修改已保留，请重新加载后核对再保存。")


def require_agent(connection, agent_id):
    if connection.execute("SELECT 1 FROM agents WHERE id=?", (agent_id,)).fetchone() is None:
        raise HTTPException(404, "智能体不存在")


def require_role(connection, agent_id, role_id):
    row = connection.execute("SELECT * FROM access_roles WHERE agent_id=? AND id=?", (agent_id, role_id)).fetchone()
    if row is None:
        raise HTTPException(404, "角色不存在或不属于当前智能体")
    return row


def require_user(connection, agent_id, user_id):
    row = connection.execute("SELECT id, username, role, agent_id, created_at FROM users WHERE id=?", (user_id,)).fetchone()
    if row is None or (row["role"] != "super_admin" and row["agent_id"] != agent_id):
        raise HTTPException(404, "用户不存在或不属于当前智能体")
    return row


def role_detail(connection, agent_id, role_id):
    row = require_role(connection, agent_id, role_id)
    grants = [dict(item) for item in connection.execute(
        "SELECT resource_type, resource_id, created_at FROM role_resource_grants WHERE role_id=? ORDER BY resource_type, resource_id", (role_id,)
    )]
    member_digest, member_count = hashlib.sha256(), 0
    # Keep revision checking independent of member count without loading every member into memory.
    for member in connection.execute("SELECT user_id, created_at FROM user_access_roles WHERE role_id=? ORDER BY user_id", (role_id,)):
        member_digest.update(json.dumps(tuple(member), ensure_ascii=False).encode("utf-8"))
        member_count += 1
    basic = {key: row[key] for key in ("id", "name", "description", "is_system", "created_at", "updated_at")}
    return {**basic, "user_count": member_count,
            "knowledge_folder_ids": [item["resource_id"] for item in grants if item["resource_type"] == "knowledge_folder"],
            "http_tool_ids": [item["resource_id"] for item in grants if item["resource_type"] == "http_tool"],
            "basic_revision": revision(basic), "grants_revision": revision(grants), "members_revision": member_digest.hexdigest()}


def user_roles(connection, agent_id, user_id):
    user = require_user(connection, agent_id, user_id)
    roles = [dict(row) for row in connection.execute(
        "SELECT r.id, r.name, ur.created_at AS assigned_at FROM user_access_roles ur "
        "JOIN access_roles r ON r.id=ur.role_id WHERE ur.user_id=? AND r.agent_id=? ORDER BY r.id", (user_id, agent_id)
    )]
    return {"id": user_id, "username": user["username"], "is_super_admin": user["role"] == "super_admin",
            "roles": roles, "revision": revision(roles)}


def page_result(connection, select, source, parameters, order, page, page_size, select_parameters=()):
    total = connection.execute(f"SELECT COUNT(*) {source}", parameters).fetchone()[0]
    pages = max(1, (total + page_size - 1) // page_size)
    page = min(page, pages)
    items = [dict(row) for row in connection.execute(
        f"SELECT {select} {source} ORDER BY {order} LIMIT ? OFFSET ?", (*select_parameters, *parameters, page_size, (page - 1) * page_size)
    )]
    return {"items": items, "total": total, "page": page, "page_size": page_size, "pages": pages}


def verify_ids(connection, table, agent_id, ids):
    # Table names are chosen by this module, never by request data. Chunk for SQLite variable limits.
    for start in range(0, len(ids), 400):
        chunk = ids[start:start + 400]
        count = connection.execute(
            f"SELECT COUNT(*) FROM {table} WHERE agent_id=? AND id IN ({','.join('?' for _ in chunk)})", (agent_id, *chunk)
        ).fetchone()[0]
        if count != len(chunk):
            raise HTTPException(404, "部分选中项已删除或不属于当前智能体，请重新加载后核对")


def resource_source(kind, agent_id, query):
    table = "knowledge_folders" if kind == "knowledge_folder" else "http_tools"
    description = "''" if kind == "knowledge_folder" else "x.description"
    return (f"FROM {table} x WHERE x.agent_id=? AND instr(lower(x.name || ' ' || {description}), lower(?))>0", [agent_id, query])


def create_rbac_router(database_connection, require_super_admin, timestamp):
    router = APIRouter(prefix="/api/admin/iam", dependencies=[Depends(require_super_admin)])

    @router.get("/roles")
    def roles(agent_id: uuid.UUID, q: str = Query("", max_length=100), page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)):
        with database_connection() as connection:
            connection.execute("BEGIN")
            require_agent(connection, str(agent_id))
            return page_result(connection,
                "r.id,r.name,r.description,r.is_system,r.created_at,"
                "(SELECT COUNT(*) FROM user_access_roles ur WHERE ur.role_id=r.id) AS user_count,"
                "(SELECT COUNT(*) FROM role_resource_grants g WHERE g.role_id=r.id AND g.resource_type='knowledge_folder') AS folder_count,"
                "(SELECT COUNT(*) FROM role_resource_grants g WHERE g.role_id=r.id AND g.resource_type='http_tool') AS tool_count",
                "FROM access_roles r WHERE r.agent_id=? AND instr(lower(r.name || ' ' || r.description),lower(?))>0",
                (str(agent_id), q), "r.is_system DESC,lower(r.name),r.id", page, page_size)

    @router.get("/roles/{role_id}")
    def detail(role_id: uuid.UUID, agent_id: uuid.UUID):
        with database_connection() as connection:
            connection.execute("BEGIN")
            return role_detail(connection, str(agent_id), str(role_id))

    @router.post("/roles", status_code=201)
    def create_role(agent_id: uuid.UUID, payload: RoleChange):
        if not payload.name.strip():
            raise HTTPException(400, "角色名称不能为空")
        role_id, now = str(uuid.uuid4()), timestamp()
        try:
            with database_connection() as connection:
                connection.execute("BEGIN IMMEDIATE")
                require_agent(connection, str(agent_id))
                connection.execute("INSERT INTO access_roles(id,agent_id,name,description,created_at,updated_at) VALUES (?,?,?,?,?,?)",
                    (role_id, str(agent_id), payload.name.strip(), payload.description.strip(), now, now))
                return role_detail(connection, str(agent_id), role_id)
        except sqlite3.IntegrityError as error:
            raise HTTPException(409, "当前智能体下角色名称已存在") from error

    @router.put("/roles/{role_id}")
    def update_role(role_id: uuid.UUID, agent_id: uuid.UUID, payload: RoleChange):
        if not payload.name.strip():
            raise HTTPException(400, "角色名称不能为空")
        try:
            with database_connection() as connection:
                connection.execute("BEGIN IMMEDIATE")
                current = role_detail(connection, str(agent_id), str(role_id))
                if current["is_system"]:
                    raise HTTPException(409, "系统默认角色名称和说明不可修改")
                require_revision(payload.revision, current["basic_revision"])
                connection.execute("UPDATE access_roles SET name=?,description=?,updated_at=? WHERE id=?",
                    (payload.name.strip(), payload.description.strip(), timestamp(), str(role_id)))
                return role_detail(connection, str(agent_id), str(role_id))
        except sqlite3.IntegrityError as error:
            raise HTTPException(409, "当前智能体下角色名称已存在") from error

    @router.delete("/roles/{role_id}")
    def delete_role(role_id: uuid.UUID, agent_id: uuid.UUID, expected: str):
        with database_connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            current = role_detail(connection, str(agent_id), str(role_id))
            if current["is_system"]:
                raise HTTPException(409, "系统默认角色不能删除")
            require_revision(expected, revision(current))
            connection.execute("DELETE FROM access_roles WHERE id=?", (str(role_id),))
        return {"deleted": True}

    @router.get("/roles/{role_id}/deletion")
    def deletion(role_id: uuid.UUID, agent_id: uuid.UUID):
        with database_connection() as connection:
            connection.execute("BEGIN")
            current = role_detail(connection, str(agent_id), str(role_id))
            return {"name": current["name"], "user_count": current["user_count"], "revision": revision(current)}

    @router.put("/roles/{role_id}/grants")
    def save_grants(role_id: uuid.UUID, agent_id: uuid.UUID, payload: GrantChange):
        groups = {"knowledge_folder": sorted({str(value) for value in payload.knowledge_folder_ids}),
                  "http_tool": sorted({str(value) for value in payload.http_tool_ids})}
        with database_connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            current = role_detail(connection, str(agent_id), str(role_id))
            require_revision(payload.revision, current["grants_revision"])
            for kind, ids in groups.items():
                verify_ids(connection, "knowledge_folders" if kind == "knowledge_folder" else "http_tools", str(agent_id), ids)
            now = timestamp()
            for kind, ids in groups.items():
                old = set(current["knowledge_folder_ids" if kind == "knowledge_folder" else "http_tool_ids"])
                connection.executemany("DELETE FROM role_resource_grants WHERE role_id=? AND resource_type=? AND resource_id=?",
                    [(str(role_id), kind, value) for value in old - set(ids)])
                connection.executemany("INSERT INTO role_resource_grants(role_id,resource_type,resource_id,created_at) VALUES (?,?,?,?)",
                    [(str(role_id), kind, value, now) for value in set(ids) - old])
            return role_detail(connection, str(agent_id), str(role_id))

    @router.get("/resources")
    def resources(agent_id: uuid.UUID, kind: Literal["knowledge_folder", "http_tool"], q: str = Query("", max_length=100),
                  page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), ids_only: bool = False):
        with database_connection() as connection:
            connection.execute("BEGIN")
            require_agent(connection, str(agent_id))
            source, parameters = resource_source(kind, str(agent_id), q)
            if ids_only:
                rows = connection.execute(f"SELECT x.id {source} ORDER BY x.id LIMIT 20001", parameters).fetchall()
                if len(rows) > 20000:
                    raise HTTPException(400, "匹配资源超过 20,000 项，请缩小搜索范围后批量选择")
                return {"ids": [row["id"] for row in rows]}
            fields = "x.id,x.name,"
            fields += ("(SELECT COUNT(*) FROM knowledge_documents d WHERE d.folder_id=x.id) AS document_count"
                       if kind == "knowledge_folder" else "x.description,x.enabled,x.method,'HTTP' AS type")
            return page_result(connection, fields, source, parameters, "lower(x.name),x.id", page, page_size)

    @router.get("/users")
    def users(agent_id: uuid.UUID, q: str = Query("", max_length=100), page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
              role_id: uuid.UUID | None = None, membership: Literal["all", "assigned", "unassigned"] = "all"):
        with database_connection() as connection:
            connection.execute("BEGIN")
            require_agent(connection, str(agent_id))
            parameters = [str(agent_id), q, q]
            source = ("FROM users u WHERE (u.agent_id=? OR u.role='super_admin') AND (instr(lower(u.username || ' ' || u.id),lower(?))>0 "
                      "OR EXISTS(SELECT 1 FROM user_access_roles ur JOIN access_roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND instr(lower(r.name),lower(?))>0))")
            assigned_field = "NULL AS assigned_at"
            select_parameters = ()
            if role_id:
                require_role(connection, str(agent_id), str(role_id))
                assigned_field = "(SELECT created_at FROM user_access_roles ur WHERE ur.user_id=u.id AND ur.role_id=?) AS assigned_at"
                select_parameters = (str(role_id),)
                source += " AND u.role!='super_admin'"
                if membership != "all":
                    source += f" AND {'NOT ' if membership == 'unassigned' else ''}EXISTS(SELECT 1 FROM user_access_roles ur WHERE ur.user_id=u.id AND ur.role_id=?)"
                    parameters.append(str(role_id))
            result = page_result(connection, f"u.id,u.username,u.role,u.created_at,{assigned_field}", source, parameters, "u.created_at DESC,u.id", page, page_size, select_parameters)
            ids = [item["id"] for item in result["items"]]
            associations = {}
            role_counts = {}
            if ids:
                rows = connection.execute(
                    "SELECT * FROM (SELECT ur.user_id,r.id,r.name,COUNT(*) OVER(PARTITION BY ur.user_id) AS total,"
                    "ROW_NUMBER() OVER(PARTITION BY ur.user_id ORDER BY lower(r.name),r.id) AS position "
                    "FROM user_access_roles ur JOIN access_roles r ON r.id=ur.role_id "
                    f"WHERE r.agent_id=? AND ur.user_id IN ({','.join('?' for _ in ids)})) WHERE position<=3 ORDER BY user_id,position",
                    (str(agent_id), *ids))
                for row in rows:
                    associations.setdefault(row["user_id"], []).append({"id": row["id"], "name": row["name"]})
                    role_counts[row["user_id"]] = row["total"]
            for item in result["items"]:
                assigned = associations.get(item["id"], [])
                item.update(roles=assigned, role_count=role_counts.get(item["id"], 0), is_super_admin=item.pop("role") == "super_admin")
            return result

    @router.post("/resource-page")
    def resource_page(agent_id: uuid.UUID, payload: ResourcePage):
        """Filter the current draft selection without treating client IDs as access grants."""
        with database_connection() as connection:
            connection.execute("BEGIN")
            require_agent(connection, str(agent_id))
            source, parameters = resource_source(payload.kind, str(agent_id), payload.q)
            if payload.selected_ids is not None:
                source += " AND x.id IN (SELECT value FROM json_each(?))"
                parameters.append(json.dumps([str(value) for value in payload.selected_ids]))
            fields = "x.id,x.name," + ("(SELECT COUNT(*) FROM knowledge_documents d WHERE d.folder_id=x.id) AS document_count"
                if payload.kind == "knowledge_folder" else "x.description,x.enabled,x.method,'HTTP' AS type")
            return page_result(connection, fields, source, parameters, "lower(x.name),x.id", payload.page, payload.page_size)

    @router.post("/roles/{role_id}/members")
    def change_members(role_id: uuid.UUID, agent_id: uuid.UUID, payload: MemberChange):
        ids = sorted({str(value) for value in payload.user_ids})
        with database_connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            current = role_detail(connection, str(agent_id), str(role_id))
            require_revision(payload.revision, current["members_revision"])
            verify_ids(connection, "users", str(agent_id), ids)
            privileged = connection.execute(
                f"SELECT 1 FROM users WHERE role='super_admin' AND id IN ({','.join('?' for _ in ids)}) LIMIT 1", ids
            ).fetchone()
            if privileged:
                raise HTTPException(409, "超级管理员无需分配业务角色")
            before = connection.total_changes
            if payload.action == "add":
                now = timestamp()
                connection.executemany("INSERT OR IGNORE INTO user_access_roles(user_id,role_id,created_at) VALUES (?,?,?)", [(value, str(role_id), now) for value in ids])
            else:
                connection.executemany("DELETE FROM user_access_roles WHERE user_id=? AND role_id=?", [(value, str(role_id)) for value in ids])
            affected = connection.total_changes - before
            return {"affected": affected, "role": role_detail(connection, str(agent_id), str(role_id))}

    @router.get("/users/{user_id}/roles")
    def assigned_roles(user_id: uuid.UUID, agent_id: uuid.UUID):
        with database_connection() as connection:
            connection.execute("BEGIN")
            return user_roles(connection, str(agent_id), str(user_id))

    @router.put("/users/{user_id}/roles")
    def save_user_roles(user_id: uuid.UUID, agent_id: uuid.UUID, payload: UserRoleChange):
        ids = sorted({str(value) for value in payload.role_ids})
        with database_connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            current = user_roles(connection, str(agent_id), str(user_id))
            if current["is_super_admin"]:
                raise HTTPException(409, "超级管理员无需分配业务角色")
            require_revision(payload.revision, current["revision"])
            verify_ids(connection, "access_roles", str(agent_id), ids)
            old = {item["id"] for item in current["roles"]}
            connection.executemany("DELETE FROM user_access_roles WHERE user_id=? AND role_id=?", [(str(user_id), value) for value in old - set(ids)])
            now = timestamp()
            connection.executemany("INSERT INTO user_access_roles(user_id,role_id,created_at) VALUES (?,?,?)", [(str(user_id), value, now) for value in set(ids) - old])
            return user_roles(connection, str(agent_id), str(user_id))

    @router.get("/preview")
    def preview(agent_id: uuid.UUID, kind: Literal["knowledge_folder", "http_tool"], role_id: uuid.UUID | None = None,
                user_id: uuid.UUID | None = None, q: str = Query("", max_length=100), page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)):
        if (role_id is None) == (user_id is None):
            raise HTTPException(400, "请选择一个角色或用户进行预览")
        with database_connection() as connection:
            connection.execute("BEGIN")
            require_agent(connection, str(agent_id))
            admin = False
            if role_id:
                name = require_role(connection, str(agent_id), str(role_id))["name"]
                permitted_roles = [str(role_id)]
                scope = None
            else:
                user = require_user(connection, str(agent_id), str(user_id))
                name, admin = user["username"], user["role"] == "super_admin"
                scope = user_resource_scope(connection, str(user_id))
                permitted_roles = [row["role_id"] for row in connection.execute(
                    "SELECT ur.role_id FROM user_access_roles ur JOIN access_roles r ON r.id=ur.role_id WHERE ur.user_id=? AND r.agent_id=?", (str(user_id), str(agent_id)))]
            source, parameters = resource_source(kind, str(agent_id), q)
            if not admin:
                source += " AND EXISTS(SELECT 1 FROM role_resource_grants g JOIN access_roles r ON r.id=g.role_id WHERE g.resource_id=x.id AND g.resource_type=? AND r.agent_id=?"
                parameters += [kind, str(agent_id)]
                if role_id:
                    source += " AND g.role_id=?)"
                    parameters.append(str(role_id))
                else:
                    source += " AND EXISTS(SELECT 1 FROM user_access_roles ur WHERE ur.role_id=g.role_id AND ur.user_id=?))"
                    parameters.append(str(user_id))
            fields = "x.id,x.name" + (",x.enabled" if kind == "http_tool" else ",1 AS enabled")
            result = page_result(connection, fields, source, parameters, "lower(x.name),x.id", page, page_size)
            sources = {}
            ids = [item["id"] for item in result["items"]]
            if ids and not admin:
                rows = connection.execute("SELECT g.resource_id,r.id,r.name FROM role_resource_grants g JOIN access_roles r ON r.id=g.role_id "
                    f"WHERE r.agent_id=? AND g.resource_type=? AND g.resource_id IN ({','.join('?' for _ in ids)}) ORDER BY r.name", (str(agent_id), kind, *ids))
                role_set = set(permitted_roles)
                for row in rows:
                    if row["id"] in role_set:
                        sources.setdefault(row["resource_id"], []).append({"id": row["id"], "name": row["name"]})
            for item in result["items"]:
                item["sources"] = sources.get(item["id"], [])
                item["available"] = bool(item["enabled"]) and (admin or role_id is not None or item["id"] in scope[kind])
            return {**result, "subject_name": name, "is_super_admin": admin, "mode": "role" if role_id else "user"}

    return router
