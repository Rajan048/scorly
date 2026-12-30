"""Fail-closed target checks for development-only data utilities."""
from urllib.parse import urlsplit


_ALLOWED_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def require_local_database(uri: str) -> None:
    """Reject Atlas, remote hosts, malformed URIs, and non-MongoDB schemes."""
    try:
        parsed = urlsplit(uri)
        host = (parsed.hostname or "").lower()
    except ValueError:
        raise ValueError("MongoDB URI is malformed") from None
    if parsed.scheme not in {"mongodb", "mongodb+srv"} or host not in _ALLOWED_LOCAL_HOSTS:
        raise ValueError("Development data utilities are restricted to localhost MongoDB")
    if parsed.scheme == "mongodb+srv":
        raise ValueError("SRV MongoDB URIs are not allowed for development data utilities")
