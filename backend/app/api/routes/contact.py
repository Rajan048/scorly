"""Public contact form endpoint backed by server-side EmailJS."""
import logging

from fastapi import APIRouter, Depends, HTTPException

from app.config import get_settings
from app.core.email_service import send_email_template
from app.core.rate_limit import rate_limit_dependency
from app.schemas.contact import ContactMessage

router = APIRouter(prefix="/contact", tags=["Contact"])
logger = logging.getLogger(__name__)


@router.post("", dependencies=[Depends(rate_limit_dependency("contact", 5, 3600))])
async def submit_contact_message(message: ContactMessage):
    """Send a contact message through a fixed EmailJS template, never client-supplied config."""
    admin_email = get_settings().CONTACT_ADMIN_EMAIL.strip()
    if not admin_email:
        logger.warning("Contact form delivery is not configured")
        raise HTTPException(status_code=503, detail="Message delivery is temporarily unavailable")

    sent = await send_email_template(
        admin_email,
        "contact",
        {
            "subject": f"Scorely Contact: {message.subject.strip()}",
            "recipient_name": "Scorely Administrator",
            "message": message.message.strip(),
            "sender_name": message.name.strip(),
            "sender_email": str(message.email).strip().lower(),
            "show_contact": True,
            "show_otp": False,
            "show_verification": False,
            "show_invitation": False,
            "show_notification": False,
        },
    )
    if not sent:
        logger.warning("Contact form delivery failed")
        raise HTTPException(status_code=503, detail="Message delivery is temporarily unavailable")
    return {"message": "Message sent"}
