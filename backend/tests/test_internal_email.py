"""Tests for the authenticated internal EmailJS delivery endpoint."""
import asyncio
import logging

from httpx import ASGITransport, AsyncClient

from app.api.routes import internal_email
from app.main import app

STRONG_SECRET = "a-very-strong-internal-service-secret-32chars"
HEADERS = {"X-Internal-Service-Secret": STRONG_SECRET}
PAYLOAD = {
    "to_email": "Teacher@Example.ORG",
    "template_type": "password_reset_otp",
    "template_params": {"otp": "123456", "expiry_minutes": 10, "show_otp": True, "show_verification": False, "show_invitation": False, "show_notification": False, "show_contact": False},
}


def _request(payload=None, headers=None):
    async def run():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
            return await client.post(
                "/api/internal/email",
                json=payload if payload is not None else PAYLOAD,
                headers=headers if headers is not None else HEADERS,
            )

    return asyncio.run(run())


def test_internal_email_fails_closed_without_configured_secret(monkeypatch):
    calls = []
    async def fake_send(*args):
        calls.append(args)
        return True

    monkeypatch.setattr(internal_email, "send_email_template", fake_send)
    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", "")

    response = _request()
    assert response.status_code == 503
    assert "authentication is not configured" in response.json()["detail"].lower()
    assert calls == []


def test_internal_email_rejects_missing_and_wrong_secret(monkeypatch):
    calls = []
    async def fake_send(*args):
        calls.append(args)
        return True

    monkeypatch.setattr(internal_email, "send_email_template", fake_send)
    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", STRONG_SECRET)

    assert _request(headers={}).status_code == 401
    assert _request(headers={"X-Internal-Service-Secret": "wrong-secret"}).status_code == 401
    assert calls == []


def test_internal_email_uses_server_controlled_template_delivery(monkeypatch, caplog):
    captured = {}

    async def fake_send(email, template_type, template_params):
        captured.update({"email": email, "template_type": template_type, "template_params": template_params})
        return True

    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", STRONG_SECRET)
    monkeypatch.setattr(internal_email, "send_email_template", fake_send)

    with caplog.at_level(logging.DEBUG):
        response = _request()

    assert response.status_code == 200
    assert response.json() == {"sent": True}
    assert captured["email"].lower() == "teacher@example.org"
    assert captured["template_type"] == "password_reset_otp"
    assert captured["template_params"] == PAYLOAD["template_params"]
    assert "super-private-key" not in caplog.text
    assert "123456" not in caplog.text
    assert STRONG_SECRET not in response.text


def test_internal_email_reports_delivery_failure_without_leaking_details(monkeypatch, caplog):
    async def failed_send(email, template_type, template_params):
        return False

    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", STRONG_SECRET)
    monkeypatch.setattr(internal_email, "send_email_template", failed_send)

    with caplog.at_level(logging.DEBUG):
        response = _request()

    assert response.status_code == 200
    assert response.json() == {"sent": False}
    assert "123456" not in response.text
    assert "123456" not in caplog.text
    assert STRONG_SECRET not in response.text


def test_internal_email_rejects_unallowlisted_templates_and_injected_params(monkeypatch):
    calls = []

    async def fake_send(email, template_type, template_params):
        calls.append((email, template_type, template_params))
        return True

    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", STRONG_SECRET)
    monkeypatch.setattr(internal_email, "send_email_template", fake_send)

    bad_payloads = [
        {**PAYLOAD, "template_type": "contact"},
        {**PAYLOAD, "to_email": "not-an-email"},
        {**PAYLOAD, "template_params": {"accessToken": "leak"}},
        {**PAYLOAD, "template_params": {"to_email": "attacker@example.org"}},
        {**PAYLOAD, "template_params": {"otp": True}},
        {**PAYLOAD, "service_id": "injected"},
    ]
    for payload in bad_payloads:
        assert _request(payload=payload).status_code == 422
    assert calls == []
