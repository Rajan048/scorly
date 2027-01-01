"""Tests for the authenticated internal question-paper extraction endpoint."""
import asyncio
import base64

from httpx import ASGITransport, AsyncClient

from app.api.routes import internal_question_extraction as route
from app.main import app

STRONG_SECRET = "a-very-strong-internal-service-secret-32chars"
HEADERS = {"X-Internal-Service-Secret": STRONG_SECRET}
PDF_BYTES = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"


def _request(payload=None, headers=None):
    async def run():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
            return await client.post(
                "/api/internal/question-paper/extract",
                json=payload if payload is not None else {
                    "file_base64": base64.b64encode(PDF_BYTES).decode("ascii"),
                    "format": "pdf",
                    "include_reference_answers": True,
                },
                headers=headers if headers is not None else HEADERS,
            )

    return asyncio.run(run())


def _patch_extraction(monkeypatch, raw_text="1. What is inertia? [10]\n2. Define momentum [10]", questions=None):
    calls = {"text": [], "answers": []}

    async def fake_extract_text(path):
        calls["text"].append(path)
        return raw_text

    async def fake_extract_questions(text):
        return questions if questions is not None else {
            "questions": [
                {"question": "What is inertia?", "marks": 10},
                {"question": "Define momentum", "marks": 10},
                {"question": "Invalid item", "marks": "not-a-number"},
            ]
        }

    async def fake_reference_answer(text):
        calls["answers"].append(text)
        return "Reference answer"

    monkeypatch.setattr(route, "extract_text_from_file_async", fake_extract_text)
    monkeypatch.setattr(route, "extract_questions_from_text", fake_extract_questions)
    monkeypatch.setattr(route, "generate_reference_answer", fake_reference_answer)
    return calls


def test_internal_extraction_fails_closed_without_configured_secret(monkeypatch):
    _patch_extraction(monkeypatch)
    monkeypatch.delenv("INTERNAL_SERVICE_SECRET", raising=False)
    response = _request()
    assert response.status_code == 503
    assert "authentication is not configured" in response.json()["detail"].lower()


def test_internal_extraction_rejects_missing_and_wrong_secret(monkeypatch):
    _patch_extraction(monkeypatch)
    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", STRONG_SECRET)
    assert _request(headers={}).status_code == 401
    assert _request(headers={"X-Internal-Service-Secret": "wrong-secret"}).status_code == 401


def test_internal_extraction_validates_pdf_payload_and_magic_bytes(monkeypatch):
    _patch_extraction(monkeypatch)
    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", STRONG_SECRET)

    bad_payloads = [
        {"file_base64": "!!!not-base64!!!", "format": "pdf"},
        {"file_base64": "", "format": "pdf"},
        {"file_base64": base64.b64encode(b"not a pdf").decode("ascii"), "format": "pdf"},
        {"file_base64": base64.b64encode(PDF_BYTES).decode("ascii"), "format": "png"},
        {"file_base64": base64.b64encode(PDF_BYTES).decode("ascii"), "format": "pdf", "extra": True},
    ]
    for payload in bad_payloads:
        response = _request(payload=payload)
        assert response.status_code in (400, 422)


def test_internal_extraction_returns_valid_questions_and_skips_invalid_items(monkeypatch):
    calls = _patch_extraction(monkeypatch)
    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", STRONG_SECRET)

    response = _request()
    assert response.status_code == 200
    body = response.json()
    assert body["raw_question_count"] == 3
    assert len(body["questions"]) == 2
    assert [q["order"] for q in body["questions"]] == [1, 2]
    assert [q["marks"] for q in body["questions"]] == [10.0, 10.0]
    assert all(q["expected_answer"] == "Reference answer" for q in body["questions"])
    assert len(calls["answers"]) == 2


def test_internal_extraction_omits_reference_answers_when_disabled(monkeypatch):
    calls = _patch_extraction(monkeypatch)
    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", STRONG_SECRET)

    response = _request(payload={
        "file_base64": base64.b64encode(PDF_BYTES).decode("ascii"),
        "format": "pdf",
        "include_reference_answers": False,
    })
    assert response.status_code == 200
    assert all(q["expected_answer"] is None for q in response.json()["questions"])
    assert calls["answers"] == []


def test_internal_extraction_rejects_empty_text_and_no_valid_questions(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", STRONG_SECRET)
    _patch_extraction(monkeypatch, raw_text="   ")
    assert _request().status_code == 422

    _patch_extraction(monkeypatch, questions={"questions": [{"question": "", "marks": 5}]})
    response = _request()
    assert response.status_code == 422
    assert "no valid questions" in response.json()["detail"].lower()
