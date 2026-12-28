import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))


@pytest.fixture()
def client(tmp_path: Path, monkeypatch):
    db_file = tmp_path / "test_verta.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("JWT_SECRET", "test-secret-for-verta-auth-suite-only-1234567890")
    monkeypatch.setenv("COOKIE_SECURE", "0")
    monkeypatch.setenv("NO_BROWSER", "1")
    monkeypatch.setenv("REDIS_URL", "")

    import importlib
    import backend.config as b_config
    import backend.db as b_db
    import backend.models as b_models
    import backend.auth as b_auth
    import backend.quota as b_quota
    import web.app as w_app

    importlib.reload(b_config)
    importlib.reload(b_db)
    importlib.reload(b_models)
    importlib.reload(b_auth)
    importlib.reload(b_quota)
    importlib.reload(w_app)

    with TestClient(w_app.app) as c:
        yield c, db_file


def test_guest_plans_and_usage(client):
    c, _ = client

    res_plans = c.get("/api/plans")
    assert res_plans.status_code == 200
    plans = {p["code"]: p for p in res_plans.json()}
    assert "free" in plans and plans["free"]["is_available"] is True
    assert plans["free"]["daily_cloud_jobs"] == 20
    assert plans["free"]["max_cloud_file_mb"] == 50
    assert "pro" in plans and plans["pro"]["is_available"] is False

    res_usage = c.get("/api/me/usage")
    assert res_usage.status_code == 200
    usage = res_usage.json()
    assert usage["authenticated"] is False
    assert usage["plan_tier"] == "free"
    assert usage["daily_limit"] == 20
    assert usage["max_file_mb"] == 50
    assert usage["pro_available"] is False


def test_register_cookie_and_jwt_flows(client):
    c, db_file = client

    # 1. Register user
    r_reg = c.post(
        "/api/auth/register",
        json={
            "email": "asuna@verta.dev",
            "password": "StrongPassword!123",
            "display_name": "Asuna",
        },
    )
    assert r_reg.status_code == 201, r_reg.text
    user_data = r_reg.json()
    assert user_data["email"] == "asuna@verta.dev"
    assert user_data["display_name"] == "Asuna"
    assert user_data["plan_tier"] == "free"

    # Duplicate email rejected
    r_dup = c.post(
        "/api/auth/register",
        json={"email": "asuna@verta.dev", "password": "OtherPassword!123"},
    )
    assert r_dup.status_code == 400

    # Password stored as Argon2id hash
    import sqlite3

    conn = sqlite3.connect(str(db_file))
    hashed = conn.execute("SELECT hashed_password FROM users WHERE email = ?", ("asuna@verta.dev",)).fetchone()[0]
    conn.close()
    assert hashed.startswith("$argon2id$")

    # 2. Wrong password rejected
    r_bad = c.post(
        "/api/auth/jwt/login",
        data={"username": "asuna@verta.dev", "password": "WrongPassword"},
    )
    assert r_bad.status_code == 400

    # 3. Web Cookie Login
    r_cookie = c.post(
        "/api/auth/cookie/login",
        data={"username": "asuna@verta.dev", "password": "StrongPassword!123"},
    )
    assert r_cookie.status_code in (200, 204), r_cookie.text
    set_cookie = r_cookie.headers.get("set-cookie", "").lower()
    assert "verta_auth=" in set_cookie
    assert "httponly" in set_cookie

    r_me_cookie = c.get("/api/users/me")
    assert r_me_cookie.status_code == 200
    assert r_me_cookie.json()["email"] == "asuna@verta.dev"

    r_usage_auth = c.get("/api/me/usage")
    assert r_usage_auth.status_code == 200
    assert r_usage_auth.json()["authenticated"] is True
    assert r_usage_auth.json()["display_name"] == "Asuna"

    r_logout = c.post("/api/auth/cookie/logout")
    assert r_logout.status_code in (200, 204)

    # 4. Desktop Bearer JWT Login
    r_jwt = c.post(
        "/api/auth/jwt/login",
        data={"username": "asuna@verta.dev", "password": "StrongPassword!123"},
    )
    assert r_jwt.status_code == 200, r_jwt.text
    token = r_jwt.json()["access_token"]
    assert token

    r_me_jwt = c.get("/api/users/me", headers={"Authorization": f"Bearer {token}"})
    assert r_me_jwt.status_code == 200
    assert r_me_jwt.json()["email"] == "asuna@verta.dev"


def test_admin_email_auto_assigned(client):
    c, _ = client

    # Public plans endpoint must NOT expose internal 'admin' tier
    plans = {p["code"]: p for p in c.get("/api/plans").json()}
    assert "admin" not in plans

    r_reg = c.post(
        "/api/auth/register",
        json={
            "email": "thanhkhale911@gmail.com",
            "password": "AdminStrongPassword!123",
            "display_name": "Kha Admin",
        },
    )
    assert r_reg.status_code == 201, r_reg.text
    assert r_reg.json()["plan_tier"] == "admin"
    assert r_reg.json()["is_superuser"] is True

    r_login = c.post(
        "/api/auth/cookie/login",
        data={"username": "thanhkhale911@gmail.com", "password": "AdminStrongPassword!123"},
    )
    assert r_login.status_code in (200, 204), r_login.text

    usage = c.get("/api/me/usage").json()
    assert usage["authenticated"] is True
    assert usage["plan_tier"] == "admin"
    assert usage["daily_limit"] == 0
    assert usage["max_file_mb"] == 0
