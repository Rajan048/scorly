"""Email service for OTP and notifications."""
import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta
from typing import Any

import httpx
from fastapi import HTTPException

from ..config import get_settings
from ..models.user import OTPVerification

settings = get_settings()
logger = logging.getLogger(__name__)

MAX_OTP_ATTEMPTS = 5
MAX_OTP_RESENDS = 5
OTP_RESEND_WINDOW_MINUTES = 15
MIN_OTP_RESEND_INTERVAL_SECONDS = 60


def normalize_email(email: str) -> str:
    """Normalize email for consistent lookups and rate-limit keys."""
    return (email or "").strip().lower()


def generate_otp(length: int = 6) -> str:
    """Generate a cryptographically secure numeric OTP."""
    return "".join(str(secrets.randbelow(10)) for _ in range(length))


def hash_otp(otp: str, salt: str) -> str:
    """Derive a salted HMAC-SHA256 digest for an OTP using the JWT secret."""
    key = settings.SECRET_KEY.encode("utf-8")
    digest = hmac.new(key, f"{salt}:{otp}".encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{salt}${digest}"


def _otp_matches(otp: str, stored_hash: str) -> bool:
    """Constant-time verification of an OTP against its stored salted hash."""
    try:
        salt, expected = stored_hash.split("$", 1)
    except (AttributeError, ValueError):
        return False
    actual = hash_otp(otp, salt).split("$", 1)[1]
    return hmac.compare_digest(actual, expected)


_EMAILJS_TEMPLATES = {
    "password_reset_otp": "EMAILJS_TEMPLATE_PASSWORD_RESET_OTP",
    "email_verification": "EMAILJS_TEMPLATE_EMAIL_VERIFICATION",
    "teacher_invitation": "EMAILJS_TEMPLATE_TEACHER_INVITATION",
    "institutional_notification": "EMAILJS_TEMPLATE_INSTITUTIONAL_NOTIFICATION",
    "contact": "EMAILJS_TEMPLATE_CONTACT",
}
_EMAILJS_ENDPOINT = "https://api.emailjs.com/api/v1.0/email/send"


def emailjs_is_configured(template_type: str) -> bool:
    """Return true only when server-side EmailJS configuration is complete."""
    template_setting = _EMAILJS_TEMPLATES.get(template_type)
    if not template_setting:
        return False
    return all((
        settings.EMAILJS_SERVICE_ID.strip(),
        settings.EMAILJS_PUBLIC_KEY.strip(),
        settings.EMAILJS_PRIVATE_KEY.strip(),
        getattr(settings, template_setting, "").strip(),
        settings.EMAILJS_TIMEOUT_SECONDS > 0,
    ))


async def send_email_template(
    email: str,
    template_type: str,
    template_params: dict[str, Any],
) -> bool:
    """Send a preconfigured EmailJS template server-side; never log secrets or payloads."""
    if not emailjs_is_configured(template_type):
        logger.warning("EmailJS delivery is not configured for template type %s", template_type)
        return False

    template_id = getattr(settings, _EMAILJS_TEMPLATES[template_type])
    payload = {
        "service_id": settings.EMAILJS_SERVICE_ID,
        "template_id": template_id,
        "user_id": settings.EMAILJS_PUBLIC_KEY,
        "accessToken": settings.EMAILJS_PRIVATE_KEY,
        "template_params": {
            **template_params,
            "to_email": normalize_email(email),
            "email": normalize_email(email),
        },
    }
    try:
        timeout = httpx.Timeout(settings.EMAILJS_TIMEOUT_SECONDS)
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(
                _EMAILJS_ENDPOINT,
                json=payload,
                headers={"User-Agent": "Scorely-API/1.0"},
            )
        if response.status_code != 200:
            logger.warning("EmailJS rejected delivery for template type %s (status %d)",
                           template_type, response.status_code)
            return False
        return True
    except (httpx.TimeoutException, httpx.RequestError):
        logger.warning("EmailJS delivery request failed for template type %s", template_type)
        return False
    except Exception:
        logger.warning("Unexpected EmailJS delivery failure for template type %s", template_type)
        return False


async def send_otp_email(email: str, otp: str) -> bool:
    """Send password-reset OTP via EmailJS; OTP is not logged or returned."""
    return await send_email_template(
        email,
        "password_reset_otp",
        {"otp": otp, "expires_in_minutes": settings.OTP_EXPIRE_MINUTES, "app_name": settings.APP_NAME},
    )


async def send_email_verification(email: str, verification_code: str) -> bool:
    """Send an email verification code using its configured EmailJS template."""
    return await send_email_template(
        email,
        "email_verification",
        {"verification_code": verification_code, "app_name": settings.APP_NAME},
    )


async def send_teacher_invitation(email: str, invitation_url: str, name: str = "") -> bool:
    """Send a future teacher invitation using its configured template."""
    return await send_email_template(
        email, "teacher_invitation", {"invitation_url": invitation_url, "name": name, "app_name": settings.APP_NAME}
    )


async def send_institutional_notification(email: str, subject: str, message: str) -> bool:
    """Send a future institutional notification using its configured template."""
    return await send_email_template(
        email, "institutional_notification", {"subject": subject, "message": message, "app_name": settings.APP_NAME}
    )


async def invalidate_latest_otp(email: str, purpose: str = "password_reset") -> None:
    """Invalidate the newest outstanding OTP after delivery fails."""
    records = await OTPVerification.find(
        OTPVerification.email == normalize_email(email),
        OTPVerification.purpose == purpose,
        OTPVerification.used == 0,
    ).sort(-OTPVerification.created_at).to_list()
    if records:
        records[0].used = 1
        await records[0].save()


async def _recent_otps(clean_email: str, purpose: str):
    now = datetime.utcnow()
    window_start = now - timedelta(minutes=OTP_RESEND_WINDOW_MINUTES)
    recent = await OTPVerification.find(
        OTPVerification.email == clean_email,
        OTPVerification.purpose == purpose,
        OTPVerification.created_at >= window_start,
    ).sort(-OTPVerification.created_at).to_list()
    return now, recent


async def check_otp_resend_limit(email: str, purpose: str = "password_reset") -> None:
    """Enforce resend limits independent of whether an account exists."""
    _, recent = await _recent_otps(normalize_email(email), purpose)
    if len(recent) >= MAX_OTP_RESENDS:
        raise HTTPException(status_code=429, detail="Too many OTP requests. Please try again later.")
    if recent and (datetime.utcnow() - recent[0].created_at).total_seconds() < MIN_OTP_RESEND_INTERVAL_SECONDS:
        raise HTTPException(status_code=429, detail="Too many OTP requests. Please try again later.")


async def create_otp_record(email: str, purpose: str = "password_reset") -> str:
    """Create a hashed, single-purpose OTP record with resend throttling."""
    clean_email = normalize_email(email)
    now, recent = await _recent_otps(clean_email, purpose)

    if len(recent) >= MAX_OTP_RESENDS:
        raise HTTPException(status_code=429, detail="Too many OTP requests. Please try again later.")
    if recent and (now - recent[0].created_at).total_seconds() < MIN_OTP_RESEND_INTERVAL_SECONDS:
        raise HTTPException(status_code=429, detail="Too many OTP requests. Please try again later.")

    # Invalidate any outstanding OTPs so only the newest code can be used.
    for old in recent:
        if old.used == 0:
            old.used = 1
            await old.save()

    otp = generate_otp(settings.OTP_LENGTH)
    salt = secrets.token_hex(16)
    await OTPVerification(
        email=clean_email,
        otp=hash_otp(otp, salt),
        purpose=purpose,
        expires_at=now + timedelta(minutes=settings.OTP_EXPIRE_MINUTES),
        used=0,
        attempts=0,
        max_attempts=MAX_OTP_ATTEMPTS,
        resend_count=len(recent) + 1,
        created_at=now,
    ).insert()
    return otp


async def verify_otp(
    email: str,
    otp: str,
    purpose: str = "password_reset",
    consume: bool = True,
) -> bool:
    """Verify an OTP with attempt limits, expiry checks, and optional consumption.

    `reset-password` calls with consume=True so a verified OTP cannot be reused.
    `verify-otp` calls with consume=False for validation without ending the reset flow.
    """
    clean_email = normalize_email(email)
    if not isinstance(otp, str) or not otp.strip():
        return False
    records = await OTPVerification.find(
        OTPVerification.email == clean_email,
        OTPVerification.purpose == purpose,
        OTPVerification.used == 0,
    ).sort(-OTPVerification.created_at).to_list()
    if not records:
        return False

    record = records[0]
    now = datetime.utcnow()
    if record.expires_at < now or record.attempts >= record.max_attempts:
        record.used = 1
        await record.save()
        return False

    if not _otp_matches(otp.strip(), record.otp):
        record.attempts += 1
        if record.attempts >= record.max_attempts:
            record.used = 1
        await record.save()
        return False

    if consume:
        record.used = 1
        await record.save()
    return True
