import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

# Detect cloud deployment (Docker / Linux server sets NO_BROWSER=1)
IS_CLOUD_DEPLOYMENT = os.environ.get("NO_BROWSER", "0").lower() in ("1", "true", "yes")

# Database URL: SQLite locally/for tests, PostgreSQL (asyncpg) on VPS production
DEFAULT_SQLITE_PATH = BASE_DIR / "verta_local.db"
DATABASE_URL = os.environ.get(
    "DATABASE_URL",
    f"sqlite+aiosqlite:///{DEFAULT_SQLITE_PATH.as_posix()}",
)

# Normalize postgresql:// to postgresql+asyncpg:// if needed
if DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+asyncpg://", 1)
elif DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+asyncpg://", 1)

# JWT secret — production MUST provide JWT_SECRET via .env
_env_secret = os.environ.get("JWT_SECRET", "").strip()
if _env_secret:
    JWT_SECRET = _env_secret
else:
    # Deterministic dev-only fallback on localhost so local restarts keep dev sessions predictable
    JWT_SECRET = "verta-dev-local-only-secret-change-in-production" if not IS_CLOUD_DEPLOYMENT else secrets.token_hex(32)

JWT_LIFETIME_SECONDS = int(os.environ.get("JWT_LIFETIME_SECONDS", str(7 * 24 * 3600)))

# Cookies must be Secure over HTTPS in production
COOKIE_NAME = os.environ.get("COOKIE_NAME", "verta_auth")
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "1" if IS_CLOUD_DEPLOYMENT else "0").lower() in (
    "1",
    "true",
    "yes",
)

# Free / Guest Cloud limits (Local / WASM engine is always unlimited)
FREE_DAILY_CLOUD_JOBS = int(os.environ.get("FREE_DAILY_CLOUD_JOBS", "20"))
FREE_MAX_CLOUD_FILE_MB = int(os.environ.get("FREE_MAX_CLOUD_FILE_MB", "50"))
PRO_MAX_CLOUD_FILE_MB = int(os.environ.get("PRO_MAX_CLOUD_FILE_MB", "500"))

# Admin accounts (auto-assigned plan_tier='admin' & unlimited Cloud quota)
ADMIN_EMAILS = {
    e.strip().lower()
    for e in os.environ.get("ADMIN_EMAILS", "thanhkhale911@gmail.com").split(",")
    if e.strip()
}

# Optional Redis URL for rate limiting / shared cache
REDIS_URL = os.environ.get("REDIS_URL", "").strip()

# Allowed CORS origins (regex supports localhost dev, Tauri WebView, and production domain)
CORS_ORIGIN_REGEX = os.environ.get(
    "CORS_ORIGIN_REGEX",
    r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$|^https://convert\.lethanhkha\.id\.vn$|^tauri://localhost$|^https?://tauri\.localhost$",
)
