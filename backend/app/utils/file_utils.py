"""File handling utilities with upload validation and path containment."""
import logging
import re
import uuid
import zipfile
from pathlib import Path
from typing import Optional, Tuple
from fastapi import UploadFile

from ..config import get_settings

settings = get_settings()
logger = logging.getLogger(__name__)
ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".zip"}
DOCUMENT_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png"}

_CHUNK_SIZE = 64 * 1024
_MAX_ZIP_ENTRIES = 50
_MAX_ZIP_UNCOMPRESSED = settings.MAX_FILE_SIZE * 5
_MAX_ZIP_RATIO = 100
_SAFE_SEGMENT = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

_MAGIC_SIGNATURES = {
    ".pdf": (b"%PDF-",),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".zip": (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08"),
}


def get_student_name_from_filename(filename: str) -> str:
    """
    Extract student name from filename.
    Examples: CS101_Aman.pdf -> Aman, Math_John_Doe.pdf -> John Doe
    """
    name = Path(filename).stem
    parts = re.split(r"[_\-\s]+", name)
    name_parts = [p for p in parts if not p.isdigit() and len(p) > 1]
    if name_parts:
        return " ".join(name_parts[:3])  # Max 3 parts for name
    return name.replace("_", " ").replace("-", " ")


def sanitize_filename(filename: str) -> str:
    """Sanitize filename for storage."""
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        ext = ""
    safe_name = re.sub(r"[^\w\s\-.]", "", Path(filename or "file").stem)[:50].strip(" .")
    if not safe_name:
        safe_name = "file"
    return f"{safe_name}_{uuid.uuid4().hex[:8]}{ext}"


def _upload_root() -> Path:
    return Path(settings.UPLOAD_DIR).resolve()


def _contained_path(base_path: str, subdir: str, filename: str) -> Path:
    """Resolve a storage path and guarantee it stays inside the upload root."""
    root = _upload_root()
    parts = [base_path]
    if subdir:
        parts.extend(subdir.replace("\\", "/").split("/"))
    parts.append(filename)
    destination = (root.joinpath(*parts)).resolve()
    if not destination.is_relative_to(root):
        raise ValueError("Invalid upload path")
    return destination


def ensure_upload_dir(base_path: str, subdir: str = "") -> Path:
    """Ensure upload directory exists, rejecting path traversal segments."""
    root = _upload_root()
    segments = [base_path]
    if subdir:
        segments.extend(subdir.replace("\\", "/").split("/"))
    for segment in segments:
        if not _SAFE_SEGMENT.fullmatch(segment) or segment in {".", ".."}:
            raise ValueError("Invalid upload path")
    upload_dir = _contained_path(base_path, subdir, "placeholder").parent
    upload_dir.mkdir(parents=True, exist_ok=True)
    return upload_dir


def has_allowed_magic_bytes(content: bytes, ext: str) -> bool:
    """Validate the leading bytes against the expected file signature."""
    signatures = _MAGIC_SIGNATURES.get(ext)
    if not signatures:
        return False
    return any(content.startswith(sig) for sig in signatures)


async def save_upload_file(
    file: UploadFile,
    base_path: str,
    subdir: str = "",
    custom_name: Optional[str] = None
) -> Tuple[str, str]:
    """
    Validate and save an uploaded file. Returns (file_path, original_filename).

    Size is enforced while streaming in chunks; content is verified by magic
    bytes rather than the client-supplied Content-Type. Partial files are
    removed on any validation or write failure.
    """
    original_name = Path(file.filename or "file").name
    ext = Path(original_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError("Invalid file type")

    upload_dir = ensure_upload_dir(base_path, subdir)
    filename = custom_name or sanitize_filename(original_name)
    file_path = _contained_path(base_path, subdir, filename)
    if file_path.parent != upload_dir or file_path.name != filename:
        raise ValueError("Invalid upload path")

    written = 0
    try:
        with open(file_path, "wb") as f:
            while True:
                chunk = await file.read(_CHUNK_SIZE)
                if not chunk:
                    break
                written += len(chunk)
                if written > settings.MAX_FILE_SIZE:
                    raise ValueError("File too large")
                f.write(chunk)

        if written == 0:
            raise ValueError("Empty file")

        with open(file_path, "rb") as f:
            header = f.read(8)
        if not has_allowed_magic_bytes(header, ext):
            raise ValueError("File content does not match its extension")

        return str(file_path), original_name
    except Exception:
        try:
            file_path.unlink(missing_ok=True)
        except OSError:
            logger.warning("Failed to clean up rejected upload")
        raise
    finally:
        await file.close()


def extract_zip(zip_path: str, extract_to: str) -> list[str]:
    """Extract a validated ZIP archive safely, with ZIP-slip and size limits."""
    root = Path(extract_to).resolve()
    root.mkdir(parents=True, exist_ok=True)
    extracted: list[str] = []
    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            infos = zf.infolist()
            if len(infos) > _MAX_ZIP_ENTRIES:
                raise ValueError("Too many files in archive")
            total_uncompressed = sum(info.file_size for info in infos)
            if total_uncompressed > _MAX_ZIP_UNCOMPRESSED:
                raise ValueError("Archive too large")

            for info in infos:
                member = info.filename.replace("\\", "/")
                if member.startswith("__MACOSX") or member.endswith("/"):
                    continue
                if Path(member).is_absolute() or ".." in Path(member).parts:
                    raise ValueError("Unsafe path in archive")
                # Reject symlinks stored in ZIP external attributes.
                if (info.external_attr >> 16) & 0o170000 == 0o120000:
                    raise ValueError("Symlinks are not allowed in archives")

                ext = Path(member).suffix.lower()
                if ext not in DOCUMENT_EXTENSIONS:
                    continue
                if info.compress_size and info.file_size / info.compress_size > _MAX_ZIP_RATIO:
                    raise ValueError("Suspicious compression ratio in archive")

                with zf.open(info, "r") as src:
                    header = src.read(8)
                if not has_allowed_magic_bytes(header, ext):
                    raise ValueError("Archive member content does not match its extension")

                target = (root / sanitize_filename(member)).resolve()
                if not target.is_relative_to(root):
                    raise ValueError("Unsafe path in archive")
                with zf.open(info, "r") as src, open(target, "wb") as dst:
                    while True:
                        chunk = src.read(_CHUNK_SIZE)
                        if not chunk:
                            break
                        dst.write(chunk)
                extracted.append(str(target))
        return extracted
    except Exception:
        for path in extracted:
            try:
                Path(path).unlink(missing_ok=True)
            except OSError:
                pass
        raise
