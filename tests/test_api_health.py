from fastapi.testclient import TestClient

from web.app import APP_VERSION, app


def test_api_health():
    client = TestClient(app)
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "verta"
    assert isinstance(data["version"], str) and data["version"]
    assert data["version"] == APP_VERSION
