"""Unit tests for internal evaluation SSRF protection and secret verification."""
import pytest
from fastapi import HTTPException

from app.api.routes.internal_evaluation import _validate_ssrf_url, _verify_internal_secret


def test_internal_secret_verification():
    strong_secret = "a-very-strong-internal-service-secret-32chars"
    with pytest.raises(HTTPException) as exc_unconfigured:
        _verify_internal_secret(strong_secret, "")
    assert exc_unconfigured.value.status_code == 503

    with pytest.raises(HTTPException) as exc_missing:
        _verify_internal_secret(None, strong_secret)
    assert exc_missing.value.status_code == 401

    with pytest.raises(HTTPException) as exc_wrong:
        _verify_internal_secret("wrong-secret", strong_secret)
    assert exc_wrong.value.status_code == 401

    _verify_internal_secret(strong_secret, strong_secret)


def test_ssrf_validation_rejects_non_https_and_untrusted_hosts():
    for bad_url in [
        "http://res.cloudinary.com/demo/raw/authenticated/v1/file.pdf",
        "https://localhost/file.pdf",
        "https://127.0.0.1/file.pdf",
        "https://169.254.169.254/latest/meta-data/",
        "https://10.0.0.1/internal.pdf",
        "https://evil.example.com/file.pdf",
        "https://user:pass@res.cloudinary.com/file.pdf",
        "https://res.cloudinary.com:8443/file.pdf",
    ]:
        with pytest.raises(HTTPException) as exc:
            _validate_ssrf_url(bad_url, "res.cloudinary.com")
        assert exc.value.status_code == 400


def test_ssrf_validation_rejects_private_dns_resolution(monkeypatch):
    monkeypatch.setattr(
        "app.api.routes.internal_evaluation.socket.getaddrinfo",
        lambda host, port, type=None: [(2, 1, 6, "", ("127.0.0.1", 443))],
    )
    with pytest.raises(HTTPException) as exc:
        _validate_ssrf_url("https://res.cloudinary.com/demo/raw/authenticated/v1/file.pdf", "res.cloudinary.com")
    assert exc.value.status_code == 400


def test_ssrf_validation_accepts_public_cloudinary_ip(monkeypatch):
    monkeypatch.setattr(
        "app.api.routes.internal_evaluation.socket.getaddrinfo",
        lambda host, port, type=None: [(2, 1, 6, "", ("104.19.0.1", 443))],
    )
    url = "https://res.cloudinary.com/demo/raw/authenticated/v1/file.pdf"
    assert _validate_ssrf_url(url, "res.cloudinary.com") == url
