"""Phase 0 security regression tests.

All DB-backed tests use the isolated ephemeral database provided by conftest.
"""
import asyncio
import io
import zipfile
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi import UploadFile
from passlib.hash import pbkdf2_sha256
from starlette.datastructures import Headers

from app.config import get_settings
from app.core.email_service import (
    MAX_OTP_ATTEMPTS,
    MAX_OTP_RESENDS,
    create_otp_record,
    hash_otp,
    verify_otp,
)
from app.core.rate_limit import limiter
from app.core.security import (
    create_access_token,
    decode_token,
    get_password_hash,
    verify_password,
)
from app.models.evaluation import EvaluationResult
from app.models.question_paper import Question, QuestionPaper
from app.models.teacher import Teacher
from app.models.user import OTPVerification, User
from app.utils.file_utils import extract_zip, save_upload_file


def auth_header(user_id, role="teacher"):
    token = create_access_token({"sub": str(user_id), "email": "test@example.com", "role": role})
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------------------
# Password hashing & verification
# ---------------------------------------------------------------------------

def test_bcrypt_and_pbkdf2_verification_and_plaintext_rejection():
    password = "StrongPassword123!"
    bcrypt_hash = get_password_hash(password)
    assert bcrypt_hash.startswith("$2b$")
    assert verify_password(password, bcrypt_hash) is True
    assert verify_password("WrongPassword123!", bcrypt_hash) is False

    legacy_hash = pbkdf2_sha256.hash(password)
    assert verify_password(password, legacy_hash) is True
    assert verify_password("WrongPassword123!", legacy_hash) is False

    # Never accept plaintext or malformed stored credentials.
    assert verify_password(password, password) is False
    assert verify_password(password, "not-a-hash") is False
    assert verify_password(password, "") is False
    assert verify_password("", bcrypt_hash) is False
    assert verify_password("x" * 200, bcrypt_hash) is False
    assert verify_password(None, bcrypt_hash) is False
    assert verify_password(password, None) is False


# ---------------------------------------------------------------------------
# JWT validation
# ---------------------------------------------------------------------------

def test_jwt_validation():
    from jose import jwt
    settings = get_settings()
    token = create_access_token({"sub": "507f1f77bcf86cd799439011", "role": "admin"})
    payload = decode_token(token)
    assert payload["sub"] == "507f1f77bcf86cd799439011"
    assert payload["role"] == "admin"
    assert "exp" in payload

    expired = jwt.encode(
        {"sub": "507f1f77bcf86cd799439011", "exp": datetime.utcnow() - timedelta(minutes=5)},
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )
    assert decode_token(expired) is None
    assert decode_token(token + "tamper") is None
    assert decode_token(jwt.encode({"role": "admin", "exp": datetime.utcnow() + timedelta(minutes=5)},
                                   settings.SECRET_KEY, algorithm=settings.ALGORITHM)) is None
    assert decode_token(jwt.encode({"sub": "507f1f77bcf86cd799439011"},
                                   settings.SECRET_KEY, algorithm=settings.ALGORITHM)) is None

    with pytest.raises(ValueError):
        create_access_token({"role": "admin"})


# ---------------------------------------------------------------------------
# Auth endpoints, rate limits, plaintext-credential rejection
# ---------------------------------------------------------------------------

def test_login_verification_and_rate_limit(api_client):
    async def seed():
        await User(
            name="Admin", email="admin@example.com",
            password=get_password_hash("StrongPassword123!"), role="admin",
        ).insert()
        # Legacy plaintext hash must never authenticate.
        await User(
            name="Legacy", email="legacy@example.com",
            password="PlaintextPassword123", role="teacher",
        ).insert()

    api_client.run(seed())

    ok = api_client.post("/api/auth/login", json={
        "email": "admin@example.com", "password": "StrongPassword123!", "role": "admin",
    })
    assert ok.status_code == 200
    assert ok.json()["user"]["role"] == "admin"
    # Role in the request cannot override the stored role.
    assert api_client.post("/api/auth/login", json={
        "email": "admin@example.com", "password": "StrongPassword123!", "role": "teacher",
    }).json()["user"]["role"] == "admin"

    bad = api_client.post("/api/auth/login", json={
        "email": "admin@example.com", "password": "wrong", "role": "admin",
    })
    assert bad.status_code == 401
    assert bad.json() == {"detail": "Invalid credentials"}

    legacy = api_client.post("/api/auth/login", json={
        "email": "legacy@example.com", "password": "PlaintextPassword123", "role": "teacher",
    })
    assert legacy.status_code == 401

    assert api_client.get("/api/admin/teachers").status_code == 401
    token = ok.json()["access_token"]
    assert api_client.get("/api/admin/teachers", headers={"Authorization": f"Bearer {token}"}).status_code == 200
    teacher_token = create_access_token({"sub": "507f1f77bcf86cd799439011", "role": "teacher"})
    assert api_client.get("/api/admin/teachers", headers={"Authorization": f"Bearer {teacher_token}"}).status_code == 403

    # Login rate limit: 10 requests / 300s / IP; 4 already made above.
    statuses = [api_client.post("/api/auth/login", json={
        "email": "admin@example.com", "password": "wrong", "role": "admin",
    }).status_code for _ in range(10)]
    assert 429 in statuses
    assert api_client.post("/api/auth/login", json={
        "email": "admin@example.com", "password": "wrong", "role": "admin",
    }).status_code == 429
    limiter.reset()


# ---------------------------------------------------------------------------
# Teacher ownership / cross-teacher IDOR protection
# ---------------------------------------------------------------------------

def test_teacher_ownership_and_cross_teacher_idor(api_client):
    async def seed():
        user_a = await User(name="Teacher A", email="a@example.com",
                            password=get_password_hash("StrongPassword123!"), role="teacher").insert()
        user_b = await User(name="Teacher B", email="b@example.com",
                            password=get_password_hash("StrongPassword123!"), role="teacher").insert()
        teacher_a = await Teacher(user_id=user_a.id, name="Teacher A", email="a@example.com",
                                  subject="Math", employee_id="EMP001").insert()
        teacher_b = await Teacher(user_id=user_b.id, name="Teacher B", email="b@example.com",
                                  subject="Science", employee_id="EMP002").insert()
        paper_a = await QuestionPaper(created_by=teacher_a.id, subject="Math", exam_name="Midterm A").insert()
        paper_b = await QuestionPaper(created_by=teacher_b.id, subject="Science", exam_name="Midterm B").insert()
        q_b = await Question(paper_id=paper_b.id, question_text="Q1", marks=10,
                             reference_answer="Answer").insert()
        eval_b = await EvaluationResult(
            student_name="Student B", paper_id=paper_b.id,
            answers={str(q_b.id): "Answer"}, similarity_scores={str(q_b.id): 1.0},
            marks={str(q_b.id): 10.0}, total_marks=10.0,
        ).insert()
        return teacher_a, teacher_b, paper_a, paper_b, q_b, eval_b

    teacher_a, teacher_b, paper_a, paper_b, q_b, eval_b = api_client.run(seed())
    ah = auth_header(teacher_a.user_id)
    bh = auth_header(teacher_b.user_id)

    # Owner accesses own records.
    assert api_client.get(f"/api/teacher/question-papers/{paper_a.id}", headers=ah).status_code == 200
    assert api_client.post("/api/teacher/upload-answer-sheets", headers=ah,
                           data={"question_paper_id": str(paper_a.id)}).status_code in (400, 422)

    # Cross-teacher attempts must all return 404 (no existence disclosure).
    assert api_client.get(f"/api/teacher/question-papers/{paper_b.id}", headers=ah).status_code == 404
    assert api_client.delete(f"/api/teacher/question-papers/{paper_b.id}", headers=ah).status_code == 404
    assert api_client.put(f"/api/teacher/question-papers/{paper_b.id}/questions", headers=ah,
                          json={"questions": [{"id": str(q_b.id), "question_text": "Hacked", "marks": 100}]}).status_code == 404
    assert api_client.get(f"/api/teacher/evaluation-reports/{paper_b.id}", headers=ah).status_code == 404
    assert api_client.get(f"/api/teacher/evaluation-reports/detail/{eval_b.id}", headers=ah).status_code == 404
    assert api_client.put(f"/api/teacher/evaluation-reports/{eval_b.id}/marks", headers=ah,
                          json={"marks": {str(q_b.id): 100}}).status_code == 404
    pdf_bytes = b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n"
    rejected = api_client.post(
        "/api/teacher/upload-answer-sheets", headers=ah,
        data={"question_paper_id": str(paper_b.id)},
        files=[("files", ("Student.pdf", pdf_bytes, "application/pdf"))],
    )
    assert rejected.status_code == 404

    # Confirm nothing was modified or deleted.
    async def check_untouched():
        assert await QuestionPaper.get(paper_b.id) is not None
        e = await EvaluationResult.get(eval_b.id)
        assert e.marks[str(q_b.id)] == 10.0
        q = await Question.get(q_b.id)
        assert q.question_text == "Q1"

    api_client.run(check_untouched())

    # Owner can access own evaluation; negative/NaN marks rejected.
    assert api_client.get(f"/api/teacher/evaluation-reports/detail/{eval_b.id}", headers=bh).status_code == 200
    bad_marks = api_client.put(f"/api/teacher/evaluation-reports/{eval_b.id}/marks", headers=bh,
                               json={"marks": {str(q_b.id): -5}})
    assert bad_marks.status_code == 400
    good_marks = api_client.put(f"/api/teacher/evaluation-reports/{eval_b.id}/marks", headers=bh,
                                json={"marks": {str(q_b.id): 8.0}})
    assert good_marks.status_code == 200

    # Malformed ObjectIds yield 400, not 500.
    assert api_client.get("/api/teacher/question-papers/not-an-id", headers=ah).status_code == 400
    assert api_client.get("/api/teacher/evaluation-reports/detail/not-an-id", headers=ah).status_code == 400


# ---------------------------------------------------------------------------
# OTP and password reset security
# ---------------------------------------------------------------------------

def test_otp_hash_expiry_attempts_reuse_and_resend(api_client):
    email = "reset@example.com"

    async def run_checks():
        otp = await create_otp_record(email)
        assert len(otp) == 6 and otp.isdigit()
        record = await OTPVerification.find_one(OTPVerification.email == email)
        assert record.otp != otp
        assert "$" in record.otp
        assert hash_otp(otp, record.otp.split("$")[0]) == record.otp

        # Expired OTP rejected.
        record.expires_at = datetime.utcnow() - timedelta(seconds=1)
        await record.save()
        assert await verify_otp(email, otp) is False
        await OTPVerification.find(OTPVerification.email == email).delete()

        # Attempt limit enforced.
        fresh = await create_otp_record(email)
        for _ in range(MAX_OTP_ATTEMPTS):
            assert await verify_otp(email, "000000" if fresh != "000000" else "111111") is False
        assert await verify_otp(email, fresh) is False
        await OTPVerification.find(OTPVerification.email == email).delete()

        # Single-use consumption.
        single = await create_otp_record(email)
        assert await verify_otp(email, single, consume=True) is True
        assert await verify_otp(email, single, consume=True) is False
        await OTPVerification.find(OTPVerification.email == email).delete()

        # Resend limits.
        await create_otp_record(email)
        with pytest.raises(Exception) as exc:
            await create_otp_record(email)
        assert getattr(exc.value, "status_code", None) == 429
        await OTPVerification.find(OTPVerification.email == email).delete()
        for _ in range(MAX_OTP_RESENDS):
            await create_otp_record(email)
            # Age each record past the 60s resend interval while staying in the 15m window.
            await OTPVerification.find(OTPVerification.email == email).update(
                {"$set": {"created_at": datetime.utcnow() - timedelta(minutes=2)}}
            )
        with pytest.raises(Exception) as exc:
            await create_otp_record(email)
        assert getattr(exc.value, "status_code", None) == 429

    api_client.run(run_checks())


def test_forgot_and_reset_password_flow(api_client, monkeypatch):
    from app.api.routes import auth
    delivered_otp = {}

    async def mock_send_otp_email(email, otp):
        delivered_otp["otp"] = otp
        return True

    monkeypatch.setattr(auth, "send_otp_email", mock_send_otp_email)

    async def seed():
        await User(name="Reset User", email="reset@example.com",
                   password=get_password_hash("OldPassword123!"), role="teacher").insert()

    api_client.run(seed())

    # No email enumeration: unknown address gets the same generic response.
    unknown = api_client.post("/api/auth/forgot-password", json={"email": "missing@example.com"})
    known = api_client.post("/api/auth/forgot-password", json={"email": "reset@example.com"})
    assert unknown.status_code == known.status_code == 200
    assert unknown.json() == known.json()

    otp = delivered_otp["otp"]
    assert api_client.post("/api/auth/verify-otp", json={"email": "reset@example.com", "otp": otp}).status_code == 200
    reset = api_client.post("/api/auth/reset-password", json={
        "email": "reset@example.com", "otp": otp, "new_password": "NewPassword123!",
    })
    assert reset.status_code == 200
    # OTP cannot be reused after successful reset.
    assert api_client.post("/api/auth/reset-password", json={
        "email": "reset@example.com", "otp": otp, "new_password": "AnotherPassword123!",
    }).status_code == 400
    assert api_client.post("/api/auth/login", json={
        "email": "reset@example.com", "password": "NewPassword123!", "role": "teacher",
    }).status_code == 200

    # Rate limit on forgot-password.
    statuses = [api_client.post("/api/auth/forgot-password", json={"email": "missing@example.com"}).status_code
                for _ in range(8)]
    assert 429 in statuses
    limiter.reset()


# ---------------------------------------------------------------------------
# File upload validation and path traversal
# ---------------------------------------------------------------------------

def _upload_file(name: str, content: bytes) -> UploadFile:
    return UploadFile(file=io.BytesIO(content), filename=name,
                      headers=Headers({"content-type": "application/octet-stream"}))


def test_file_validation_and_path_traversal(tmp_path, monkeypatch):
    root = tmp_path / "uploads"
    # Settings object is constructed at import time; patch the module setting instead.
    from app.utils import file_utils
    monkeypatch.setattr(file_utils.settings, "UPLOAD_DIR", str(root))
    from app.api.routes import teacher as teacher_route
    monkeypatch.setattr(teacher_route.settings, "UPLOAD_DIR", str(root))

    valid_pdf = b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n"

    with pytest.raises(ValueError, match="Invalid file type"):
        asyncio.run(file_utils.save_upload_file(_upload_file("evil.exe", b"MZ"), "answer_sheets", "teacher1"))

    with pytest.raises(ValueError, match="File content does not match"):
        asyncio.run(file_utils.save_upload_file(_upload_file("fake.pdf", b"not a pdf"), "answer_sheets", "teacher1"))

    with pytest.raises(ValueError, match="File too large"):
        asyncio.run(file_utils.save_upload_file(
            _upload_file("huge.pdf", b"%PDF-" + b"x" * (file_utils.settings.MAX_FILE_SIZE + 10)),
            "answer_sheets", "teacher1",
        ))

    with pytest.raises(ValueError, match="Invalid upload path"):
        asyncio.run(file_utils.save_upload_file(_upload_file("ok.pdf", valid_pdf), "answer_sheets", "../escape"))

    assert not list(root.rglob("*.pdf"))

    path, name = asyncio.run(file_utils.save_upload_file(_upload_file("Alice.pdf", valid_pdf),
                                                         "answer_sheets", "teacher1"))
    assert Path(path).resolve().is_relative_to(root.resolve())
    assert name == "Alice.pdf"
    assert Path(path).read_bytes() == valid_pdf

    # ZIP-slip protection.
    zip_path = root / "test.zip"
    with zipfile.ZipFile(zip_path, "w") as zf:
        zf.writestr("../escaped.pdf", valid_pdf)
    with pytest.raises(ValueError, match="Unsafe path in archive"):
        file_utils.extract_zip(str(zip_path), str(root / "extract"))
    assert not (root.parent / "escaped.pdf").exists()


def test_admin_routes_require_admin_role(api_client):
    learner = auth_header("507f1f77bcf86cd799439011", role="teacher")
    for path in ["/api/admin/teachers", "/api/admin/subjects", "/api/admin/reports",
                 "/api/admin/evaluation-settings"]:
        assert api_client.get(path).status_code == 401
        assert api_client.get(path, headers=learner).status_code == 403
