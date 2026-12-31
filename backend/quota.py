import hashlib
import json
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.config import (
    ADMIN_EMAILS,
    FREE_DAILY_CLOUD_JOBS,
    FREE_MAX_CLOUD_FILE_MB,
    IS_CLOUD_DEPLOYMENT,
    JWT_SECRET,
    PRO_MAX_CLOUD_FILE_MB,
)
from backend.models import ConversionLog, Plan, User
from backend.schemas import PlanOut, UsageOut


def _default_plans_data():
    return [
        {
            "code": "free",
            "name": "Miễn phí",
            "price_vnd": 0,
            "max_cloud_file_mb": FREE_MAX_CLOUD_FILE_MB,
            "daily_cloud_jobs": FREE_DAILY_CLOUD_JOBS,
            "is_available": True,
            "features_json": json.dumps(
                [
                    "Xử lý Local / WASM không giới hạn",
                    f"Tối đa {FREE_DAILY_CLOUD_JOBS} lượt Cloud mỗi ngày",
                    f"File Cloud tối đa {FREE_MAX_CLOUD_FILE_MB} MB",
                    "Đầy đủ 6 tính năng độc bản",
                ],
                ensure_ascii=False,
            ),
        },
        {
            "code": "pro",
            "name": "Verta Pro",
            "price_vnd": 0,
            "max_cloud_file_mb": PRO_MAX_CLOUD_FILE_MB,
            "daily_cloud_jobs": 0,  # 0 = unlimited
            "is_available": False,  # Coming soon — payments intentionally disabled
            "features_json": json.dumps(
                [
                    "Không giới hạn lượt xử lý Cloud",
                    f"File Cloud tối đa {PRO_MAX_CLOUD_FILE_MB} MB",
                    "Đồng bộ lịch sử & preset giữa Web và Desktop",
                    "Ưu tiên hàng đợi Cloud tốc độ cao",
                ],
                ensure_ascii=False,
            ),
        },
        {
            "code": "admin",
            "name": "Admin",
            "price_vnd": 0,
            "max_cloud_file_mb": 0,  # 0 = unlimited
            "daily_cloud_jobs": 0,  # 0 = unlimited
            "is_available": False,
            "features_json": json.dumps(
                [
                    "Toàn quyền quản trị hệ thống",
                    "Không giới hạn lượt & dung lượng Cloud",
                    "Xử lý Local / WASM không giới hạn",
                ],
                ensure_ascii=False,
            ),
        },
    ]


def is_admin_user(user: Optional[User]) -> bool:
    if user is None:
        return False
    return (
        user.email.lower() in ADMIN_EMAILS
        or user.plan_tier == "admin"
        or bool(user.is_superuser)
    )


async def ensure_active_plan(session: AsyncSession, user: Optional[User]) -> str:
    """Return effective plan tier, auto-downgrading expired Pro users to Free."""
    if is_admin_user(user):
        return "admin"
    if user is None:
        return "free"
    if user.plan_tier == "pro" and user.plan_expires_at is not None:
        expires_at = user.plan_expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at < datetime.now(timezone.utc):
            user.plan_tier = "free"
            user.plan_expires_at = None
            await session.commit()
            return user.plan_tier
    return user.plan_tier


async def sync_admin_users(session: AsyncSession) -> None:
    """Ensure configured ADMIN_EMAILS accounts always carry admin plan and superuser flag."""
    if not ADMIN_EMAILS:
        return
    res = await session.execute(select(User).where(func.lower(User.email).in_(ADMIN_EMAILS)))
    changed = False
    for u in res.scalars().all():
        if u.plan_tier != "admin" or not u.is_superuser:
            u.plan_tier = "admin"
            u.is_superuser = True
            changed = True
    if changed:
        await session.commit()


async def seed_default_plans(session: AsyncSession) -> None:
    """Idempotently seed Free and Pro plans."""
    for item in _default_plans_data():
        existing = await session.get(Plan, item["code"])
        if existing is None:
            session.add(Plan(**item))
    await session.commit()


async def list_plans_out(session: AsyncSession) -> List[PlanOut]:
    res = await session.execute(
        select(Plan).where(Plan.code != "admin").order_by(Plan.price_vnd.asc(), Plan.code.asc())
    )
    plans = res.scalars().all()
    if not plans:
        await seed_default_plans(session)
        res = await session.execute(
            select(Plan).where(Plan.code != "admin").order_by(Plan.price_vnd.asc(), Plan.code.asc())
        )
        plans = res.scalars().all()

    out: List[PlanOut] = []
    for p in plans:
        try:
            features = json.loads(p.features_json or "[]")
        except json.JSONDecodeError:
            features = []
        out.append(
            PlanOut(
                code=p.code,
                name=p.name,
                price_vnd=p.price_vnd,
                max_cloud_file_mb=p.max_cloud_file_mb,
                daily_cloud_jobs=p.daily_cloud_jobs,
                is_available=p.is_available,
                features=features,
            )
        )
    return out


def hash_client_ip(request: Optional[Request]) -> str:
    """Hash client IP with SHA-256 + secret salt so raw IP addresses are never stored."""
    ip = "unknown"
    if request is not None:
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        ip = forwarded or (request.client.host if request.client else "unknown")
    return hashlib.sha256(f"{JWT_SECRET}:{ip}".encode("utf-8")).hexdigest()


def _today_start_utc() -> datetime:
    now = datetime.now(timezone.utc)
    return datetime(now.year, now.month, now.day, tzinfo=timezone.utc)


async def get_daily_cloud_usage(
    session: AsyncSession,
    user: Optional[User],
    client_key: str,
) -> int:
    today = _today_start_utc()
    stmt = select(func.count(ConversionLog.id)).where(
        ConversionLog.engine == "cloud",
        ConversionLog.created_at >= today,
    )
    if user is not None:
        stmt = stmt.where(ConversionLog.user_id == user.id)
    else:
        stmt = stmt.where(ConversionLog.user_id.is_(None), ConversionLog.client_key == client_key)
    res = await session.execute(stmt)
    return int(res.scalar_one() or 0)


async def get_usage_summary(
    session: AsyncSession,
    user: Optional[User],
    request: Optional[Request],
) -> UsageOut:
    plan_tier = await ensure_active_plan(session, user)
    if plan_tier == "admin":
        daily_limit = 0
        max_file_mb = 0
    else:
        plan = await session.get(Plan, plan_tier)
        daily_limit = plan.daily_cloud_jobs if plan is not None else FREE_DAILY_CLOUD_JOBS
        max_file_mb = plan.max_cloud_file_mb if plan is not None else FREE_MAX_CLOUD_FILE_MB
    pro_plan = await session.get(Plan, "pro")

    client_key = hash_client_ip(request)
    daily_used = await get_daily_cloud_usage(session, user, client_key)

    return UsageOut(
        authenticated=user is not None,
        user_email=user.email if user is not None else None,
        display_name=(user.display_name or user.email.split("@")[0]) if user is not None else "Khách",
        plan_tier=plan_tier,
        daily_used=daily_used,
        daily_limit=daily_limit,
        max_file_mb=max_file_mb,
        cloud_enforced=IS_CLOUD_DEPLOYMENT,
        pro_available=bool(pro_plan.is_available) if pro_plan is not None else False,
    )


async def check_and_log_cloud_quota(
    session: AsyncSession,
    user: Optional[User],
    request: Optional[Request],
    tool_id: str,
    file_count: int = 1,
    total_bytes: int = 0,
    input_filename: Optional[str] = None,
    output_format: Optional[str] = None,
    duration_ms: Optional[int] = None,
    error_message: Optional[str] = None,
) -> None:
    """Enforce Free/Guest Cloud limits on cloud deployments and record usage."""
    client_key = hash_client_ip(request)
    plan_tier = await ensure_active_plan(session, user)
    if plan_tier == "admin":
        daily_limit = 0
        max_file_mb = 0
    else:
        plan = await session.get(Plan, plan_tier)
        daily_limit = plan.daily_cloud_jobs if plan is not None else FREE_DAILY_CLOUD_JOBS
        max_file_mb = plan.max_cloud_file_mb if plan is not None else FREE_MAX_CLOUD_FILE_MB

    if IS_CLOUD_DEPLOYMENT:
        if max_file_mb > 0 and total_bytes > max_file_mb * 1024 * 1024:
            raise HTTPException(
                status_code=413,
                detail=f"File vượt quá giới hạn Cloud {max_file_mb} MB của gói {plan_tier.upper()}. "
                "Vui lòng dùng bản Desktop / Local Mode để xử lý không giới hạn.",
            )
        if daily_limit > 0:
            used = await get_daily_cloud_usage(session, user, client_key)
            if used >= daily_limit:
                raise HTTPException(
                    status_code=429,
                    detail=f"Bạn đã đạt giới hạn {daily_limit} lượt Cloud/ngày của gói {plan_tier.upper()}. "
                    "Hãy thử lại vào ngày mai hoặc dùng bản Desktop / Local Mode không giới hạn.",
                )

    session.add(
        ConversionLog(
            user_id=user.id if user is not None else None,
            client_key=client_key,
            tool_id=tool_id,
            engine="cloud" if IS_CLOUD_DEPLOYMENT else "local",
            file_count=file_count,
            total_bytes=total_bytes,
            status="ok",
            input_filename=input_filename,
            output_format=output_format,
            duration_ms=duration_ms,
            error_message=error_message,
        )
    )
    await session.commit()
