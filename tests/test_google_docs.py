import os
import sys
import shutil
import tempfile
import zipfile
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from fastapi.testclient import TestClient
from web.app import app
from converters.google_docs import (
    parse_google_doc_url,
    fetch_doc_metadata,
    download_tab_pdf,
    convert_google_doc,
    sanitize_folder_name,
)

SAMPLE_TAB_URL = "https://docs.google.com/document/d/101mLyZZsZv4BiSiKoxWpRzoFPmA9ZuqjusjC5nO8r8E/edit?tab=t.4g370siouof"
SAMPLE_ALL_URL = "https://docs.google.com/document/d/101mLyZZsZv4BiSiKoxWpRzoFPmA9ZuqjusjC5nO8r8E/edit?usp=sharing"


def test_url_parsing():
    print("\n[Test 1] Kiem tra parse_google_doc_url:")
    doc_id_1, tab_id_1 = parse_google_doc_url(SAMPLE_TAB_URL)
    assert doc_id_1 == "101mLyZZsZv4BiSiKoxWpRzoFPmA9ZuqjusjC5nO8r8E"
    assert tab_id_1 == "t.4g370siouof"
    print(f" -> URL 1 tab: doc_id={doc_id_1}, tab_id={tab_id_1} (OK)")

    doc_id_2, tab_id_2 = parse_google_doc_url(SAMPLE_ALL_URL)
    assert doc_id_2 == "101mLyZZsZv4BiSiKoxWpRzoFPmA9ZuqjusjC5nO8r8E"
    assert tab_id_2 is None
    print(f" -> URL tong: doc_id={doc_id_2}, tab_id={tab_id_2} (OK)")


def test_metadata_fetching():
    print("\n[Test 2] Kiem tra fetch_doc_metadata:")
    doc_id = "101mLyZZsZv4BiSiKoxWpRzoFPmA9ZuqjusjC5nO8r8E"
    meta = fetch_doc_metadata(doc_id)
    assert meta["success"] is True, f"Fetch failed: {meta['error']}"
    assert "Lê Thanh Kha" in meta["title"]
    assert len(meta["tabs"]) >= 20, f"Expected at least 20 tabs, got {len(meta['tabs'])}"
    print(f" -> Doc Title: '{meta['title']}', So luong tabs: {len(meta['tabs'])} (OK)")

    # Verify tab t.4g370siouof is found
    target = next((t for t in meta["tabs"] if t["id"] == "t.4g370siouof"), None)
    assert target is not None, "Tab t.4g370siouof not found in tabs list"
    assert "HB 5" in target["title"]
    print(f" -> Tim thay tab t.4g370siouof: '{target['title']}' (OK)")


def test_single_tab_conversion():
    print("\n[Test 3] Kiem tra chuyen doi 1 tab duy nhat (Single Tab Mode):")
    test_out = Path(tempfile.gettempdir()) / "test_gdoc_single"
    test_out.mkdir(parents=True, exist_ok=True)

    try:
        res = convert_google_doc(
            url=SAMPLE_TAB_URL,
            output_base_dir=test_out,
            dpi=100,
            tab_mode="auto",
            batch_prefix="test1"
        )
        assert res.success is True, f"Single tab conversion failed: {res.error}"
        assert res.is_single_tab is True
        assert len(res.tab_results) == 1
        assert res.total_pages == 6, f"Expected 6 pages, got {res.total_pages}"
        assert len(res.all_output_files) == 6
        for f in res.all_output_files:
            assert f.exists()
            assert f.stat().st_size > 0
        print(f" -> Xuat thanh cong 1 tab: {res.total_pages} trang anh PNG (OK)")
    finally:
        shutil.rmtree(test_out, ignore_errors=True)


def test_fastapi_endpoints():
    print("\n[Test 4] Kiem tra FastAPI endpoints (/api/gdoc/info, /api/convert-gdoc, ZIP):")
    client = TestClient(app)

    # 4.1 POST /api/gdoc/info
    resp_info = client.post("/api/gdoc/info", json={"url": SAMPLE_TAB_URL})
    assert resp_info.status_code == 200
    data_info = resp_info.json()
    assert data_info["success"] is True
    assert data_info["detected_tab_id"] == "t.4g370siouof"
    print(" -> POST /api/gdoc/info: OK")

    # 4.2 POST /api/convert-gdoc (Single tab)
    resp_conv = client.post(
        "/api/convert-gdoc",
        json={"url": SAMPLE_TAB_URL, "tab_mode": "auto", "dpi": 100}
    )
    assert resp_conv.status_code == 200, f"Convert error: {resp_conv.text}"
    data_conv = resp_conv.json()
    assert data_conv["success"] is True
    assert data_conv["is_single_tab"] is True
    assert data_conv["total_pages"] == 6
    batch_id = data_conv["batch_id"]
    print(f" -> POST /api/convert-gdoc (single tab): batch_id={batch_id}, pages={data_conv['total_pages']} (OK)")

    # 4.3 Check ZIP download and subfolder preservation
    zip_resp = client.get(f"/api/download-batch-zip/{batch_id}")
    assert zip_resp.status_code == 200
    assert len(zip_resp.content) > 0

    temp_zip_file = Path(tempfile.gettempdir()) / f"check_{batch_id}.zip"
    with open(temp_zip_file, "wb") as f:
        f.write(zip_resp.content)

    with zipfile.ZipFile(str(temp_zip_file), "r") as z:
        names = z.namelist()
        print(f" -> ZIP chua {len(names)} files. Danh sach file trong ZIP:")
        for n in names[:3]:
            print(f"    - {n}")
        assert any("/" in n for n in names), "ZIP should contain folder paths!"

    temp_zip_file.unlink(missing_ok=True)
    print(" -> GET /api/download-batch-zip bao toan cau truc thu muc: (OK)")


def run_all():
    print("========================================")
    print("   RUNNING GOOGLE DOCS AUTOMATED TESTS  ")
    print("========================================")
    test_url_parsing()
    test_metadata_fetching()
    test_single_tab_conversion()
    test_fastapi_endpoints()
    print("\n========================================")
    print("   ALL GOOGLE DOCS TESTS PASSED! (100%) ")
    print("========================================")


if __name__ == "__main__":
    run_all()
