"""Private conversation files; metadata stays with the owning message."""
from contextlib import contextmanager
import io
import logging
from pathlib import Path
import shutil
import uuid

from PIL import Image, ImageOps


CONTENT_TYPES = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
    ".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".txt": "text/plain", ".md": "text/plain",
}


def attachment_path(root: Path, conversation_id: str, attachment_id: str | None = None) -> Path:
    """Only server IDs may select directories; reject symlinks escaping storage."""
    root = root.resolve()
    path = root / str(uuid.UUID(conversation_id))
    if attachment_id is not None:
        path /= str(uuid.UUID(attachment_id))
    if path.resolve() != path or path.is_symlink():
        raise ValueError("附件路径无效。")
    return path


def remove_attachment_files(root: Path, conversation_id: str, attachment_id: str | None = None) -> None:
    path = attachment_path(root, conversation_id, attachment_id)
    if path.exists():
        shutil.rmtree(path)


@contextmanager
def store_chat_attachments(root: Path, conversation_id: str, uploads: list[tuple[str, bytes]]):
    """Roll back newly written files if image processing or message persistence fails."""
    records, created_ids = [], []
    try:
        for filename, content in uploads:
            name = filename.replace("\\", "/").rsplit("/", 1)[-1]
            extension = Path(name).suffix.lower()
            content_type = CONTENT_TYPES[extension]
            attachment_id = str(uuid.uuid4())
            directory = attachment_path(root, conversation_id, attachment_id)
            directory.mkdir(parents=True, exist_ok=False)
            created_ids.append(attachment_id)
            (directory / "original").write_bytes(content)
            record = {"id": attachment_id, "name": name, "size": len(content), "content_type": content_type}
            if content_type.startswith("image/"):
                with Image.open(io.BytesIO(content)) as source:
                    preview = ImageOps.exif_transpose(source)
                    preview.thumbnail((480, 360))
                    preview.convert("RGB").save(directory / "thumbnail.jpg", format="JPEG", quality=85)
            records.append(record)
        yield records
    except Exception:
        for attachment_id in created_ids:
            try:
                remove_attachment_files(root, conversation_id, attachment_id)
            except (OSError, ValueError):
                logging.getLogger(__name__).exception("Failed to roll back chat attachment %s", attachment_id)
        raise


def public_chat_attachments(conversation_id: str, message_id: int, records: list) -> list:
    """Old filename-only records remain readable; never expose a filesystem path."""
    attachments = []
    for record in records:
        if isinstance(record, str):
            attachments.append(record)
            continue
        url = f"/api/conversations/{conversation_id}/messages/{message_id}/attachments/{record['id']}"
        attachments.append({
            **record, "url": url, "download_url": url + "?download=true",
            "thumbnail_url": url + "?thumbnail=true" if record["content_type"].startswith("image/") else None,
        })
    return attachments
