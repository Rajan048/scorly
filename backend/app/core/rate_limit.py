"""In-memory sliding-window rate limiter for authentication endpoints.

Compatible with the current single-process FastAPI deployment (no Redis).
State is per-process; a shared store is required if the API is scaled to
multiple processes.
"""
from collections import deque
import threading
import time
from typing import Deque, Dict

from fastapi import HTTPException, Request


class RateLimiter:
    def __init__(self) -> None:
        self._buckets: Dict[str, Deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, window_seconds: int) -> bool:
        """Return True if the request is allowed, False if the limit is exceeded."""
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            # Prevent unbounded memory growth from idle keys.
            if len(self._buckets) > 10000:
                self._buckets = {
                    k: v for k, v in self._buckets.items() if v and v[-1] > cutoff
                }
            bucket = self._buckets.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                return False
            bucket.append(now)
            return True

    def reset(self) -> None:
        """Clear all state (mainly for tests)."""
        with self._lock:
            self._buckets.clear()


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    """Client IP (X-Forwarded-For is ignored to prevent spoofing)."""
    return request.client.host if request.client else "unknown"


def rate_limit_dependency(scope: str, limit: int, window_seconds: int):
    """FastAPI dependency enforcing a sliding-window limit per client IP."""
    async def dependency(request: Request) -> None:
        key = f"{scope}:{client_ip(request)}"
        if not limiter.check(key, limit, window_seconds):
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please try again later.",
            )
    return dependency
