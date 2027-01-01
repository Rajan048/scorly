"""Authenticated internal question-paper extraction endpoint for Node.js orchestration."""
import logging
import os
import tempfile
from typing import List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.config import get_settings
from app.core.internal_auth import verify_internal_secret as _verify_internal_secret
from app.services.question_extraction_service import extract_questions_from_text
from app.services.reference_answer_service import generate_reference_answer
from app.utils.file_utils import has_allowed_magic_bytes
from app.utils.pdf_extractor import extract_text_from_file_async

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/internal", tags=["Internal Question Extraction"])

ALLOWED_FORMATS = {"pdf"}
_MAX_QUESTIONS = 200


class InternalQuestionPaperExtractRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_base64: str = Field(..., min_length=1)
    format: str = Field(..., min_length=3, max_length=8)
    include_reference_answers: bool = False


class ExtractedQuestion(BaseModel):
    text: str
    marks: float
    expected_answer: Optional[str] = None
    order: int


class InternalQuestionPaperExtractResponse(BaseModel):
    questions: List[ExtractedQuestion]
    raw_question_count: int


@router.post("/question-paper/extract", response_model=InternalQuestionPaperExtractResponse)
async def internal_extract_question_paper(
    payload: InternalQuestionPaperExtractRequest,
    x_internal_service_secret: Optional[str] = Header(default=None, alias="X-Internal-Service-Secret"),
):
    """Extract and validate questions from an uploaded question-paper PDF for Node.js."""
    settings = get_settings()
    _verify_internal_secret(x_internal_service_secret, settings.INTERNAL_SERVICE_SECRET)

    doc_format = payload.format.strip().lower()
    if doc_format not in ALLOWED_FORMATS:
        raise HTTPException(status_code=400, detail="Unsupported document format")

    import base64
    import binascii

    try:
        raw_bytes = base64.b64decode(payload.file_base64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="Invalid base64 document payload")

    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded document is empty")
    if len(raw_bytes) > settings.MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="Document exceeds maximum allowed size")
    if not has_allowed_magic_bytes(raw_bytes[:8], f".{doc_format}"):
        raise HTTPException(status_code=400, detail="Document content does not match declared format")

    tmp_path = ""
    try:
        with tempfile.NamedTemporaryFile(suffix=f".{doc_format}", delete=False) as tmp:
            tmp.write(raw_bytes)
            tmp_path = tmp.name

        raw_text = await extract_text_from_file_async(tmp_path)
        if not raw_text or not raw_text.strip():
            raise HTTPException(status_code=422, detail="Could not extract text from document")

        extracted = await extract_questions_from_text(raw_text)
        raw_questions = extracted.get("questions") if isinstance(extracted, dict) else None
        if not isinstance(raw_questions, list):
            raise HTTPException(status_code=422, detail="AI extraction returned an invalid question list")

        valid_questions: list[ExtractedQuestion] = []
        errors: list[str] = []
        for index, item in enumerate(raw_questions, start=1):
            if not isinstance(item, dict):
                errors.append(f"Question {index}: invalid item")
                continue
            text = str(item.get("question") or item.get("text") or "").strip()
            if not text:
                errors.append(f"Question {index}: missing text")
                continue
            marks_raw = item.get("marks", 0)
            try:
                marks = round(float(marks_raw), 2)
            except (TypeError, ValueError):
                errors.append(f"Question {index}: invalid marks")
                continue
            if not (marks > 0 and marks <= 100000):
                errors.append(f"Question {index}: marks must be greater than 0")
                continue
            expected_answer = None
            if payload.include_reference_answers:
                try:
                    expected_answer = (await generate_reference_answer(text)).strip() or None
                except Exception:
                    expected_answer = None
            valid_questions.append(
                ExtractedQuestion(text=text[:20000], marks=marks, expected_answer=expected_answer, order=len(valid_questions) + 1)
            )
            if len(valid_questions) > _MAX_QUESTIONS:
                raise HTTPException(status_code=422, detail="Extracted question count exceeds supported limit")

        if not valid_questions:
            detail = "No valid questions could be extracted from the document"
            if errors:
                detail = f"{detail}: {errors[0]}"
            raise HTTPException(status_code=422, detail=detail)

        return InternalQuestionPaperExtractResponse(questions=valid_questions, raw_question_count=len(raw_questions))
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception:
        logger.exception("Internal question-paper extraction failed")
        raise HTTPException(status_code=500, detail="Failed to extract question paper")
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                logger.warning("Failed to remove temporary question-paper extraction file")
