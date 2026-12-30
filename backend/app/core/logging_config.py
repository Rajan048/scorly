"""Shared application logging configuration."""
import logging


def configure_logging() -> None:
    """Configure stdlib logging once at application startup."""
    root = logging.getLogger()
    if root.handlers:
        return
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
