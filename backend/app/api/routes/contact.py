"""Public contact form endpoint backed by server-side EmailJS."""
import logging

from fastapi import APIRouter, Depends, HTTPException

from app.core.email_service import send_email_template
from app.core.rate_limit import rate_limit_dependency
from app.schemas.contact import ContactMessage

router = APIRouter(prefix="/contact", tags=["Contact"])
logger = logging.getLogger(__name__)


@router.post("", dependencies=[Depends(rate_limit_dependency("contact", 5, 3600))])
async def submit_contact_message(message: ContactMessage):
    """Send a contact message through a fixed EmailJS template, never client-supplied config."""
    sent = await send_email_template(
        str(message.email),
        "contact",
        {
            "name": message.name.strip(),
            "subject": message.subject.strip(),
            "message": message.message.strip(),
        },
    )
    if not sent:
        logger.warning("Contact form delivery failed")
        raise HTTPException(status_code=503, detail="Message delivery is temporarily unavailable")
    return {"message": "Message sent"}
