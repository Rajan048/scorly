"""Application configuration."""
from pathlib import Path
import ipaddress
import re
from urllib.parse import urlsplit

from pydantic import field_validator
from pydantic_settings import BaseSettings

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"



class Settings(BaseSettings):
    """Application settings loaded from environment variables."""
    
    # App
    APP_NAME: str = "AI Answer Sheet Evaluation"
    DEBUG: bool = False
    
    # Database - MongoDB (required; never fall back to a local database)
    MONGODB_URL: str
    MONGODB_DB_NAME: str = "ai_evaluation"
    
    # JWT (required; reject placeholders in token and bootstrap operations)
    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours
    
    # File Storage
    UPLOAD_DIR: str = "uploads"
    MAX_FILE_SIZE: int = 10 * 1024 * 1024  # 10MB
    ALLOWED_EXTENSIONS: list[str] = [".pdf", ".jpg", ".jpeg", ".png", ".zip"]
    
    # AI Settings
    OPENAI_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    NVIDIA_API_KEY: str = ""
    NVIDIA_MODEL: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    NVIDIA_VISION_MODEL: str = "nvidia/nemotron-3.5-super-vl-120b-a12b"
    AI_PROVIDER: str = "openai"  # openai, gemini, or nvidia
    EVALUATION_MODE: str = "medium"  # lenient, medium, strict
    
    # CORS: comma-separated explicit origins; localhost remains available for development.
    CORS_ALLOWED_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    # EmailJS backend REST API configuration (never expose these in frontend code).
    EMAILJS_SERVICE_ID: str = ""
    EMAILJS_PUBLIC_KEY: str = ""
    EMAILJS_PRIVATE_KEY: str = ""
    EMAILJS_TEMPLATE_PASSWORD_RESET_OTP: str = ""
    EMAILJS_TEMPLATE_EMAIL_VERIFICATION: str = ""
    EMAILJS_TEMPLATE_TEACHER_INVITATION: str = ""
    EMAILJS_TEMPLATE_INSTITUTIONAL_NOTIFICATION: str = ""
    EMAILJS_TEMPLATE_CONTACT: str = ""
    EMAILJS_TIMEOUT_SECONDS: float = 10.0

    # OTP
    OTP_EXPIRE_MINUTES: int = 10
    OTP_LENGTH: int = 6

    # Internal Service Integration (Node.js -> FastAPI)
    INTERNAL_SERVICE_SECRET: str = ""
    CLOUDINARY_DOWNLOAD_HOST: str = "res.cloudinary.com"
    
    @field_validator("CORS_ALLOWED_ORIGINS")
    @classmethod
    def validate_cors_origins(cls, raw: str) -> str:
        """Validate explicit HTTP(S) origins and forbid wildcard configuration."""
        origins = [part.strip() for part in raw.split(",") if part.strip()]
        if not origins:
            raise ValueError("CORS_ALLOWED_ORIGINS must contain at least one origin")
        normalized = []
        for origin in origins:
            if origin == "*" or origin.lower() == "null":
                raise ValueError("Wildcard and null CORS origins are not allowed")
            if any(character.isspace() for character in origin):
                raise ValueError("CORS origins must not contain whitespace")
            try:
                parsed = urlsplit(origin)
            except ValueError as exc:
                raise ValueError("Malformed CORS origin") from exc
            if parsed.scheme not in {"http", "https"} or not parsed.hostname:
                raise ValueError("CORS origins must be absolute http(s) origins")
            if parsed.username or parsed.password or parsed.path not in {"", "/"} or parsed.query or parsed.fragment:
                raise ValueError("CORS origins must not contain credentials, paths, query strings, or fragments")
            host = parsed.hostname.lower()
            try:
                ipaddress.ip_address(host)
            except ValueError:
                domain_pattern = r"(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*"
                if not re.fullmatch(domain_pattern, host):
                    raise ValueError("Invalid CORS origin hostname")
            if parsed.scheme != "https" and host not in {"localhost", "127.0.0.1", "::1"}:
                raise ValueError("Non-local CORS origins must use HTTPS")
            try:
                port = parsed.port
            except ValueError as exc:
                raise ValueError("Invalid CORS origin port") from exc
            display_host = f"[{host}]" if ":" in host else host
            normalized.append(f"{parsed.scheme}://{display_host}" + (f":{port}" if port else ""))
        return ",".join(dict.fromkeys(normalized))

    @property
    def cors_origins(self) -> list[str]:
        return [origin for origin in self.CORS_ALLOWED_ORIGINS.split(",") if origin]

    class Config:
        env_file = str(ENV_FILE)
        case_sensitive = True
        env_file_encoding = "utf-8"
        extra = "ignore"


def get_settings() -> Settings:
    """Return application settings, always reading fresh from .env."""
    return Settings()
