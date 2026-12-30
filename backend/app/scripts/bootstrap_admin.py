"""One-time CLI-only initial administrator bootstrap.

Run from the backend directory with `python -m app.scripts.bootstrap_admin`.
This command is intentionally not registered as an HTTP endpoint.
"""
import asyncio
import getpass
import logging
import os
import re
import sys
from datetime import datetime
from typing import Optional

from email_validator import EmailNotValidError, validate_email
from pymongo.errors import DuplicateKeyError

from app.config import get_settings
from app.core.security import get_password_hash, validate_jwt_secret
import app.database as database_module
from app.models.user import User

logger = logging.getLogger(__name__)


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def validate_admin_password(password: str) -> None:
    """Require strong credentials compatible with bcrypt's 72-byte limit."""
    if not isinstance(password, str) or not 12 <= len(password) <= 72:
        raise ValueError("Password must be 12-72 characters")
    if len(password.encode("utf-8")) > 72:
        raise ValueError("Password must be at most 72 UTF-8 bytes")
    if not re.search(r"[a-z]", password) or not re.search(r"[A-Z]", password):
        raise ValueError("Password must include uppercase and lowercase letters")
    if not re.search(r"\d", password) or not re.search(r"[^A-Za-z0-9]", password):
        raise ValueError("Password must include a number and a symbol")


def read_credentials() -> tuple[str, str]:
    """Read bootstrap values from env or hidden interactive prompts."""
    email = os.getenv("BOOTSTRAP_ADMIN_EMAIL") or ""
    password = os.getenv("BOOTSTRAP_ADMIN_PASSWORD") or ""
    if not email:
        if not sys.stdin.isatty():
            raise ValueError("Set BOOTSTRAP_ADMIN_EMAIL or run interactively")
        email = input("Initial administrator email: ")
    if not password:
        if not sys.stdin.isatty():
            raise ValueError("Set BOOTSTRAP_ADMIN_PASSWORD or run interactively")
        password = getpass.getpass("Initial administrator password: ")
        confirm = getpass.getpass("Confirm administrator password: ")
        if password != confirm:
            raise ValueError("Passwords do not match")
    return normalize_email(email), password


async def create_initial_admin(database, email: str, password: str) -> User:
    """Create exactly one initial admin under a fail-closed atomic database lock."""
    validate_jwt_secret(get_settings().SECRET_KEY)
    try:
        normalized_email = validate_email(normalize_email(email), check_deliverability=False).normalized
    except EmailNotValidError:
        raise ValueError("A valid administrator email is required") from None
    validate_admin_password(password)

    admins = await User.find(User.role == "admin").to_list()
    if admins:
        raise RuntimeError("An administrator already exists; bootstrap refused")

    locks = database["_bootstrap_locks"]
    try:
        # MongoDB's unique _id insert serializes competing CLI invocations.
        await locks.insert_one({"_id": "initial_super_admin", "created_at": datetime.utcnow()})
    except DuplicateKeyError:
        raise RuntimeError("Administrator bootstrap has already been claimed; refusing duplicate run") from None

    try:
        # Recheck after acquiring the lock for processes that began concurrently.
        if await User.find(User.role == "admin").count():
            raise RuntimeError("An administrator already exists; bootstrap refused")
        if await User.find_one({"email": {"$regex": f"^{re.escape(normalized_email)}$", "$options": "i"}}):
            raise RuntimeError("That email address is already registered")

        user = User(
            name="Super Admin",
            email=normalized_email,
            password=get_password_hash(password),
            role="admin",
        )
        try:
            await user.insert()
        except DuplicateKeyError:
            raise RuntimeError("That email address is already registered") from None
        return user
    except Exception:
        # On an ordinary failure, release the claim. A process crash leaves a
        # lock behind deliberately: fail closed and require operator review.
        await locks.delete_one({"_id": "initial_super_admin"})
        raise


async def run_bootstrap(email: Optional[str] = None, password: Optional[str] = None) -> None:
    """Validate config, initialize DB, then perform the one-time operation."""
    validate_jwt_secret(get_settings().SECRET_KEY)
    if email is None or password is None:
        email, password = read_credentials()
    await database_module.init_db()
    db = database_module.client[get_settings().MONGODB_DB_NAME]
    await create_initial_admin(db, email, password)


def main() -> int:
    try:
        # Fail before prompting for credentials if configuration is insecure.
        validate_jwt_secret(get_settings().SECRET_KEY)
        email, password = read_credentials()
        asyncio.run(run_bootstrap(email, password))
    except (ValueError, RuntimeError) as exc:
        print(f"Bootstrap refused: {exc}", file=sys.stderr)
        return 1
    except DuplicateKeyError:
        print("Bootstrap refused: the email address is already registered", file=sys.stderr)
        return 1
    except Exception:
        logger.exception("Administrator bootstrap failed")
        print("Bootstrap failed. Check server logs for a redacted diagnostic.", file=sys.stderr)
        return 1

    print("Initial administrator created successfully.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
