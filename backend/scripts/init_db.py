"""Local-only Beanie/database initialization utility (creates no users)."""
import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings
from app.database import init_db
from app.scripts.demo_safety import require_local_database


async def initialize_local_database() -> None:
    await init_db()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--allow-local-init", action="store_true",
        help="explicitly allow model/index initialization against a local MongoDB only",
    )
    args = parser.parse_args()
    if not args.allow_local_init:
        parser.error("pass --allow-local-init; this utility never creates an administrator")
    try:
        require_local_database(get_settings().MONGODB_URL)
        asyncio.run(initialize_local_database())
    except ValueError as exc:
        print(f"Initialization refused: {exc}", file=sys.stderr)
        return 1
    print("Local database models initialized; no users were created.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
