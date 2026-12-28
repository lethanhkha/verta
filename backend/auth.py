import uuid
from typing import Optional

from fastapi import Depends, Request
from fastapi_users import BaseUserManager, FastAPIUsers, UUIDIDMixin
from fastapi_users.authentication import (
    AuthenticationBackend,
    BearerTransport,
    CookieTransport,
    JWTStrategy,
)
from fastapi_users.db import SQLAlchemyUserDatabase
from fastapi_users.password import PasswordHelper
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from sqlalchemy.ext.asyncio import AsyncSession

from backend.config import ADMIN_EMAILS, COOKIE_NAME, COOKIE_SECURE, JWT_LIFETIME_SECONDS, JWT_SECRET
from backend.db import get_async_session
from backend.models import User

# Explicitly enforce Argon2id as recommended by OWASP
_password_hash = PasswordHash((Argon2Hasher(),))
_password_helper = PasswordHelper(_password_hash)


async def get_user_db(session: AsyncSession = Depends(get_async_session)):
    yield SQLAlchemyUserDatabase(session, User)


class UserManager(UUIDIDMixin, BaseUserManager[User, uuid.UUID]):
    reset_password_token_secret = JWT_SECRET
    verification_token_secret = JWT_SECRET

    async def on_after_register(self, user: User, request: Optional[Request] = None):
        if user.email.lower() in ADMIN_EMAILS:
            await self.user_db.update(user, {"plan_tier": "admin", "is_superuser": True})
        return None


async def get_user_manager(user_db=Depends(get_user_db)):
    yield UserManager(user_db, password_helper=_password_helper)


def get_jwt_strategy() -> JWTStrategy:
    return JWTStrategy(secret=JWT_SECRET, lifetime_seconds=JWT_LIFETIME_SECONDS)


# Transport 1: HttpOnly cookie for Web app (XSS-resistant)
cookie_transport = CookieTransport(
    cookie_name=COOKIE_NAME,
    cookie_max_age=JWT_LIFETIME_SECONDS,
    cookie_httponly=True,
    cookie_secure=COOKIE_SECURE,
    cookie_samesite="lax",
)

cookie_backend = AuthenticationBackend(
    name="cookie",
    transport=cookie_transport,
    get_strategy=get_jwt_strategy,
)

# Transport 2: Bearer JWT for Desktop app (stored in OS Keyring)
bearer_transport = BearerTransport(tokenUrl="/api/auth/jwt/login")

bearer_backend = AuthenticationBackend(
    name="jwt",
    transport=bearer_transport,
    get_strategy=get_jwt_strategy,
)

fastapi_users = FastAPIUsers[User, uuid.UUID](
    get_user_manager,
    [cookie_backend, bearer_backend],
)

current_active_user = fastapi_users.current_user(active=True)
current_optional_user = fastapi_users.current_user(active=True, optional=True)
