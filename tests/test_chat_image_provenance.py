"""Exercise the real chat/SSE path without a live model, database or embedding service."""
import ast
from copy import deepcopy
from io import BytesIO
import json
from pathlib import Path
import re
import sqlite3
import time
from types import SimpleNamespace
import unittest
from unittest.mock import Mock
from urllib.parse import unquote, urlparse
import uuid

from fastapi import Depends, HTTPException, UploadFile
from starlette.concurrency import run_in_threadpool
from starlette.responses import StreamingResponse


ROOT = Path(__file__).resolve().parents[1]


class ChatImageProvenanceTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.answer = "有，图片中包含一只猫。"
        self.history = []
        self.url = "/api/knowledge/documents/reference/embedded-image/image1.jpeg"
        self.documents = [{
            "source_id": "reference", "source_name": "参考文档.docx",
            "folder_id": "folder", "content": "知识库中的场馆照片。",
            "media_url": "", "media_links": [{"label": "场馆", "url": self.url}],
        }]
        self.prompts, self.images, self.saved, self.queries = [], [], [], []

        class ContentEvent:
            def __init__(self, content):
                self.content = content
                self.reasoning_content = None

        def generate(prompt, **kwargs):
            self.prompts.append(prompt)
            self.images.append(kwargs["images"])
            yield ContentEvent(self.answer)

        def search(query, *args):
            self.queries.append(query)
            return deepcopy(self.documents)

        def save(conversation_id, role, content, *args, **kwargs):
            self.saved.append({"role": role, "content": content, **kwargs})

        def save_chat(conversation_id, message, uploads):
            save(conversation_id, "user", message["content"])
            return 1, []

        self.contextualize = Mock(side_effect=lambda query, history: "历史主题：" + query)
        self.namespace = dict(
            Depends=Depends, require_current_user=lambda: None,
            HTTPException=HTTPException, StreamingResponse=StreamingResponse,
            Path=Path, re=re, json=json, uuid=uuid, sqlite3=sqlite3, time=time,
            unquote=unquote, urlparse=urlparse, run_in_threadpool=run_in_threadpool,
            MAX_ATTACHMENT_COUNT=5, MAX_FILE_BYTES=10_000_000,
            MAX_TOTAL_IMAGE_BYTES=20_000_000, MAX_TOTAL_ATTACHMENT_CHARS=100_000,
            MAX_HISTORY_MESSAGES=20, MAX_CONVERSATION_CHARS=100_000,
            ALLOWED_IMAGE_MIME_TYPES={".jpeg": "image/jpeg"}, SUPER_ADMIN_ROLE="super_admin",
            KNOWLEDGE_ACCESS_DENIED_MESSAGE="denied",
            authorized_agent_id=lambda user, agent_id: agent_id,
            get_agent_row=lambda *args, **kwargs: {},
            get_agent_resource_scope=lambda agent_id: {"knowledge_folder": {"folder"}, "http_tool": set()},
            build_image_attachment=lambda filename, content: "uploaded-image",
            build_agent=lambda *args, **kwargs: SimpleNamespace(run=generate),
            create_conversation=lambda *args: None,
            load_messages=lambda *args, **kwargs: deepcopy(self.history),
            ensure_conversation_exists=lambda *args, **kwargs: None,
            save_message=save, save_chat_message=save_chat, record_agent_call=Mock(),
            contextualize_knowledge_query=self.contextualize,
            search_knowledge_with_log=search,
            authorized_knowledge_image_aliases=lambda *args: {"image1.jpeg": self.url},
            RunContentEvent=ContentEvent, RunErrorEvent=type("RunErrorEvent", (), {}),
            RunCancelledEvent=type("RunCancelledEvent", (), {}),
        )
        names = {"chat", "markdown_image", "knowledge_image_aliases", "normalize_knowledge_image_markdown"}
        tree = ast.parse((ROOT / "app.py").read_text(encoding="utf-8-sig"))
        functions = [node for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name in names]
        for node in functions:
            node.decorator_list = []
        module = ast.Module(body=[ast.ImportFrom(module="__future__", names=[ast.alias(name="annotations")], level=0), *functions], type_ignores=[])
        exec(compile(ast.fix_missing_locations(module), str(ROOT / "app.py"), "exec"), self.namespace)

    async def ask(self, message, *, upload=False, use_knowledge=True):
        files = [UploadFile(filename="upload.jpeg", file=BytesIO(b"image-fixture"))] if upload else []
        response = await self.namespace["chat"](
            message=message, agent_id="agent", conversation_id=None, files=files,
            use_knowledge=use_knowledge, deep_thinking=False,
            user={"id": "admin", "role": "super_admin"},
        )
        stream = "".join([chunk async for chunk in response.body_iterator])
        self.assertIn("event: done", stream)
        self.assertNotIn("event: error", stream)
        content = ""
        for event in stream.split("\n\n"):
            if event.startswith("event: delta\n"):
                content += json.loads(event.split("data: ", 1)[1])["content"]
            elif event.startswith("event: replace\n"):
                content = json.loads(event.split("data: ", 1)[1])["content"]
        self.assertEqual(content, self.saved[-1]["content"])
        return content

    async def test_uploaded_image_does_not_append_retrieved_document_images(self):
        self.history = [{"role": "user", "content": "场馆有什么照片？"}]
        content = await self.ask("这张图片有什么内容？", upload=True)
        self.assertEqual(content, self.answer)
        self.assertNotIn(self.url, content)
        self.contextualize.assert_not_called()
        self.assertEqual(self.queries, ["这张图片有什么内容？"])
        self.assertEqual(self.images, [["uploaded-image"]])
        self.assertIn("本轮随消息附带的图片是用户上传的分析对象", self.prompts[0])

    async def test_text_image_question_does_not_append_unselected_candidates(self):
        content = await self.ask("有没有场馆图片？")
        self.assertEqual(content, self.answer)
        self.contextualize.assert_called_once()

    async def test_selected_knowledge_image_is_normalized_without_extra_images(self):
        self.documents[0]["media_links"].append({"label": "无关图片", "url": self.url.replace("image1", "image2")})
        self.answer = "有，这是一张场馆照片：\n![场馆](image1.jpeg)"
        content = await self.ask("有没有场馆图片？")
        self.assertIn(f"![场馆]({self.url})", content)
        self.assertNotIn("image2", content)

    async def test_upload_can_still_explicitly_compare_with_knowledge_image(self):
        self.answer = f"上传图片和场馆参考图不同。\n![参考图]({self.url})"
        content = await self.ask("请把上传照片与知识库的场馆图片对比。", upload=True)
        self.assertEqual(content, self.answer)
        self.assertIn(self.url, self.prompts[0])

    async def test_disabled_retrieval_does_not_restore_history_gallery(self):
        self.history = [{"role": "assistant", "content": f"![场馆]({self.url})", "knowledge_sources": ["reference"]}]
        content = await self.ask("描述这张图片", upload=True, use_knowledge=False)
        self.assertEqual(content, self.answer)
        self.assertEqual(self.queries, [])

    async def test_saved_image_metadata_is_not_resent_to_model(self):
        self.history = [{"role": "user", "content": "分析图片", "attachments": [{"name": "upload.jpeg", "url": self.url}]}]
        await self.ask("继续", use_knowledge=False)
        self.assertEqual(self.images, [None])
        self.assertNotIn(self.url, self.prompts[0])


if __name__ == "__main__":
    unittest.main()
