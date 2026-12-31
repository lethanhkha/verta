import uuid
from datetime import datetime
from typing import Any, List, Optional

from fastapi_users import schemas
from pydantic import BaseModel, Field


class UserRead(schemas.BaseUser[uuid.UUID]):
    display_name: str = ""
    plan_tier: str = "free"
    plan_expires_at: Optional[datetime] = None
    created_at: Optional[datetime] = None


class UserCreate(schemas.BaseUserCreate):
    display_name: Optional[str] = Field(default="", max_length=100)


class UserUpdate(schemas.BaseUserUpdate):
    display_name: Optional[str] = Field(default=None, max_length=100)


class PlanOut(BaseModel):
    code: str
    name: str
    price_vnd: int
    max_cloud_file_mb: int
    daily_cloud_jobs: int
    is_available: bool
    features: List[str]


class UsageOut(BaseModel):
    authenticated: bool
    user_email: Optional[str] = None
    display_name: str = ""
    plan_tier: str = "free"
    daily_used: int = 0
    daily_limit: int = 20
    max_file_mb: int = 50
    cloud_enforced: bool = False
    pro_available: bool = False


class PresetCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    tool_id: str = Field(min_length=1, max_length=64)
    config: dict[str, Any] = Field(default_factory=dict)
    is_pinned: bool = False


class PresetUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    tool_id: Optional[str] = Field(default=None, min_length=1, max_length=64)
    config: Optional[dict[str, Any]] = None
    is_pinned: Optional[bool] = None


class PresetOut(BaseModel):
    id: uuid.UUID
    name: str
    tool_id: str
    config: dict[str, Any]
    is_pinned: bool
    created_at: datetime
    updated_at: datetime


class HistoryItemOut(BaseModel):
    id: uuid.UUID
    tool_id: str
    engine: str
    file_count: int
    total_bytes: int
    status: str
    input_filename: Optional[str] = None
    output_format: Optional[str] = None
    duration_ms: Optional[int] = None
    error_message: Optional[str] = None
    created_at: datetime


class HistoryListOut(BaseModel):
    items: List[HistoryItemOut]
    total: int
    limit: int
    offset: int


class AdminTopToolOut(BaseModel):
    tool_id: str
    count: int


class AdminOverviewOut(BaseModel):
    total_users: int
    new_users_7d: int
    jobs_today: int
    jobs_7d: int
    total_bytes: int
    plans_breakdown: dict[str, int]
    top_tools: List[AdminTopToolOut]
    pro_available: bool


class AdminUserItemOut(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str
    plan_tier: str
    plan_expires_at: Optional[datetime] = None
    is_superuser: bool
    total_jobs: int
    today_jobs: int
    created_at: Optional[datetime] = None


class AdminUserListOut(BaseModel):
    items: List[AdminUserItemOut]
    total: int
    limit: int
    offset: int


class AdminUserPlanUpdate(BaseModel):
    plan_tier: str
    expires_days: Optional[int] = Field(default=None, ge=1, le=3650)


class AdminPlanConfigUpdate(BaseModel):
    price_vnd: Optional[int] = Field(default=None, ge=0)
    max_cloud_file_mb: Optional[int] = Field(default=None, ge=0)
    daily_cloud_jobs: Optional[int] = Field(default=None, ge=0)
    is_available: Optional[bool] = None
