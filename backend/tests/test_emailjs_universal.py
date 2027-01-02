import asyncio
import httpx

from app.api.routes import contact as contact_route
from app.core import email_service
from app.schemas.contact import ContactMessage


class FakeResponse:
    status_code = 200


class FakeEmailJSClient:
    def __init__(self, captured):
        self.captured = captured

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def post(self, url, json, headers):
        self.captured["url"] = url
        self.captured["payload"] = json
        self.captured["headers"] = headers
        return FakeResponse()


def configure(monkeypatch):
    monkeypatch.setattr(email_service.settings, "EMAILJS_SERVICE_ID", "service_test")
    monkeypatch.setattr(email_service.settings, "EMAILJS_PUBLIC_KEY", "public_test")
    monkeypatch.setattr(email_service.settings, "EMAILJS_PRIVATE_KEY", "private_test")
    monkeypatch.setattr(email_service.settings, "EMAILJS_TEMPLATE_TRANSACTIONAL", "template_universal")
    monkeypatch.setattr(email_service.settings, "EMAILJS_TIMEOUT_SECONDS", 10.0)


def send_and_capture(monkeypatch, sender):
    captured = {}
    configure(monkeypatch)
    monkeypatch.setattr(email_service.httpx, "AsyncClient", lambda timeout: FakeEmailJSClient(captured))
    result = asyncio.run(sender())
    assert result is True
    payload = captured["payload"]
    assert captured["url"] == "https://api.emailjs.com/api/v1.0/email/send"
    assert payload["template_id"] == "template_universal"
    assert payload["service_id"] == "service_test"
    assert payload["user_id"] == "public_test"
    assert payload["accessToken"] == "private_test"
    return payload


def test_timeout_returns_false(monkeypatch):
    configure(monkeypatch)

    class TimeoutClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, url, json, headers):
            raise httpx.TimeoutException("request timed out")

    monkeypatch.setattr(email_service.httpx, "AsyncClient", lambda timeout: TimeoutClient())
    assert asyncio.run(email_service.send_otp_email("teacher@example.org", "123456")) is False


def test_otp_payload(monkeypatch):
    payload = send_and_capture(monkeypatch, lambda: email_service.send_otp_email("Teacher@Example.org", "123456"))
    params = payload["template_params"]
    assert params["to_email"] == "teacher@example.org"
    assert params["subject"] == "Scorely Password Reset"
    assert params["otp"] == "123456"
    assert params["show_otp"] is True
    assert params["show_verification"] is False
    assert params["show_invitation"] is False
    assert params["show_notification"] is False
    assert params["show_contact"] is False


def test_verification_payload(monkeypatch):
    payload = send_and_capture(monkeypatch, lambda: email_service.send_email_verification("verify@example.org", "https://scorely.test/verify/token", "Alice"))
    params = payload["template_params"]
    assert params["to_email"] == "verify@example.org"
    assert params["action_url"] == "https://scorely.test/verify/token"
    assert params["show_verification"] is True
    assert sum(params[name] is True for name in ("show_otp", "show_verification", "show_invitation", "show_notification", "show_contact")) == 1


def test_invitation_payload(monkeypatch):
    payload = send_and_capture(monkeypatch, lambda: email_service.send_teacher_invitation("teacher@example.org", "https://scorely.test/invite/token", "Bob", "Alpha Academy"))
    params = payload["template_params"]
    assert params["to_email"] == "teacher@example.org"
    assert params["institution_name"] == "Alpha Academy"
    assert params["action_url"] == "https://scorely.test/invite/token"
    assert params["show_invitation"] is True
    assert sum(params[name] is True for name in ("show_otp", "show_verification", "show_invitation", "show_notification", "show_contact")) == 1


def test_institutional_notification_payload(monkeypatch):
    payload = send_and_capture(monkeypatch, lambda: email_service.send_institutional_notification("admin@example.org", "Institution Update", "The schedule changed.", "Carla"))
    params = payload["template_params"]
    assert params["to_email"] == "admin@example.org"
    assert params["subject"] == "Institution Update"
    assert params["message"] == "The schedule changed."
    assert params["show_notification"] is True
    assert sum(params[name] is True for name in ("show_otp", "show_verification", "show_invitation", "show_notification", "show_contact")) == 1


def test_contact_payload_uses_admin_recipient(monkeypatch):
    configure(monkeypatch)
    monkeypatch.setattr(contact_route, "get_settings", lambda: type("S", (), {"CONTACT_ADMIN_EMAIL": "admin@example.org"})())
    captured = {}
    monkeypatch.setattr(email_service.httpx, "AsyncClient", lambda timeout: FakeEmailJSClient(captured))

    message = ContactMessage(name="Visitor", email="visitor@example.org", subject="Help", message="Please help")
    response = asyncio.run(contact_route.submit_contact_message(message))

    assert response == {"message": "Message sent"}
    payload = captured["payload"]
    params = payload["template_params"]
    assert payload["template_id"] == "template_universal"
    assert params["to_email"] == "admin@example.org"
    assert params["sender_name"] == "Visitor"
    assert params["sender_email"] == "visitor@example.org"
    assert params["show_contact"] is True
    assert sum(params[name] is True for name in ("show_otp", "show_verification", "show_invitation", "show_notification", "show_contact")) == 1
