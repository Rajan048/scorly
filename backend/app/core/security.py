"""Security utilities - password hashing and JWT."""
import logging
from datetime import datetime, timedelta
from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials, OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext

from ..config import get_settings

settings = get_settings()
logger = logging.getLogger(__name__)
pwd_context = CryptContext(schemes=["bcrypt", "pbkdf2_sha256"], deprecated="auto")
security = HTTPBearer()
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)

_PLACEHOLDER_SECRETS = {
    "your-super-secret-key-change-in-production",
    "your-secret-key",
    "changeme",
    "change-me",
    "secret",
}


def validate_jwt_secret(secret: str) -> str:
    """Validate JWT signing material; never include the value in errors/logs."""
    normalized = (secret or "").strip()
    if len(normalized.encode("utf-8")) < 32:
        raise ValueError("SECRET_KEY must contain at least 32 bytes")
    if len(set(normalized)) < 12:
        raise ValueError("SECRET_KEY must have sufficient character diversity")
    lowered = normalized.lower()
    if lowered in _PLACEHOLDER_SECRETS or "change-in-production" in lowered or "your-super-secret" in lowered:
        raise ValueError("SECRET_KEY is a known placeholder and must be replaced")
    return normalized


def is_placeholder_secret() -> bool:
    """Report whether configured JWT signing material is missing, weak, or a placeholder."""
    try:
        validate_jwt_secret(settings.SECRET_KEY)
        return False
    except ValueError:
        return True


def _require_secure_secret() -> str:
    """Return a validated JWT signing secret."""
    try:
        return validate_jwt_secret(settings.SECRET_KEY)
    except ValueError as exc:
        raise RuntimeError(str(exc)) from None


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a password against a supported hash (bcrypt or legacy PBKDF2).

    Never falls back to plaintext comparison: malformed or unsupported hashes
    are treated as invalid credentials.
    """
    if not isinstance(plain_password, str) or not isinstance(hashed_password, str):
        return False
    if not plain_password or not hashed_password:
        return False
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except Exception:
        logger.warning("Password verification failed for an unsupported or malformed hash")
        return False


def get_password_hash(password: str) -> str:
    """Hash a password with the configured primary scheme (bcrypt)."""
    return pwd_context.hash(password)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create a signed JWT access token."""
    secret = _require_secure_secret()
    if not data.get("sub"):
        raise ValueError("Token subject is required")
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, secret, algorithm=settings.ALGORITHM)


def decode_token(token: str) -> Optional[dict]:
    """Decode and validate a signed JWT, requiring exp and sub claims."""
    try:
        payload = jwt.decode(
            token,
            _require_secure_secret(),
            algorithms=[settings.ALGORITHM],
        )
        # python-jose does not enforce `options={"require": ...}`; check explicitly.
        if "exp" not in payload:
            return None
        if not isinstance(payload.get("sub"), str) or not payload["sub"]:
            return None
        return payload
    except (JWTError, ValueError, RuntimeError):
        return None


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    token: Optional[str] = Depends(oauth2_scheme)
) -> dict:
    """Get current user from JWT token."""
    token_str = None
    if credentials:
        token_str = credentials.credentials
    elif token:
        token_str = token

    if not token_str:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_token(token_str)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return payload


def require_role(allowed_roles: list[str]):
    """Dependency to require specific roles."""
    async def role_checker(user: dict = Depends(get_current_user)) -> dict:
        if user.get("role") not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions"
            )
        return user
    return role_checker
