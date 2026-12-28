import os
import sys
import shutil
import tempfile
from pathlib import Path

# Thêm thư mục gốc dự án vào sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import docx
from fastapi.testclient import TestClient

from converters import registry
from converters.word_to_png import WordToPngConverter
from converters.txt_to_word import TxtToWordConverter
from web.app import app

def run_all_tests():
    print("========================================")
    print("   RUNNING FILE CONVERTER VERIFICATION")
    print("========================================")

    test_dir = Path(tempfile.gettempdir()) / "converter_test_workspace"
    test_dir.mkdir(parents=True, exist_ok=True)
    out_dir = test_dir / "output"
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. TEST CONVERTERS REGISTRY
    print("\n[Test 1] Kiem tra Registry:")
    converters = registry.list_converters()
    assert len(converters) >= 2, f"Expected at least 2 converters, got {len(converters)}"
    print(f" -> Da dang ky {len(converters)} converter thanh cong.")

    # 2. TEST WORD TO PNG (MULTI-PAGE)
    print("\n[Test 2] Kiem tra Word to PNG (tach trang):")
    docx_path = test_dir / "sample_multipage.docx"
    doc = docx.Document()
    doc.add_heading("Trang 1: Tieu de bao cao", 0)
    doc.add_paragraph("Noi dung trang thu nhat...")
    doc.add_page_break()
    doc.add_heading("Trang 2: Noi dung chi tiet", 0)
    doc.add_paragraph("Noi dung trang thu hai...")
    doc.save(str(docx_path))
    assert docx_path.exists(), "Docx test file was not created"

    w_conv = WordToPngConverter()
    w_res = w_conv.convert(docx_path, out_dir, dpi=150)
    print(f" -> Ket qua WordToPng: success={w_res.success}, message='{w_res.message}'")
    assert w_res.success, f"WordToPng failed: {w_res.error}"
    assert len(w_res.output_files) == 2, f"Expected 2 pages, got {len(w_res.output_files)}"
    for f in w_res.output_files:
        p = Path(f)
        assert p.exists(), f"Image file {f} does not exist"
        assert p.stat().st_size > 0, f"Image file {f} is empty"
        print(f"    + Tao thanh cong: {p.name} ({p.stat().st_size} bytes)")

    # 3. TEST TXT TO WORD (TIENG VIET)
    print("\n[Test 3] Kiem tra TXT to Word:")
    txt_path = test_dir / "sample_vietnamese.txt"
    vietnamese_text = (
        "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\n"
        "Độc lập - Tự do - Hạnh phúc\n\n"
        "Đây là văn bản thử nghiệm chuyển đổi từ TXT sang Word (.docx).\n"
        "Hỗ trợ đầy đủ các ký tự tiếng Việt có dấu: á, à, ả, ã, ạ, ư, ơ, ê, ô, đ..."
    )
    with open(txt_path, "w", encoding="utf-8") as f:
        f.write(vietnamese_text)

    t_conv = TxtToWordConverter()
    t_res = t_conv.convert(txt_path, out_dir)
    print(f" -> Ket qua TxtToWord: success={t_res.success}, message='{t_res.message}'")
    assert t_res.success, f"TxtToWord failed: {t_res.error}"
    assert len(t_res.output_files) == 1, "Expected 1 docx output"
    out_docx = Path(t_res.output_files[0])
    assert out_docx.exists(), "Output docx does not exist"
    
    # Read back to check text content
    read_doc = docx.Document(str(out_docx))
    read_text = "\n".join([p.text for p in read_doc.paragraphs])
    assert "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM" in read_text
    assert "Hỗ trợ đầy đủ các ký tự tiếng Việt có dấu" in read_text
    print(f"    + Tao thanh cong file Word: {out_docx.name} ({out_docx.stat().st_size} bytes)")

    # 4. TEST FASTAPI CLIENT (BATCH MULTI-FILE UPLOAD)
    print("\n[Test 4] Kiem tra Web API (FastAPI Batch Upload & Zip):")
    client = TestClient(app)

    # 4.1 Check GET /api/converters
    resp = client.get("/api/converters")
    assert resp.status_code == 200
    assert len(resp.json()["converters"]) >= 2
    print(" -> GET /api/converters: OK")

    # 4.2 Check POST /api/convert with multiple files
    with open(docx_path, "rb") as f_docx, open(txt_path, "rb") as f_txt:
        files = [
            ("files", ("batch_test.docx", f_docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
            ("files", ("batch_test.txt", f_txt, "text/plain")),
        ]
        resp = client.post("/api/convert", data={"mode": "auto", "dpi": "150"}, files=files)

    assert resp.status_code == 200, f"API convert failed: {resp.text}"
    data = resp.json()
    print(f" -> POST /api/convert: Total={data['total']}, Success={data['success_count']}, Error={data['error_count']}")
    assert data["total"] == 2
    assert data["success_count"] == 2
    assert data["error_count"] == 0
    batch_id = data["batch_id"]

    # 4.3 Check GET /api/download-batch-zip/{batch_id}
    zip_resp = client.get(f"/api/download-batch-zip/{batch_id}")
    assert zip_resp.status_code == 200
    assert len(zip_resp.content) > 0
    print(f" -> GET /api/download-batch-zip: OK (ZIP size = {len(zip_resp.content)} bytes)")

    # Clean up test workspace
    try:
        shutil.rmtree(test_dir)
    except Exception:
        pass

    print("\n========================================")
    print("   ALL TESTS PASSED SUCCESSFULLY! (100%)")
    print("========================================")


if __name__ == "__main__":
    run_all_tests()
