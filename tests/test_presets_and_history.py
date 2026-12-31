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

import backend.presets_history as ph
from backend.db import Base
from backend.models import ConversionLog, User
from backend.schemas import PresetCreate, PresetUpdate


def _make_user(email: str, plan_tier: str = "free") -> User:
    return User(
        id=uuid.uuid4(),
        email=email,
        hashed_password="x",
        is_active=True,
        is_superuser=False,
        is_verified=True,
        display_name=email.split("@")[0],
        plan_tier=plan_tier,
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


def test_preset_crud_and_filters(tmp_path):
    async def run(session: AsyncSession):
        user = _make_user("a@verta.dev")
        session.add(user)
        await session.commit()

        p1 = await ph.create_preset(
            session,
            user,
            PresetCreate(name="PNG nền trong", tool_id="webp-to-png", config={"quality": 90}),
        )
        p2 = await ph.create_preset(
            session,
            user,
            PresetCreate(
                name="MP4 1080p",
                tool_id="video-to-mp4",
                config={"crf": 23},
                is_pinned=True,
            ),
        )
        assert p1.config == {"quality": 90}

        listed = await ph.list_presets(session, user)
        # Pinned first
        assert [p.id for p in listed] == [p2.id, p1.id]

        filtered = await ph.list_presets(session, user, tool_id="webp-to-png")
        assert len(filtered) == 1 and filtered[0].id == p1.id

        # Pin/unpin update
        updated = await ph.update_preset(
            session, user, p1.id, PresetUpdate(is_pinned=True, name="PNG trong")
        )
        assert updated.is_pinned is True
        assert updated.name == "PNG trong"

        updated2 = await ph.update_preset(
            session, user, p2.id, PresetUpdate(is_pinned=False)
        )
        assert updated2.is_pinned is False
        listed2 = await ph.list_presets(session, user)
        # Both pinned by ordering of updated_at: p1 (pinned) first
        assert listed2[0].id == p1.id

        await ph.delete_preset(session, user, p1.id)
        remaining = await ph.list_presets(session, user)
        assert [p.id for p in remaining] == [p2.id]

        with pytest.raises(HTTPException) as exc:
            await ph.delete_preset(session, user, p1.id)
        assert exc.value.status_code == 404

    asyncio.run(_with_session(tmp_path / "crud.db", run))


def test_config_size_limit(tmp_path):
    async def run(session: AsyncSession):
        user = _make_user("big@verta.dev")
        session.add(user)
        await session.commit()

        oversized = {"data": "x" * (ph.MAX_PRESET_CONFIG_BYTES + 1)}
        with pytest.raises(HTTPException) as exc:
            await ph.create_preset(
                session,
                user,
                PresetCreate(name="Too big", tool_id="tool-x", config=oversized),
            )
        assert exc.value.status_code == 400

        ok = await ph.create_preset(
            session,
            user,
            PresetCreate(name="Small", tool_id="tool-x", config={"a": 1}),
        )
        with pytest.raises(HTTPException) as exc2:
            await ph.update_preset(session, user, ok.id, PresetUpdate(config=oversized))
        assert exc2.value.status_code == 400

    asyncio.run(_with_session(tmp_path / "size.db", run))


def test_preset_isolation_between_users(tmp_path):
    async def run(session: AsyncSession):
        user_a = _make_user("a@verta.dev")
        user_b = _make_user("b@verta.dev")
        session.add_all([user_a, user_b])
        await session.commit()

        preset = await ph.create_preset(
            session, user_a, PresetCreate(name="A preset", tool_id="tool-a")
        )

        assert await ph.list_presets(session, user_b) == []
        with pytest.raises(HTTPException) as exc:
            await ph.update_preset(session, user_b, preset.id, PresetUpdate(name="hack"))
        assert exc.value.status_code == 404
        with pytest.raises(HTTPException) as exc2:
            await ph.delete_preset(session, user_b, preset.id)
        assert exc2.value.status_code == 404

    asyncio.run(_with_session(tmp_path / "iso.db", run))


def test_free_max_presets_limit(tmp_path, monkeypatch):
    monkeypatch.setattr(ph, "FREE_MAX_PRESETS", 2)

    async def run(session: AsyncSession):
        free_user = _make_user("free@verta.dev", plan_tier="free")
        pro_user = _make_user("pro@verta.dev", plan_tier="pro")
        session.add_all([free_user, pro_user])
        await session.commit()

        await ph.create_preset(session, free_user, PresetCreate(name="P1", tool_id="t"))
        await ph.create_preset(session, free_user, PresetCreate(name="P2", tool_id="t"))
        with pytest.raises(HTTPException) as exc:
            await ph.create_preset(session, free_user, PresetCreate(name="P3", tool_id="t"))
        assert exc.value.status_code == 400

        # Pro bypasses limit
        for i in range(4):
            await ph.create_preset(session, pro_user, PresetCreate(name=f"Pro {i}", tool_id="t"))
        assert len(await ph.list_presets(session, pro_user)) == 4

    asyncio.run(_with_session(tmp_path / "limit.db", run))


def test_history_listing_and_clear_isolation(tmp_path):
    async def run(session: AsyncSession):
        user_a = _make_user("a@verta.dev")
        user_b = _make_user("b@verta.dev")
        session.add_all([user_a, user_b])
        await session.commit()

        base_time = datetime.now(timezone.utc)
        logs_a = [
            ConversionLog(
                user_id=user_a.id,
                client_key="ka",
                tool_id="webp-to-png",
                engine="local",
                file_count=1,
                total_bytes=1000,
                status="ok",
                input_filename="a.webp",
                output_format="png",
                duration_ms=120,
                created_at=base_time - timedelta(minutes=3),
            ),
            ConversionLog(
                user_id=user_a.id,
                client_key="ka",
                tool_id="pdf-to-docx",
                engine="cloud",
                file_count=2,
                total_bytes=2000,
                status="error",
                input_filename="a.pdf",
                output_format="docx",
                duration_ms=500,
                error_message="boom",
                created_at=base_time - timedelta(minutes=2),
            ),
            ConversionLog(
                user_id=user_a.id,
                client_key="ka",
                tool_id="webp-to-png",
                engine="local",
                file_count=1,
                total_bytes=3000,
                status="ok",
                created_at=base_time - timedelta(minutes=1),
            ),
        ]
        log_b = ConversionLog(
            user_id=user_b.id,
            client_key="kb",
            tool_id="webp-to-png",
            engine="local",
            file_count=1,
            total_bytes=999,
            status="ok",
            created_at=base_time,
        )
        session.add_all([*logs_a, log_b])
        await session.commit()

        listed = await ph.list_user_history(session, user_a)
        assert listed.total == 3
        assert len(listed.items) == 3
        # Ordered created_at desc
        assert listed.items[0].tool_id == "webp-to-png" and listed.items[0].total_bytes == 3000
        assert listed.items[1].error_message == "boom"
        assert listed.items[1].input_filename == "a.pdf"
        assert listed.items[0].input_filename is None

        filtered = await ph.list_user_history(session, user_a, tool_id="webp-to-png")
        assert filtered.total == 2
        assert all(i.tool_id == "webp-to-png" for i in filtered.items)

        # clamp limit/offset
        clamped = await ph.list_user_history(session, user_a, limit=999, offset=-5)
        assert clamped.limit == 100 and clamped.offset == 0
        low = await ph.list_user_history(session, user_a, limit=0, offset=1)
        assert low.limit == 1 and low.offset == 1 and len(low.items) == 1

        deleted = await ph.clear_user_history(session, user_a)
        assert deleted == 3
        assert (await ph.list_user_history(session, user_a)).total == 0

        # User B history untouched
        b_hist = await ph.list_user_history(session, user_b)
        assert b_hist.total == 1
        res = await session.execute(select(ConversionLog).where(ConversionLog.user_id == user_b.id))
        assert len(res.scalars().all()) == 1

    asyncio.run(_with_session(tmp_path / "history.db", run))


def test_presets_and_history_api_require_auth():
    from fastapi.testclient import TestClient
    from web.app import app

    with TestClient(app) as client:
        assert client.get("/api/presets").status_code == 401
        assert client.post("/api/presets", json={"name": "Test", "tool_id": "image"}).status_code == 401
        assert client.get("/api/history").status_code == 401
        assert client.delete("/api/history").status_code == 401
