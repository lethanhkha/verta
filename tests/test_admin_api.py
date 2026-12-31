import asyncio
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import backend.admin as admin
import backend.quota as quota
from backend.db import Base
from backend.models import ConversionLog, Plan, Subscription, User
from backend.schemas import AdminPlanConfigUpdate, AdminUserPlanUpdate


def _make_user(
    email: str,
    plan_tier: str = "free",
    is_superuser: bool = False,
    plan_expires_at: datetime | None = None,
    created_at: datetime | None = None,
    display_name: str | None = None,
) -> User:
    return User(
        id=uuid.uuid4(),
        email=email,
        hashed_password="x",
        is_active=True,
        is_superuser=is_superuser,
        is_verified=True,
        display_name=display_name if display_name is not None else email.split("@")[0],
        plan_tier=plan_tier,
        plan_expires_at=plan_expires_at,
        created_at=created_at or datetime.now(timezone.utc),
    )


def _make_log(user: User | None, tool_id: str, total_bytes: int = 100, created_at: datetime | None = None) -> ConversionLog:
    return ConversionLog(
        user_id=user.id if user is not None else None,
        client_key="test-client",
        tool_id=tool_id,
        engine="cloud",
        file_count=1,
        total_bytes=total_bytes,
        status="ok",
        created_at=created_at or datetime.now(timezone.utc),
    )


async def _with_session(db_file: Path, fn):
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        async with maker() as session:
            return await fn(session)
    finally:
        await engine.dispose()


def test_require_admin_user():
    regular = _make_user("regular@verta.dev", plan_tier="free")
    admin_user = _make_user("admin@verta.dev", plan_tier="admin", is_superuser=True)

    with pytest.raises(HTTPException) as exc_none:
        admin.require_admin_user(None)
    assert exc_none.value.status_code == 401

    with pytest.raises(HTTPException) as exc_regular:
        admin.require_admin_user(regular)
    assert exc_regular.value.status_code == 403

    assert admin.require_admin_user(admin_user) is admin_user


def test_admin_overview(tmp_path):
    async def run(session: AsyncSession):
        await quota.seed_default_plans(session)
        now = datetime.now(timezone.utc)
        admin_user = _make_user("admin@verta.dev", plan_tier="admin", is_superuser=True)
        pro_user = _make_user("pro@verta.dev", plan_tier="pro")
        free_user = _make_user("free@verta.dev", plan_tier="free")
        old_user = _make_user(
            "old@verta.dev",
            plan_tier="free",
            created_at=now - timedelta(days=30),
        )
        session.add_all([admin_user, pro_user, free_user, old_user])
        await session.commit()

        session.add_all(
            [
                _make_log(free_user, "webp-to-png", 1000, now),
                _make_log(free_user, "webp-to-png", 500, now),
                _make_log(pro_user, "pdf-merge", 2000, now - timedelta(days=2)),
                _make_log(old_user, "webp-to-png", 300, now - timedelta(days=10)),
            ]
        )
        await session.commit()

        overview = await admin.get_admin_overview(session)
        assert overview.total_users == 4
        assert overview.new_users_7d == 3
        assert overview.jobs_today == 2
        assert overview.jobs_7d == 3
        assert overview.total_bytes == 3800
        assert overview.plans_breakdown == {"admin": 1, "pro": 1, "free": 2}
        assert overview.top_tools[0].tool_id == "webp-to-png"
        assert overview.top_tools[0].count == 3
        assert overview.pro_available is False

    asyncio.run(_with_session(tmp_path / "overview.db", run))


def test_list_admin_users_search_and_filter(tmp_path):
    async def run(session: AsyncSession):
        now = datetime.now(timezone.utc)
        u1 = _make_user("alice@verta.dev", plan_tier="pro", display_name="Alice Pro")
        u2 = _make_user("bob@example.com", plan_tier="free", display_name="Bob Free")
        u3 = _make_user("alicia@verta.dev", plan_tier="free", display_name="Alicia")
        session.add_all([u1, u2, u3])
        await session.commit()
        session.add(_make_log(u1, "tool-a", created_at=now))
        await session.commit()

        all_users = await admin.list_admin_users(session)
        assert all_users.total == 3
        assert len(all_users.items) == 3

        searched = await admin.list_admin_users(session, q="alice")
        assert searched.total == 1
        assert searched.items[0].email == "alice@verta.dev"
        assert searched.items[0].total_jobs == 1
        assert searched.items[0].today_jobs == 1

        by_name = await admin.list_admin_users(session, q="ALICIA")
        assert by_name.total == 1
        assert by_name.items[0].email == "alicia@verta.dev"

        pro_only = await admin.list_admin_users(session, plan_tier="pro")
        assert pro_only.total == 1
        assert pro_only.items[0].email == "alice@verta.dev"

        paged = await admin.list_admin_users(session, limit=1, offset=1)
        assert paged.total == 3
        assert paged.limit == 1
        assert paged.offset == 1
        assert len(paged.items) == 1

        clamped = await admin.list_admin_users(session, limit=1000, offset=-5)
        assert clamped.limit == 100
        assert clamped.offset == 0

    asyncio.run(_with_session(tmp_path / "list.db", run))


def test_update_user_plan_grants_pro_and_logs_subscription(tmp_path):
    async def run(session: AsyncSession):
        await quota.seed_default_plans(session)
        user = _make_user("buyer@verta.dev", plan_tier="free")
        session.add(user)
        await session.commit()

        before = datetime.now(timezone.utc)
        updated = await admin.update_user_plan(
            session, user.id, AdminUserPlanUpdate(plan_tier="pro", expires_days=30)
        )
        after = datetime.now(timezone.utc)

        assert updated.plan_tier == "pro"
        assert updated.plan_expires_at is not None
        expires = updated.plan_expires_at
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        assert before + timedelta(days=30) - timedelta(seconds=5) <= expires <= after + timedelta(days=30) + timedelta(seconds=5)

        res = await session.execute(
            select(Subscription).where(Subscription.user_id == user.id)
        )
        subs = res.scalars().all()
        assert len(subs) == 1
        assert subs[0].plan_code == "pro"
        assert subs[0].status == "active"
        assert subs[0].payment_provider == "admin_grant"
        assert subs[0].started_at is not None
        assert subs[0].expires_at is not None

        # Invalid tier rejected
        with pytest.raises(HTTPException) as exc:
            await admin.update_user_plan(
                session, user.id, AdminUserPlanUpdate(plan_tier="gold")
            )
        assert exc.value.status_code == 400

        # Missing user rejected
        with pytest.raises(HTTPException) as exc_missing:
            await admin.update_user_plan(
                session, uuid.uuid4(), AdminUserPlanUpdate(plan_tier="free")
            )
        assert exc_missing.value.status_code == 404

        # Admin grant sets superuser and clears expiry
        granted_admin = await admin.update_user_plan(
            session, user.id, AdminUserPlanUpdate(plan_tier="admin")
        )
        assert granted_admin.plan_tier == "admin"
        assert granted_admin.is_superuser is True
        assert granted_admin.plan_expires_at is None

    asyncio.run(_with_session(tmp_path / "update_plan.db", run))


def test_expired_pro_auto_downgrades(tmp_path):
    async def run(session: AsyncSession):
        await quota.seed_default_plans(session)
        now = datetime.now(timezone.utc)
        expired_user = _make_user(
            "expired@verta.dev",
            plan_tier="pro",
            plan_expires_at=now - timedelta(days=1),
        )
        session.add(expired_user)
        await session.commit()

        tier = await quota.ensure_active_plan(session, expired_user)
        assert tier == "free"
        assert expired_user.plan_tier == "free"
        assert expired_user.plan_expires_at is None

        # Also verify get_usage_summary triggers downgrade
        expired_user2 = _make_user(
            "expired2@verta.dev",
            plan_tier="pro",
            plan_expires_at=(now - timedelta(hours=1)).replace(tzinfo=None),
        )
        session.add(expired_user2)
        await session.commit()

        usage = await quota.get_usage_summary(session, expired_user2, None)
        assert usage.plan_tier == "free"
        assert usage.daily_limit == 20
        assert expired_user2.plan_tier == "free"
        assert expired_user2.plan_expires_at is None

    asyncio.run(_with_session(tmp_path / "expired.db", run))


def test_update_plan_config(tmp_path):
    async def run(session: AsyncSession):
        await quota.seed_default_plans(session)

        updated = await admin.update_plan_config(
            session,
            "pro",
            AdminPlanConfigUpdate(price_vnd=99000, is_available=True),
        )
        assert updated.code == "pro"
        assert updated.price_vnd == 99000
        assert updated.is_available is True
        assert updated.max_cloud_file_mb == 500
        assert "pro" in {p.code for p in await quota.list_plans_out(session)}

        with pytest.raises(HTTPException) as exc:
            await admin.update_plan_config(
                session, "admin", AdminPlanConfigUpdate(is_available=True)
            )
        assert exc.value.status_code == 400

        with pytest.raises(HTTPException) as exc_missing:
            await admin.update_plan_config(
                session, "nonexistent", AdminPlanConfigUpdate(price_vnd=1)
            )
        assert exc_missing.value.status_code == 404

        stored = await session.get(Plan, "pro")
        assert stored is not None
        assert stored.price_vnd == 99000
        assert stored.is_available is True

    asyncio.run(_with_session(tmp_path / "plan_config.db", run))


def test_admin_api_endpoints_require_auth():
    import uuid
    from fastapi.testclient import TestClient
    from web.app import app

    with TestClient(app) as client:
        assert client.get("/api/admin/overview").status_code == 401
        assert client.get("/api/admin/users").status_code == 401
        assert (
            client.patch(
                f"/api/admin/users/{uuid.uuid4()}/plan",
                json={"plan_tier": "pro", "expires_days": 30},
            ).status_code
            == 401
        )
        assert (
            client.patch(
                "/api/admin/plans/pro",
                json={"is_available": True},
            ).status_code
            == 401
        )
