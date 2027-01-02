"""Authenticated internal EmailJS delivery endpoint for Node.js orchestration."""
import logging
from typing import Literal

from fastapi import APIRouter, Header
from pydantic import BaseModel, ConfigDict, EmailStr, Field, StrictBool, StrictInt, StrictStr, field_validator

from app.config import get_settings
from app.core.email_service import send_email_template
from app.core.internal_auth import verify_internal_secret

router = APIRouter(prefix="/internal", tags=["Internal Email"])
logger = logging.getLogger(__name__)

_MAX_TEMPLATE_PARAMS = 20
_MAX_PARAM_KEY_LENGTH = 64
_MAX_PARAM_VALUE_LENGTH = 512
_FORBIDDEN_PARAM_KEYS = frozenset({
    "to_email",
    "email",
    "accesstoken",
    "user_id",
    "service_id",
    "template_id",
})


class InternalEmailRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    to_email: EmailStr
    template_type: Literal["password_reset_otp"]
    template_params: dict[str, StrictStr | StrictInt | StrictBool] = Field(default_factory=dict, max_length=_MAX_TEMPLATE_PARAMS)

    @field_validator("template_params")
    @classmethod
    def validate_template_params(cls, value: dict[str, StrictStr | StrictInt | StrictBool]) -> dict[str, StrictStr | StrictInt | StrictBool]:
        for key, param_value in value.items():
            if key.strip().lower() in _FORBIDDEN_PARAM_KEYS or len(key) > _MAX_PARAM_KEY_LENGTH:
                raise ValueError("Invalid template parameter name")
            if key == "otp" and not isinstance(param_value, str):
                raise ValueError("OTP must be a string")
            if key.startswith("show_") and not isinstance(param_value, bool):
                raise ValueError("Conditional flags must be boolean")
            if len(str(param_value)) > _MAX_PARAM_VALUE_LENGTH:
                raise ValueError("Invalid template parameter value")
        return value


@router.post("/email")
async def internal_send_email(
    payload: InternalEmailRequest,
    x_internal_service_secret: str | None = Header(default=None, alias="X-Internal-Service-Secret"),
):
    """Send a fixed, allowlisted EmailJS template on behalf of the Node.js API."""
    verify_internal_secret(x_internal_service_secret, get_settings().INTERNAL_SERVICE_SECRET)

    sent = await send_email_template(payload.to_email, payload.template_type, payload.template_params)
    if not sent:
        # Never disclose EmailJS configuration details, credentials, or OTP values.
        logger.warning("Internal email delivery failed for template type %s", payload.template_type)
        return {"sent": False}
    return {"sent": True}
