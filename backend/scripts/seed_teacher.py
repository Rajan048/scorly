"""Create a disposable local-only teacher account with an undisclosed random password."""
import argparse
import asyncio
import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import init_db
from app.models.user import User
from app.models.teacher import Teacher
from app.core.security import get_password_hash
from app.config import get_settings
from app.scripts.demo_safety import require_local_database


async def seed(allow_demo_data: bool = False):
    if not allow_demo_data:
        raise ValueError("Pass --allow-demo-data to create a disposable account in local MongoDB")
    require_local_database(get_settings().MONGODB_URL)
    await init_db()

    email = "teacher@test.com"
    password = secrets.token_urlsafe(24)

    # Never replace an existing account.
    existing_user = await User.find_one(User.email == email)
    if existing_user:
        raise ValueError("The local test teacher already exists; refusing to replace it")

    # Create User
    user = User(
        name="Test Teacher",
        email=email,
        password=get_password_hash(password),
        role="teacher",
    )
    await user.insert()

    # Create Teacher profile
    teacher = Teacher(
        user_id=user.id,
        name="Test Teacher",
        email=email,
        subject="Mathematics",
        employee_id="EMP001",
    )
    await teacher.insert()

    print("Disposable local teacher created with an undisclosed random password.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-demo-data", action="store_true")
    args = parser.parse_args()
    if not args.allow_demo_data:
        parser.error("pass --allow-demo-data; remote/Atlas MongoDB targets are refused")
    try:
        asyncio.run(seed(allow_demo_data=True))
    except ValueError as exc:
        print(f"Teacher seeding refused: {exc}", file=sys.stderr)
        raise SystemExit(1)
