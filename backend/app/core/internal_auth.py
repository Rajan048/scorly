"""Shared authentication for Node.js -> FastAPI internal endpoints."""
import hmac
import logging
from typing import Optional

from fastapi import HTTPException

logger = logging.getLogger(__name__)


def verify_internal_secret(provided_secret: Optional[str], configured_secret: str) -> None:
    """Require a configured >=32-byte shared secret and compare it in constant time.

    Fails closed (503) when the secret is missing or too short, and rejects
    mismatched or absent credentials (401) without disclosing the configured value.
    """
    if not configured_secret or len(configured_secret.strip()) < 32:
        logger.warning("Internal service authentication is not configured")
        raise HTTPException(status_code=503, detail="Internal service authentication is not configured")
    if not provided_secret or not hmac.compare_digest(provided_secret, configured_secret):
        raise HTTPException(status_code=401, detail="Invalid internal service credentials")
