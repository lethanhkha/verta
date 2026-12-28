import uuid
from datetime import datetime
from typing import List, Optional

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
