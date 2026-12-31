import json
import uuid
from typing import List, Optional

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.models import ConversionLog, User, UserPreset, utcnow
from backend.quota import is_admin_user
from backend.schemas import (
    HistoryItemOut,
    HistoryListOut,
    PresetCreate,
    PresetOut,
    PresetUpdate,
)

MAX_PRESET_CONFIG_BYTES = 16 * 1024
FREE_MAX_PRESETS = 50


def _serialize_and_validate_config(config: dict) -> str:
    serialized = json.dumps(config, ensure_ascii=False, separators=(",", ":"))
    if len(serialized.encode("utf-8")) > MAX_PRESET_CONFIG_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"Preset config vượt quá giới hạn {MAX_PRESET_CONFIG_BYTES} bytes.",
        )
    return serialized


def _preset_to_out(preset: UserPreset) -> PresetOut:
    try:
        config = json.loads(preset.config_json or "{}")
        if not isinstance(config, dict):
            config = {}
    except json.JSONDecodeError:
        config = {}
    return PresetOut(
        id=preset.id,
        name=preset.name,
        tool_id=preset.tool_id,
        config=config,
        is_pinned=preset.is_pinned,
        created_at=preset.created_at,
        updated_at=preset.updated_at,
    )


async def list_presets(
    session: AsyncSession,
    user: User,
    tool_id: Optional[str] = None,
) -> List[PresetOut]:
    stmt = select(UserPreset).where(UserPreset.user_id == user.id)
    if tool_id is not None:
        stmt = stmt.where(UserPreset.tool_id == tool_id)
    stmt = stmt.order_by(UserPreset.is_pinned.desc(), UserPreset.updated_at.desc())
    res = await session.execute(stmt)
    return [_preset_to_out(p) for p in res.scalars().all()]


async def create_preset(
    session: AsyncSession,
    user: User,
    payload: PresetCreate,
) -> PresetOut:
    if not is_admin_user(user) and user.plan_tier != "pro":
        res = await session.execute(
            select(func.count(UserPreset.id)).where(UserPreset.user_id == user.id)
        )
        count = int(res.scalar_one() or 0)
        if count >= FREE_MAX_PRESETS:
            raise HTTPException(
                status_code=400,
                detail=f"Gói Free chỉ lưu tối đa {FREE_MAX_PRESETS} preset. "
                "Nâng cấp Pro để lưu không giới hạn.",
            )

    now = utcnow()
    preset = UserPreset(
        user_id=user.id,
        name=payload.name,
        tool_id=payload.tool_id,
        config_json=_serialize_and_validate_config(payload.config),
        is_pinned=payload.is_pinned,
        created_at=now,
        updated_at=now,
    )
    session.add(preset)
    await session.commit()
    await session.refresh(preset)
    return _preset_to_out(preset)


async def _get_owned_preset(
    session: AsyncSession,
    user: User,
    preset_id: uuid.UUID,
) -> UserPreset:
    res = await session.execute(
        select(UserPreset).where(
            UserPreset.id == preset_id,
            UserPreset.user_id == user.id,
        )
    )
    preset = res.scalar_one_or_none()
    if preset is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy preset.")
    return preset


async def update_preset(
    session: AsyncSession,
    user: User,
    preset_id: uuid.UUID,
    payload: PresetUpdate,
) -> PresetOut:
    preset = await _get_owned_preset(session, user, preset_id)
    data = payload.model_dump(exclude_unset=True)
    if data.get("name") is not None:
        preset.name = data["name"]
    if data.get("tool_id") is not None:
        preset.tool_id = data["tool_id"]
    if "config" in data and data["config"] is not None:
        preset.config_json = _serialize_and_validate_config(data["config"])
    if data.get("is_pinned") is not None:
        preset.is_pinned = data["is_pinned"]
    preset.updated_at = utcnow()
    await session.commit()
    await session.refresh(preset)
    return _preset_to_out(preset)


async def delete_preset(
    session: AsyncSession,
    user: User,
    preset_id: uuid.UUID,
) -> None:
    preset = await _get_owned_preset(session, user, preset_id)
    await session.delete(preset)
    await session.commit()


async def list_user_history(
    session: AsyncSession,
    user: User,
    tool_id: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> HistoryListOut:
    limit = max(1, min(100, int(limit)))
    offset = max(0, int(offset))

    base = select(ConversionLog).where(ConversionLog.user_id == user.id)
    count_stmt = select(func.count(ConversionLog.id)).where(ConversionLog.user_id == user.id)
    if tool_id is not None:
        base = base.where(ConversionLog.tool_id == tool_id)
        count_stmt = count_stmt.where(ConversionLog.tool_id == tool_id)

    total_res = await session.execute(count_stmt)
    total = int(total_res.scalar_one() or 0)

    res = await session.execute(
        base.order_by(ConversionLog.created_at.desc()).limit(limit).offset(offset)
    )
    items = [
        HistoryItemOut(
            id=log.id,
            tool_id=log.tool_id,
            engine=log.engine,
            file_count=log.file_count,
            total_bytes=log.total_bytes,
            status=log.status,
            input_filename=log.input_filename,
            output_format=log.output_format,
            duration_ms=log.duration_ms,
            error_message=log.error_message,
            created_at=log.created_at,
        )
        for log in res.scalars().all()
    ]
    return HistoryListOut(items=items, total=total, limit=limit, offset=offset)


async def clear_user_history(session: AsyncSession, user: User) -> int:
    res = await session.execute(
        delete(ConversionLog).where(ConversionLog.user_id == user.id)
    )
    await session.commit()
    return int(res.rowcount or 0)
