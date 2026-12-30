"""Authenticated internal evaluation endpoint for Node.js orchestration."""
import hmac
import ipaddress
import logging
import os
import socket
import ssl
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from typing import Dict, List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.config import get_settings
from app.services.evaluation_service import evaluate_answer
from app.services.student_answer_parser import extract_student_answers_ai
from app.utils.file_utils import has_allowed_magic_bytes
from app.utils.pdf_extractor import extract_text_from_file_async

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/internal", tags=["Internal Evaluation"])

ALLOWED_FORMATS = {"pdf", "jpg", "png"}
_DOWNLOAD_TIMEOUT_SECONDS = 30
_CHUNK_SIZE = 64 * 1024


class InternalQuestionInput(BaseModel):
    id: str = Field(..., min_length=1, max_length=128)
    order: int = Field(..., ge=1, le=10000)
    text: str = Field(..., min_length=1, max_length=20000)
    marks: float = Field(..., gt=0, le=100000)
    expected_answer: Optional[str] = Field(default=None, max_length=20000)


class InternalEvaluateRequest(BaseModel):
    document_url: str = Field(..., min_length=1, max_length=2048)
    format: str = Field(..., min_length=3, max_length=8)
    questions: List[InternalQuestionInput] = Field(..., min_length=1, max_length=500)


class InternalEvaluateResponse(BaseModel):
    answers: Dict[str, str]
    similarity_scores: Dict[str, float]
    marks: Dict[str, float]
    total_marks: float


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Unsafe redirect rejected")


def _validate_ssrf_url(document_url: str, allowed_host: str) -> str:
    """Validate that document_url is HTTPS on the configured Cloudinary host with public DNS IPs."""
    parsed = urllib.parse.urlparse(document_url)
    if parsed.scheme.lower() != "https":
        raise HTTPException(status_code=400, detail="Only HTTPS document URLs are allowed")
    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="Credentials in document URL are not allowed")

    hostname = (parsed.hostname or "").strip().lower()
    expected_host = allowed_host.strip().lower()
    if not hostname or not expected_host or hostname != expected_host:
        raise HTTPException(status_code=400, detail="Document host is not permitted")

    if parsed.port not in (None, 443):
        raise HTTPException(status_code=400, detail="Document URL port is not permitted")

    try:
        ipaddress.ip_address(hostname)
        raise HTTPException(status_code=400, detail="Direct IP document URLs are not permitted")
    except ValueError:
        pass

    try:
        addr_info = socket.getaddrinfo(hostname, 443, type=socket.SOCK_STREAM)
    except OSError:
        raise HTTPException(status_code=400, detail="Unable to resolve permitted document host")

    if not addr_info:
        raise HTTPException(status_code=400, detail="Unable to resolve permitted document host")

    for entry in addr_info:
        ip_str = entry[4][0]
        ip_obj = ipaddress.ip_address(ip_str)
        if (
            not ip_obj.is_global
            or ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise HTTPException(status_code=400, detail="Resolved document host IP is not permitted")

    return document_url


def _download_document_to_temp(document_url: str, doc_format: str, max_bytes: int) -> str:
    """Download validated Cloudinary document into a temporary file with redirects disabled."""
    ext = f".{doc_format}"
    opener = urllib.request.build_opener(
        _NoRedirectHandler(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()),
    )
    req = urllib.request.Request(document_url, method="GET")

    tmp = tempfile.NamedTemporaryFile(suffix=ext, delete=False)
    tmp_path = tmp.name
    written = 0
    try:
        with opener.open(req, timeout=_DOWNLOAD_TIMEOUT_SECONDS) as resp:
            if getattr(resp, "status", 200) != 200:
                raise HTTPException(status_code=502, detail="Failed to fetch signed document")
            while True:
                chunk = resp.read(_CHUNK_SIZE)
                if not chunk:
                    break
                written += len(chunk)
                if written > max_bytes:
                    raise HTTPException(status_code=413, detail="Document exceeds maximum allowed size")
                tmp.write(chunk)
        tmp.close()

        if written == 0:
            raise HTTPException(status_code=400, detail="Downloaded document is empty")

        with open(tmp_path, "rb") as f:
            header = f.read(8)
        if not has_allowed_magic_bytes(header, ext):
            raise HTTPException(status_code=400, detail="Document content does not match declared format")

        return tmp_path
    except HTTPException:
        tmp.close()
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise
    except Exception:
        tmp.close()
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise HTTPException(status_code=502, detail="Failed to fetch signed document")


def _verify_internal_secret(provided_secret: Optional[str], configured_secret: str) -> None:
    if not configured_secret or len(configured_secret.strip()) < 32:
        raise HTTPException(status_code=503, detail="Internal evaluation authentication is not configured")
    if not provided_secret or not hmac.compare_digest(provided_secret, configured_secret):
        raise HTTPException(status_code=401, detail="Invalid internal service credentials")


@router.post("/evaluate", response_model=InternalEvaluateResponse)
async def internal_evaluate(
    payload: InternalEvaluateRequest,
    x_internal_service_secret: Optional[str] = Header(default=None, alias="X-Internal-Service-Secret"),
):
    """Run existing OCR, answer extraction, and grading pipeline for Node.js."""
    settings = get_settings()
    _verify_internal_secret(x_internal_service_secret, settings.INTERNAL_SERVICE_SECRET)

    doc_format = payload.format.strip().lower()
    if doc_format not in ALLOWED_FORMATS:
        raise HTTPException(status_code=400, detail="Unsupported document format")

    validated_url = _validate_ssrf_url(payload.document_url, settings.CLOUDINARY_DOWNLOAD_HOST)
    tmp_path = _download_document_to_temp(validated_url, doc_format, settings.MAX_FILE_SIZE)

    try:
        raw_text = await extract_text_from_file_async(tmp_path)
        if not raw_text or not raw_text.strip():
            raise HTTPException(status_code=422, detail="Could not extract text from document")

        ordered_questions = sorted(payload.questions, key=lambda q: q.order)
        questions_for_ai = [{"num": idx + 1, "text": q.text} for idx, q in enumerate(ordered_questions)]
        parsed_answers = await extract_student_answers_ai(raw_text, questions_for_ai)

        answers_out: Dict[str, str] = {}
        similarity_out: Dict[str, float] = {}
        marks_out: Dict[str, float] = {}
        total_marks = 0.0

        for idx, q in enumerate(ordered_questions):
            s_ans = str(parsed_answers.get(str(idx + 1), "") or "")
            sim, q_mark = evaluate_answer(s_ans, q.expected_answer or "", q.marks)
            answers_out[q.id] = s_ans
            similarity_out[q.id] = round(float(sim), 4)
            marks_out[q.id] = round(float(q_mark), 2)
            total_marks += marks_out[q.id]

        return InternalEvaluateResponse(
            answers=answers_out,
            similarity_scores=similarity_out,
            marks=marks_out,
            total_marks=round(total_marks, 2),
        )
    finally:
        if os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                logger.warning("Failed to remove temporary evaluation file")
