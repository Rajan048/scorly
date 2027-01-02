"""Phase 0.5 production configuration, bootstrap, and EmailJS tests."""
import asyncio
from types import SimpleNamespace

import httpx
import pytest
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.core import email_service, security
from app.models.user import OTPVerification, User
from app.scripts import bootstrap_admin
from app.scripts.demo_safety import require_local_database


def make_settings(**overrides):
    values = {
        "MONGODB_URL": "mongodb://localhost:27017",
        "SECRET_KEY": "unit-test-only-secret-not-for-production-2026",
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


def test_jwt_secret_rejects_placeholder_and_short_values(monkeypatch):
    for value in (
        "your-super-secret-key-change-in-production",
        "change-in-production-please-use-me",
        "short",
        "a" * 48,
        " " * 40,
    ):
        with pytest.raises(ValueError):
            security.validate_jwt_secret(value)

    monkeypatch.setattr(security.settings, "SECRET_KEY", "your-super-secret-key-change-in-production")
    with pytest.raises(RuntimeError, match="placeholder"):
        security.create_access_token({"sub": "user-1"})


def test_jwt_secret_accepts_strong_secret_and_rotation_invalidates_old_tokens(monkeypatch):
    first = "first-test-only-strong-secret-value-1234567890"
    second = "second-test-only-strong-secret-value-0987654321"
    assert security.validate_jwt_secret(first) == first
    monkeypatch.setattr(security.settings, "SECRET_KEY", first)
    old_token = security.create_access_token({"sub": "user-1", "role": "admin"})
    assert security.decode_token(old_token) is not None
    monkeypatch.setattr(security.settings, "SECRET_KEY", second)
    assert security.decode_token(old_token) is None


def test_cors_environment_configuration_and_validation(monkeypatch):
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "https://env.example.org,https://admin.env.example.org")
    assert get_settings().cors_origins == ["https://env.example.org", "https://admin.env.example.org"]
    monkeypatch.delenv("CORS_ALLOWED_ORIGINS")
    configured = make_settings(
        CORS_ALLOWED_ORIGINS="http://localhost:3000, https://scorely.example.org,https://admin.example.org:8443"
    )
    assert configured.cors_origins == [
        "http://localhost:3000", "https://scorely.example.org", "https://admin.example.org:8443",
    ]
    defaults = make_settings()
    assert defaults.cors_origins == ["http://localhost:3000", "http://127.0.0.1:3000"]
    from app.main import app
    cors = next(m.kwargs for m in app.user_middleware if m.cls.__name__ == "CORSMiddleware")
    assert cors["allow_credentials"] is True
    assert "*" not in cors["allow_origins"]
    for origins in (
        "*",
        "null",
        "https://example.org/path",
        "http://example.org",
        "not-an-origin",
        "https://example.org:invalid",
        "https://bad host.example.org",
    ):
        with pytest.raises(ValidationError):
            make_settings(CORS_ALLOWED_ORIGINS=origins)


def test_bootstrap_refuses_placeholder_and_duplicate_admin(api_client, monkeypatch):
    monkeypatch.setattr(
        bootstrap_admin, "get_settings",
        lambda: SimpleNamespace(SECRET_KEY="your-super-secret-key-change-in-production"),
    )

    async def with_placeholder():
        await bootstrap_admin.create_initial_admin(
            api_client.db, "admin@example.org", "StrongPassword!123",
        )

    with pytest.raises(ValueError, match="placeholder"):
        api_client.run(with_placeholder())
    assert api_client.run(User.find(User.role == "admin").count()) == 0


def test_bootstrap_creates_one_hashed_admin_and_refuses_duplicate(api_client):
    email = "  FIRST.ADMIN@EXAMPLE.ORG "
    password = "StrongPassword!123"
    admin = api_client.run(bootstrap_admin.create_initial_admin(api_client.db, email, password))
    assert admin.email == "first.admin@example.org"
    assert admin.role == "admin"
    assert admin.password != password
    assert security.verify_password(password, admin.password)
    assert api_client.run(User.find(User.role == "admin").count()) == 1

    with pytest.raises(RuntimeError, match="already exists|already been claimed"):
        api_client.run(bootstrap_admin.create_initial_admin(api_client.db, "another@example.org", password))
    assert api_client.run(User.find(User.role == "admin").count()) == 1


def test_bootstrap_duplicate_email_refuses_without_admin(api_client):
    api_client.run(User(name="Existing Teacher", email="taken@example.org", password="x", role="teacher").insert())
    with pytest.raises(RuntimeError, match="already registered"):
        api_client.run(bootstrap_admin.create_initial_admin(
            api_client.db, "TAKEN@example.org", "StrongPassword!123",
        ))
    assert api_client.run(User.find(User.role == "admin").count()) == 0


def test_startup_rejects_placeholder_without_connecting_or_creating_admin(api_client, monkeypatch):
    from app import main
    called = {"init": False}

    monkeypatch.setattr(main, "is_placeholder_secret", lambda: True)

    async def should_not_initialize():
        called["init"] = True

    monkeypatch.setattr(main, "init_db", should_not_initialize)

    async def enter_lifespan():
        async with main.app.router.lifespan_context(main.app):
            pass

    with pytest.raises(RuntimeError, match="strong SECRET_KEY"):
        api_client.run(enter_lifespan())
    assert called["init"] is False
    assert api_client.run(User.find(User.role == "admin").count()) == 0


def test_ordinary_startup_never_creates_admin(api_client, monkeypatch):
    from app import main

    async def no_op_db_init():
        return None

    monkeypatch.setattr(main, "init_db", no_op_db_init)

    async def enter_lifespan():
        async with main.app.router.lifespan_context(main.app):
            assert await User.find(User.role == "admin").count() == 0

    api_client.run(enter_lifespan())
    assert api_client.run(User.find(User.role == "admin").count()) == 0


def test_demo_utilities_refuse_remote_and_atlas_databases(monkeypatch):
    for uri in (
        "mongodb+srv://user:pass@cluster.example.mongodb.net/db",
        "mongodb://db.example.org:27017/db",
        "not-a-mongodb-uri",
    ):
        with pytest.raises(ValueError, match="localhost"):
            require_local_database(uri)
    require_local_database("mongodb://localhost:27017/scorely_dev")
    require_local_database("mongodb://127.0.0.1:27017/scorely_dev")

    from scripts import seed_demo
    monkeypatch.setattr(
        seed_demo, "get_settings",
        lambda: SimpleNamespace(MONGODB_URL="mongodb+srv://cluster.example.mongodb.net/prod"),
    )
    called = {"init": False}

    async def should_not_initialize():
        called["init"] = True

    monkeypatch.setattr(seed_demo, "init_db", should_not_initialize)
    with pytest.raises(ValueError, match="localhost"):
        asyncio.run(seed_demo.seed(allow_demo_data=True))
    assert called["init"] is False


def test_smtp_environment_is_ignored_and_not_used_for_email_delivery(monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "legacy.invalid")
    monkeypatch.setenv("SMTP_USER", "legacy-user")
    monkeypatch.setenv("SMTP_PASSWORD", "legacy-password-not-used")
    current = get_settings()
    assert not hasattr(current, "SMTP_HOST")
    assert not hasattr(current, "SMTP_USER")
    assert not hasattr(current, "SMTP_PASSWORD")
    monkeypatch.setattr(email_service.settings, "EMAILJS_SERVICE_ID", "")
    monkeypatch.setattr(email_service.settings, "EMAILJS_PUBLIC_KEY", "")
    monkeypatch.setattr(email_service.settings, "EMAILJS_PRIVATE_KEY", "")
    monkeypatch.setattr(email_service.settings, "EMAILJS_TEMPLATE_TRANSACTIONAL", "")
    assert not email_service.emailjs_is_configured("password_reset_otp")


def _configure_emailjs(monkeypatch):
    values = {
        "EMAILJS_SERVICE_ID": "service_test",
        "EMAILJS_PUBLIC_KEY": "public_test",
        "EMAILJS_PRIVATE_KEY": "private_test_only",
        "EMAILJS_TEMPLATE_TRANSACTIONAL": "template_universal",
        "EMAILJS_TIMEOUT_SECONDS": 1.0,
    }
    for name, value in values.items():
        monkeypatch.setattr(email_service.settings, name, value)


class FakeResponse:
    def __init__(self, status_code):
        self.status_code = status_code


class FakeEmailJSClient:
    def __init__(self, response=None, error=None, captured=None, timeout=None):
        self.response = response
        self.error = error
        self.captured = captured
        self.timeout = timeout

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def post(self, url, json, headers):
        if self.captured is not None:
            self.captured.update({"url": url, "payload": json, "headers": headers})
        if self.error:
            raise self.error
        return self.response


def test_emailjs_success_uses_private_server_payload_without_leaking_it(monkeypatch, caplog):
    _configure_emailjs(monkeypatch)
    captured = {}
    monkeypatch.setattr(
        email_service.httpx, "AsyncClient",
        lambda timeout: FakeEmailJSClient(FakeResponse(200), captured=captured, timeout=timeout),
    )
    sent = asyncio.run(email_service.send_otp_email("user@example.org", "123456"))
    assert sent is True
    assert captured["url"] == "https://api.emailjs.com/api/v1.0/email/send"
    assert captured["payload"]["user_id"] == "public_test"
    assert captured["payload"]["accessToken"] == "private_test_only"
    assert captured["payload"]["template_id"] == "template_universal"
    assert captured["payload"]["template_params"]["to_email"] == "user@example.org"
    assert captured["payload"]["template_params"]["subject"] == "Scorely Password Reset"
    assert captured["payload"]["template_params"]["otp"] == "123456"
    assert captured["payload"]["template_params"]["show_otp"] is True
    assert captured["payload"]["template_params"]["show_verification"] is False
    assert captured["payload"]["template_params"]["show_invitation"] is False
    assert captured["payload"]["template_params"]["show_notification"] is False
    assert captured["payload"]["template_params"]["show_contact"] is False
    assert "private_test_only" not in caplog.text
    assert "123456" not in caplog.text


def test_emailjs_failed_response_timeout_and_invalid_configuration(monkeypatch):
    _configure_emailjs(monkeypatch)
    monkeypatch.setattr(
        email_service.httpx, "AsyncClient",
        lambda timeout: FakeEmailJSClient(FakeResponse(503)),
    )
    assert asyncio.run(email_service.send_otp_email("user@example.org", "234567")) is False

    monkeypatch.setattr(
        email_service.httpx, "AsyncClient",
        lambda timeout: FakeEmailJSClient(error=httpx.TimeoutException("request timed out")),
    )
    assert asyncio.run(email_service.send_otp_email("user@example.org", "234567")) is False

    calls = {"count": 0}

    class CountingClient(FakeEmailJSClient):
        async def post(self, url, json, headers):
            calls["count"] += 1
            return FakeResponse(200)

    monkeypatch.setattr(email_service.httpx, "AsyncClient", lambda timeout: CountingClient())
    monkeypatch.setattr(email_service.settings, "EMAILJS_PRIVATE_KEY", "")
    assert email_service.emailjs_is_configured("password_reset_otp") is False
    assert asyncio.run(email_service.send_otp_email("user@example.org", "234567")) is False
    assert calls["count"] == 0


def test_otp_is_invalidated_when_emailjs_delivery_fails(api_client, monkeypatch):
    from app.api.routes import auth

    async def failed_delivery(email, otp):
        return False

    monkeypatch.setattr(auth, "send_otp_email", failed_delivery)
    api_client.run(User(
        name="Reset", email="reset-failure@example.org", password="hashed", role="teacher",
    ).insert())
    response = api_client.post(
        "/api/auth/forgot-password", json={"email": "reset-failure@example.org"},
    )
    assert response.status_code == 200
    async def get_record():
        return await OTPVerification.find_one(
            OTPVerification.email == "reset-failure@example.org",
        )

    record = api_client.run(get_record())
    assert record is not None and record.used == 1
