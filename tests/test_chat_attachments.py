"""Exercise attachment persistence and private serving against an isolated SQLite database."""
import ast
import asyncio
from io import BytesIO
import json
from pathlib import Path
import sqlite3
import time
import unittest
import uuid
from typing import Any
from unittest.mock import Mock

from fastapi import Depends, Header, HTTPException, Query
from starlette.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from fastapi.testclient import TestClient
from PIL import Image

from chat_attachments import attachment_path, public_chat_attachments, remove_attachment_files, store_chat_attachments
from tests.rbac_fixture import Fixture, ROOT, timestamp


class ChatAttachmentTest(unittest.TestCase):
    def setUp(self):
        self.fixture = Fixture()
        self.addCleanup(self.fixture.close)
        self.root = Path(self.fixture.directory.name) / "chat-attachments"
        self.agent = self.fixture.ids["agent"]

        def current_user(identity: str = Header("user0", alias="X-Test-Identity")):
            if identity == "anonymous":
                raise HTTPException(401, "Not authenticated")
            return {
                "id": self.fixture.ids[identity],
                "role": "super_admin" if identity == "admin" else "user",
                "agent_id": self.fixture.ids["other_agent"] if identity == "outsider" else self.agent,
            }

        self.namespace = dict(
            app=self.fixture.app, Path=Path, uuid=uuid, json=json, Any=Any,
            Depends=Depends, Query=Query, HTTPException=HTTPException, Response=Response, FileResponse=FileResponse,
            require_current_user=current_user, database_connection=self.fixture.connect, utc_timestamp=timestamp,
            CHAT_ATTACHMENTS_DIR=self.root, SUPER_ADMIN_ROLE="super_admin", MIN_DUPLICATE_ASSISTANT_CHARS=40,
            attachment_path=attachment_path, public_chat_attachments=public_chat_attachments,
            remove_attachment_files=remove_attachment_files, store_chat_attachments=store_chat_attachments,
            authorized_knowledge_image_aliases=lambda sources, user: {},
            normalize_knowledge_image_markdown=lambda content, aliases: content,
            time=time, run_in_threadpool=run_in_threadpool, WORKFLOW_MAX_INPUT_CHARS=12000,
            MAX_ATTACHMENT_COUNT=5, record_agent_call=Mock(),
            get_agent_row=Mock(return_value={}),
            get_agent_resource_scope=Mock(return_value={"knowledge_folder": set(), "http_tool": set()}),
            get_user_resource_scope=Mock(return_value={"knowledge_folder": set(), "http_tool": set()}),
            build_agent=Mock(side_effect=AssertionError("Unexpected model access")),
            run_workflow_execution=Mock(return_value={"workflow_name": "fixture", "steps": [], "output": "ok", "knowledge_sources": []}),
        )
        names = {
            "normalize_agent_id", "authorized_agent_id", "create_conversation", "ensure_conversation_exists", "load_messages",
            "normalize_repeated_assistant_content", "save_message", "save_chat_message", "conversation_detail", "delete_conversation", "chat_attachment",
            "conversations", "chat", "execute_workflow",
        }
        tree = ast.parse((ROOT / "app.py").read_text(encoding="utf-8-sig"))
        functions = [node for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name in names]
        for node in functions:
            if node.name == "chat":
                node.decorator_list = []
        module = ast.Module(body=[ast.ImportFrom(module="__future__", names=[ast.alias(name="annotations")], level=0), *functions], type_ignores=[])
        exec(compile(ast.fix_missing_locations(module), str(ROOT / "app.py"), "exec"), self.namespace)
        self.conversation = self.namespace["create_conversation"](self.fixture.ids["user0"], self.agent)
        self.detail_url = f"/api/conversations/{self.conversation}?agent_id={self.agent}"
        self.client = TestClient(self.fixture.app)
        self.addCleanup(self.client.close)

    def test_preview_download_reload_and_delete(self):
        original = BytesIO()
        Image.new("RGB", (960, 720), "blue").save(original, format="PNG")
        self.namespace["save_message"](self.conversation, "user", "旧记录", ["旧文件.png"])
        message_id, sent = self.namespace["save_chat_message"](
            self.conversation, {"content": "新记录", "attachment_text": "附件文字"},
            [("场馆.png", original.getvalue()), ("记录.md", "<script>plain text</script>".encode("utf-8"))],
        )
        messages = self.client.get(self.detail_url).json()["messages"]
        self.assertEqual(messages[0]["attachments"], ["旧文件.png"])
        self.assertEqual(messages[-1]["id"], message_id)
        self.assertEqual(messages[-1]["attachments"], sent)
        image, document = sent
        thumbnail = self.client.get(image["thumbnail_url"])
        self.assertEqual(thumbnail.headers["content-type"], "image/jpeg")
        with Image.open(BytesIO(thumbnail.content)) as preview:
            self.assertEqual(preview.size, (480, 360))
        download = self.client.get(image["download_url"])
        self.assertEqual(download.content, original.getvalue())
        self.assertIn("attachment; filename*=", download.headers["content-disposition"])
        self.assertEqual(download.headers["cache-control"], "private, no-store")
        text = self.client.get(document["url"])
        self.assertTrue(text.headers["content-type"].startswith("text/plain"))
        self.assertEqual(text.text, "<script>plain text</script>")
        for identity, expected in [("anonymous", 401), ("user1", 404), ("outsider", 404), ("admin", 404)]:
            self.assertEqual(self.client.get(image["url"], headers={"X-Test-Identity": identity}).status_code, expected)
        wrong_message = image["url"].replace(f"/messages/{message_id}/", "/messages/1/")
        self.assertEqual(self.client.get(wrong_message).status_code, 404)
        self.assertEqual(self.client.delete(self.detail_url).status_code, 200)
        self.assertFalse((self.root / self.conversation).exists())
        self.assertEqual(self.client.get(image["url"]).status_code, 404)

    def test_failed_message_save_rolls_back_uploaded_file(self):
        nonexistent_conversation = str(uuid.uuid4())
        with self.assertRaises(sqlite3.IntegrityError):
            self.namespace["save_chat_message"](
                nonexistent_conversation, {"content": "失效会话", "attachment_text": "正文"}, [("记录.txt", b"text")],
            )
        self.assertFalse(any((self.root / nonexistent_conversation).iterdir()))

    def test_all_chat_routes_are_owner_scoped_including_admin(self):
        owned = {"user0": self.conversation}
        attachment_urls = {}
        for identity in ("user0", "user1", "admin"):
            if identity not in owned:
                owned[identity] = self.namespace["create_conversation"](self.fixture.ids[identity], self.agent)
            _, files = self.namespace["save_chat_message"](
                owned[identity], {"content": identity, "attachment_text": "private"}, [("private.txt", identity.encode())],
            )
            attachment_urls[identity] = files[0]["download_url"]
        other_agent_conversation = self.namespace["create_conversation"](self.fixture.ids["admin"], self.fixture.ids["other_agent"])
        workflow_id = str(uuid.uuid4())
        with self.fixture.connect() as connection:
            connection.execute(
                "INSERT INTO workflows(id,agent_id,name,status,created_at,updated_at) VALUES (?,?,?,'published',?,?)",
                (workflow_id, self.agent, "fixture", timestamp(), timestamp()),
            )
        for viewer in owned:
            headers = {"X-Test-Identity": viewer}
            response = self.client.get(f"/api/conversations?agent_id={self.agent}", headers=headers)
            self.assertEqual([item["id"] for item in response.json()], [owned[viewer]])
            for owner, conversation_id in owned.items():
                url = f"/api/conversations/{conversation_id}?agent_id={self.agent}"
                expected = 200 if owner == viewer else 404
                self.assertEqual(self.client.get(url, headers=headers).status_code, expected)
                self.assertEqual(self.client.get(attachment_urls[owner], headers=headers).status_code, expected)
                if owner == viewer:
                    continue
                self.assertEqual(self.client.delete(url, headers=headers).status_code, 404)
                self.assertEqual(self.client.post(
                    f"/api/workflows/{workflow_id}/run", headers=headers,
                    json={"input": "hello", "conversation_id": conversation_id},
                ).status_code, 404)
                with self.assertRaises(HTTPException) as failure:
                    asyncio.run(self.namespace["chat"](
                        message="hello", agent_id=self.agent, conversation_id=conversation_id,
                        files=[], use_knowledge=False, deep_thinking=False,
                        user={"id": self.fixture.ids[viewer], "role": "super_admin" if viewer == "admin" else "user", "agent_id": self.agent},
                    ))
                self.assertEqual(failure.exception.status_code, 404)
        self.namespace["build_agent"].assert_not_called()
        self.namespace["run_workflow_execution"].assert_not_called()
        self.assertEqual(self.client.get(
            f"/api/conversations/{other_agent_conversation}?agent_id={self.agent}", headers={"X-Test-Identity": "admin"},
        ).status_code, 404)
        for owner, conversation_id in owned.items():
            headers = {"X-Test-Identity": owner}
            self.assertEqual(self.client.post(
                f"/api/workflows/{workflow_id}/run", headers=headers,
                json={"input": "hello", "conversation_id": conversation_id},
            ).status_code, 200)
            self.assertEqual(self.client.delete(f"/api/conversations/{conversation_id}?agent_id={self.agent}", headers=headers).status_code, 200)
            self.assertFalse((self.root / conversation_id).exists())


if __name__ == "__main__":
    unittest.main()
