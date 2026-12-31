import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import current_optional_user
from backend.models import ConversionLog, Plan, Subscription, User, utcnow
from backend.quota import is_admin_user
from backend.schemas import (
    AdminOverviewOut,
    AdminPlanConfigUpdate,
    AdminTopToolOut,
    AdminUserItemOut,
    AdminUserListOut,
    AdminUserPlanUpdate,
    PlanOut,
)


def _today_start_utc() -> datetime:
    now = datetime.now(timezone.utc)
    return datetime(now.year, now.month, now.day, tzinfo=timezone.utc)


def require_admin_user(user: Optional[User] = Depends(current_optional_user)) -> User:
    if user is None:
        raise HTTPException(status_code=401, detail="Vui lòng đăng nhập.")
    if not is_admin_user(user):
        raise HTTPException(status_code=403, detail="Chỉ quản trị viên mới có quyền truy cập.")
    return user


async def get_admin_overview(session: AsyncSession) -> AdminOverviewOut:
    now = utcnow()
    seven_days_ago = now - timedelta(days=7)
    today = _today_start_utc()

    total_users = int(
        (await session.execute(select(func.count(User.id)))).scalar_one() or 0
    )
    new_users_7d = int(
        (
            await session.execute(
                select(func.count(User.id)).where(User.created_at >= seven_days_ago)
            )
        ).scalar_one()
        or 0
    )

    jobs_today = int(
        (
            await session.execute(
                select(func.count(ConversionLog.id)).where(ConversionLog.created_at >= today)
            )
        ).scalar_one()
        or 0
    )
    jobs_7d = int(
        (
            await session.execute(
                select(func.count(ConversionLog.id)).where(
                    ConversionLog.created_at >= seven_days_ago
                )
            )
        ).scalar_one()
        or 0
    )
    total_bytes = int(
        (
            await session.execute(
                select(func.coalesce(func.sum(ConversionLog.total_bytes), 0))
            )
        ).scalar_one()
        or 0
    )

    breakdown_res = await session.execute(
        select(User.plan_tier, func.count(User.id)).group_by(User.plan_tier)
    )
    plans_breakdown = {str(tier): int(count) for tier, count in breakdown_res.all()}

    top_res = await session.execute(
        select(ConversionLog.tool_id, func.count(ConversionLog.id).label("cnt"))
        .group_by(ConversionLog.tool_id)
        .order_by(func.count(ConversionLog.id).desc())
        .limit(5)
    )
    top_tools = [
        AdminTopToolOut(tool_id=str(tool_id), count=int(cnt))
        for tool_id, cnt in top_res.all()
    ]

    pro_plan = await session.get(Plan, "pro")
    return AdminOverviewOut(
        total_users=total_users,
        new_users_7d=new_users_7d,
        jobs_today=jobs_today,
        jobs_7d=jobs_7d,
        total_bytes=total_bytes,
        plans_breakdown=plans_breakdown,
        top_tools=top_tools,
        pro_available=bool(pro_plan.is_available) if pro_plan is not None else False,
    )


async def _job_counts_for_users(
    session: AsyncSession, user_ids: list[uuid.UUID]
) -> tuple[dict[uuid.UUID, int], dict[uuid.UUID, int]]:
    if not user_ids:
        return {}, {}
    today = _today_start_utc()
    total_rows = await session.execute(
        select(ConversionLog.user_id, func.count(ConversionLog.id))
        .where(ConversionLog.user_id.in_(user_ids))
        .group_by(ConversionLog.user_id)
    )
    total_map = {uid: int(cnt) for uid, cnt in total_rows.all() if uid is not None}

    today_rows = await session.execute(
        select(ConversionLog.user_id, func.count(ConversionLog.id))
        .where(ConversionLog.user_id.in_(user_ids), ConversionLog.created_at >= today)
        .group_by(ConversionLog.user_id)
    )
    today_map = {uid: int(cnt) for uid, cnt in today_rows.all() if uid is not None}
    return total_map, today_map


def _user_item(user: User, total_jobs: int = 0, today_jobs: int = 0) -> AdminUserItemOut:
    return AdminUserItemOut(
        id=user.id,
        email=user.email,
        display_name=user.display_name or "",
        plan_tier=user.plan_tier,
        plan_expires_at=user.plan_expires_at,
        is_superuser=bool(user.is_superuser),
        total_jobs=total_jobs,
        today_jobs=today_jobs,
        created_at=user.created_at,
    )


async def list_admin_users(
    session: AsyncSession,
    q: Optional[str] = None,
    plan_tier: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> AdminUserListOut:
    limit = max(1, min(100, int(limit)))
    offset = max(0, int(offset))

    filters = []
    if q and q.strip():
        pattern = f"%{q.strip().lower()}%"
        filters.append(
            or_(
                func.lower(User.email).like(pattern),
                func.lower(func.coalesce(User.display_name, "")).like(pattern),
            )
        )
    if plan_tier:
        filters.append(User.plan_tier == plan_tier)

    count_stmt = select(func.count(User.id))
    if filters:
        count_stmt = count_stmt.where(*filters)
    total = int((await session.execute(count_stmt)).scalar_one() or 0)

    stmt = select(User)
    if filters:
        stmt = stmt.where(*filters)
    stmt = stmt.order_by(User.created_at.desc(), User.email.asc()).limit(limit).offset(offset)
    users = (await session.execute(stmt)).scalars().all()

    total_map, today_map = await _job_counts_for_users(session, [u.id for u in users])
    items = [
        _user_item(u, total_map.get(u.id, 0), today_map.get(u.id, 0)) for u in users
    ]
    return AdminUserListOut(items=items, total=total, limit=limit, offset=offset)


async def update_user_plan(
    session: AsyncSession,
    target_user_id: uuid.UUID,
    payload: AdminUserPlanUpdate,
) -> AdminUserItemOut:
    if payload.plan_tier not in {"free", "pro", "admin"}:
        raise HTTPException(status_code=400, detail="Gói không hợp lệ.")

    user = await session.get(User, target_user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy người dùng.")

    now = utcnow()
    if payload.plan_tier == "free":
        user.plan_tier = "free"
        user.plan_expires_at = None
        user.is_superuser = False
    elif payload.plan_tier == "pro":
        user.plan_tier = "pro"
        user.plan_expires_at = (
            now + timedelta(days=payload.expires_days) if payload.expires_days else None
        )
    else:
        user.plan_tier = "admin"
        user.is_superuser = True
        user.plan_expires_at = None

    session.add(
        Subscription(
            user_id=user.id,
            plan_code=payload.plan_tier,
            status="active",
            payment_provider="admin_grant",
            started_at=now,
            expires_at=user.plan_expires_at,
        )
    )
    await session.commit()
    await session.refresh(user)

    total_map, today_map = await _job_counts_for_users(session, [user.id])
    return _user_item(user, total_map.get(user.id, 0), today_map.get(user.id, 0))


async def update_plan_config(
    session: AsyncSession,
    plan_code: str,
    payload: AdminPlanConfigUpdate,
) -> PlanOut:
    if plan_code == "admin" and payload.is_available is True:
        raise HTTPException(status_code=400, detail="Không thể mở bán gói Admin.")

    plan = await session.get(Plan, plan_code)
    if plan is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy gói.")

    data = payload.model_dump(exclude_unset=True)
    for field, value in data.items():
        if value is not None:
            setattr(plan, field, value)
    await session.commit()
    await session.refresh(plan)

    try:
        features = json.loads(plan.features_json or "[]")
    except json.JSONDecodeError:
        features = []
    return PlanOut(
        code=plan.code,
        name=plan.name,
        price_vnd=plan.price_vnd,
        max_cloud_file_mb=plan.max_cloud_file_mb,
        daily_cloud_jobs=plan.daily_cloud_jobs,
        is_available=plan.is_available,
        features=features,
    )
