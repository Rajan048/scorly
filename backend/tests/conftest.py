"""Shared test fixtures using an isolated, ephemeral MongoDB database.

Production Atlas database (`ai_evaluation`) is never touched: each test creates
a uniquely named database on the configured cluster and drops it on teardown.
"""
import asyncio
import os
import secrets
import sys
import uuid
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from motor.motor_asyncio import AsyncIOMotorClient
from beanie import init_beanie

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))
# Test-only override: never sign test tokens with the developer's configured secret.
os.environ["SECRET_KEY"] = "test-only-" + secrets.token_urlsafe(48)

from app.main import app  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.core.rate_limit import limiter  # noqa: E402
from app.models.user import User, OTPVerification  # noqa: E402
from app.models.teacher import Teacher  # noqa: E402
from app.models.subject import Subject  # noqa: E402
from app.models.question_paper import QuestionPaper, Question  # noqa: E402
from app.models.answer_sheet import AnswerSheet, Answer  # noqa: E402
from app.models.evaluation import EvaluationResult  # noqa: E402

MODELS = [
    User, OTPVerification, Teacher, Subject, QuestionPaper,
    Question, AnswerSheet, Answer, EvaluationResult,
]


class TestAPI:
    """Run async HTTP requests and DB coroutines on a single dedicated loop."""

    def __init__(self, runner: asyncio.Runner, client: AsyncClient, db):
        self.runner = runner
        self.client = client
        self.db = db

    def request(self, method: str, url: str, **kwargs):
        return self.runner.run(self.client.request(method, url, **kwargs))

    def get(self, url: str, **kwargs):
        return self.request("GET", url, **kwargs)

    def post(self, url: str, **kwargs):
        return self.request("POST", url, **kwargs)

    def put(self, url: str, **kwargs):
        return self.request("PUT", url, **kwargs)

    def delete(self, url: str, **kwargs):
        return self.request("DELETE", url, **kwargs)

    def run(self, coro):
        return self.runner.run(coro)


@pytest.fixture
def api_client():
    limiter.reset()
    settings = get_settings()
    db_name = f"ai_evaluation_phase0_test_{uuid.uuid4().hex[:12]}"
    motor_client = AsyncIOMotorClient(settings.MONGODB_URL)
    db = motor_client[db_name]

    with asyncio.Runner() as runner:
        runner.run(init_beanie(database=db, document_models=MODELS))
        client = AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver")
        runner.run(client.__aenter__())
        try:
            yield TestAPI(runner, client, db)
        finally:
            runner.run(client.__aexit__(None, None, None))

            async def _cleanup():
                await motor_client.drop_database(db_name)
                motor_client.close()

            runner.run(_cleanup())
            limiter.reset()
