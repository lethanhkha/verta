import os
import sys
import shutil
import tempfile
from pathlib import Path

# Thêm thư mục gốc vào sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import pymupdf
import pytest
from fastapi.testclient import TestClient

from converters import registry
from converters.pdf_splitter import (
    PageRangeItem,
    parse_page_ranges,
    get_pdf_info,
    split_pdf,
    PdfSplitConverter,
)
from web.app import app


def create_sample_pdf(file_path: Path, num_pages: int = 50) -> Path:
    """Tạo một file PDF mẫu có số trang xác định để kiểm thử."""
    doc = pymupdf.open()
    for i in range(1, num_pages + 1):
        page = doc.new_page(width=595, height=842)
        # Ghi số trang và nội dung nhận diện
        page.insert_text((72, 100), f"TÀI LIỆU KIỂM THỬ - TRANG {i}", fontsize=18)
        page.insert_text((72, 140), f"Nội dung của trang thứ {i} trong tài liệu mẫu.", fontsize=12)
    doc.save(str(file_path))
    doc.close()
    return file_path


def test_parse_page_ranges():
    print("\n--- Test parse_page_ranges ---")

    # 1. Kiểm tra định dạng nhiều dòng theo yêu cầu người dùng: 3-15, 16-29, 30-43
    multiline_text = "3-15\n16-29\n30-43"
    items = parse_page_ranges(multiline_text, total_pages=50)
    assert len(items) == 3
    assert items[0].start == 3 and items[0].end == 15 and items[0].page_count == 13
    assert items[1].start == 16 and items[1].end == 29 and items[1].page_count == 14
    assert items[2].start == 30 and items[2].end == 43 and items[2].page_count == 14
    print(" -> Parse multiline (3-15, 16-29, 30-43): OK")

    # 2. Kiểm tra phân cách dấu phẩy và chấm phẩy
    comma_text = "3-15, 16-29; 30-43"
    items = parse_page_ranges(comma_text, total_pages=50)
    assert len(items) == 3
    assert items[0].tag == "p3-15"
    assert items[1].tag == "p16-29"
    assert items[2].tag == "p30-43"
    print(" -> Parse comma/semicolon: OK")

    # 3. Kiểm tra trang đơn và nhãn
    labeled_text = "Chương 1: 3-15\nPhần 2: 16-29\nTrang 7"
    items = parse_page_ranges(labeled_text, total_pages=50)
    assert len(items) == 3
    assert items[0].label == "Chương 1"
    assert items[1].label == "Phần 2"
    assert items[2].start == 7 and items[2].end == 7 and items[2].page_count == 1
    print(" -> Parse labels and single pages: OK")

    # 4. Kiểm tra đảo ngược thứ tự trang: 15-3 -> tự động đảo thành 3-15
    reverse_text = "15-3"
    items = parse_page_ranges(reverse_text, total_pages=50)
    assert items[0].start == 3 and items[0].end == 15
    print(" -> Parse reversed range (15-3 -> 3-15): OK")

    # 5. Kiểm tra kiểm tra biên (vượt quá tổng số trang)
    try:
        parse_page_ranges("30-60", total_pages=50)
        assert False, "Cần ném ngoại lệ khi trang kết thúc vượt quá total_pages"
    except ValueError as e:
        assert "vượt quá" in str(e)
        print(" -> Out of bounds check: OK")


def test_split_pdf_execution():
    print("\n--- Test split_pdf Execution ---")
    test_dir = Path(tempfile.gettempdir()) / "test_pdf_split_workspace"
    test_dir.mkdir(parents=True, exist_ok=True)
    out_dir = test_dir / "output"
    out_dir.mkdir(parents=True, exist_ok=True)

    sample_pdf = test_dir / "tailieu_goc.pdf"
    create_sample_pdf(sample_pdf, num_pages=50)

    # Kiểm tra get_pdf_info
    info = get_pdf_info(sample_pdf)
    assert info["page_count"] == 50
    assert info["file_size"] > 0
    print(f" -> get_pdf_info: {info['page_count']} pages, {info['file_size']} bytes: OK")

    # Test cắt đúng các khoảng yêu cầu: 3-15, 16-29, 30-43
    res = split_pdf(
        input_path=sample_pdf,
        output_dir=out_dir,
        range_text="3-15\n16-29\n30-43",
        batch_prefix="b1",
    )
    assert res.success is True, f"Split failed: {res.error}"
    assert len(res.output_files) == 3
    print(f" -> split_pdf: Đã tạo {len(res.output_files)} file")

    # Kiểm tra file 1 (trang 3 đến 15: 13 trang)
    doc1 = pymupdf.open(res.output_files[0])
    assert len(doc1) == 13
    assert "TRANG 3" in doc1[0].get_text()
    assert "TRANG 15" in doc1[-1].get_text()
    doc1.close()
    print(" -> File 1: trang 3-15 (13 trang): OK")

    # Kiểm tra file 2 (trang 16 đến 29: 14 trang)
    doc2 = pymupdf.open(res.output_files[1])
    assert len(doc2) == 14
    assert "TRANG 16" in doc2[0].get_text()
    assert "TRANG 29" in doc2[-1].get_text()
    doc2.close()
    print(" -> File 2: trang 16-29 (14 trang): OK")

    # Kiểm tra file 3 (trang 30 đến 43: 14 trang)
    doc3 = pymupdf.open(res.output_files[2])
    assert len(doc3) == 14
    assert "TRANG 30" in doc3[0].get_text()
    assert "TRANG 43" in doc3[-1].get_text()
    doc3.close()
    print(" -> File 3: trang 30-43 (14 trang): OK")

    # Test Converter Registry integration
    conv = registry.get_converter("pdf_split")
    assert conv is not None
    assert ".pdf" in conv.supported_extensions
    print(" -> ConverterRegistry integration: OK")

    # Dọn dẹp
    try:
        shutil.rmtree(test_dir)
    except Exception:
        pass


def test_api_pdf_endpoints():
    print("\n--- Test FastAPI PDF Endpoints ---")
    test_dir = Path(tempfile.gettempdir()) / "test_api_pdf_workspace"
    test_dir.mkdir(parents=True, exist_ok=True)
    sample_pdf = test_dir / "api_test.pdf"
    create_sample_pdf(sample_pdf, num_pages=45)

    client = TestClient(app)

    # 1. Test POST /api/pdf/parse-ranges
    r_parse = client.post("/api/pdf/parse-ranges", json={"range_text": "3-15\n16-29\n30-43", "total_pages": 45})
    assert r_parse.status_code == 200
    p_data = r_parse.json()
    assert p_data["success"] is True
    assert len(p_data["items"]) == 3
    print(" -> API /api/pdf/parse-ranges: OK")

    # 2. Test POST /api/pdf/info
    with open(sample_pdf, "rb") as f:
        r_info = client.post("/api/pdf/info", files={"file": ("api_test.pdf", f, "application/pdf")})
    assert r_info.status_code == 200
    info_data = r_info.json()
    assert info_data["success"] is True
    assert info_data["page_count"] == 45
    print(" -> API /api/pdf/info: OK")

    # 3. Test POST /api/pdf/split
    with open(sample_pdf, "rb") as f:
        r_split = client.post(
            "/api/pdf/split",
            data={"range_text": "3-15\n16-29\n30-43", "split_mode": "ranges"},
            files={"file": ("api_test.pdf", f, "application/pdf")},
        )
    assert r_split.status_code == 200
    split_data = r_split.json()
    assert split_data["success"] is True
    assert split_data["split_count"] == 3
    assert len(split_data["items"]) == 3
    batch_id = split_data["batch_id"]
    print(f" -> API /api/pdf/split: Batch {batch_id}, {split_data['split_count']} files: OK")

    # 4. Test download individual split file
    first_item = split_data["items"][0]
    r_dl = client.get(first_item["download_url"])
    assert r_dl.status_code == 200
    assert len(r_dl.content) > 0
    print(f" -> API download individual split file ({len(r_dl.content)} bytes): OK")

    # 5. Test download batch ZIP
    r_zip = client.get(f"/api/download-batch-zip/{batch_id}")
    assert r_zip.status_code == 200
    assert len(r_zip.content) > 0
    print(f" -> API download batch ZIP ({len(r_zip.content)} bytes): OK")

    # Dọn dẹp
    try:
        shutil.rmtree(test_dir)
    except Exception:
        pass


if __name__ == "__main__":
    test_parse_page_ranges()
    test_split_pdf_execution()
    test_api_pdf_endpoints()
    print("\n========================================")
    print("   ALL PDF SPLIT TESTS PASSED (100%)")
    print("========================================")
