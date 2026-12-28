import io
import sys
from pathlib import Path

import fitz
import pytest
from fastapi.testclient import TestClient
from PIL import Image

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from converters import pdf_tools
from web.app import app


def _make_pdf_bytes(page_count: int = 1, label: str = "Page") -> bytes:
    doc = fitz.open()
    for i in range(1, page_count + 1):
        page = doc.new_page(width=300, height=400)
        page.insert_text((36, 72), f"{label} {i}")
    data = doc.tobytes()
    doc.close()
    return data


def _make_png_bytes(color=(139, 92, 246)) -> bytes:
    img = Image.new("RGB", (64, 64), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_merge_pdfs_unit(tmp_path: Path):
    p1 = tmp_path / "a.pdf"
    p2 = tmp_path / "b.pdf"
    p1.write_bytes(_make_pdf_bytes(2, "A"))
    p2.write_bytes(_make_pdf_bytes(3, "B"))

    res = pdf_tools.merge_pdfs([p1, p2], tmp_path, output_name="combined.pdf", batch_prefix="t1")
    assert res.success is True
    assert res.extra_data["page_count"] == 5
    out_file = Path(res.output_files[0])
    assert out_file.exists()


def test_compress_pdf_unit(tmp_path: Path):
    src = tmp_path / "sample.pdf"
    src.write_bytes(_make_pdf_bytes(2, "Compress"))

    res = pdf_tools.compress_pdf(src, tmp_path, level="balanced", original_filename="sample.pdf", batch_prefix="t2")
    assert res.success is True
    assert res.extra_data["page_count"] == 2
    assert Path(res.output_files[0]).exists()


def test_pdf_to_images_unit(tmp_path: Path):
    src = tmp_path / "slides.pdf"
    src.write_bytes(_make_pdf_bytes(2, "Slide"))

    res = pdf_tools.pdf_to_images(src, tmp_path, image_format="jpeg", dpi=100, batch_prefix="t3")
    assert res.success is True
    assert res.extra_data["page_count"] == 2
    assert len(res.extra_data["items"]) == 2
    assert res.extra_data["items"][0]["filename"].endswith(".jpg")


def test_images_to_pdf_unit(tmp_path: Path):
    i1 = tmp_path / "1.png"
    i2 = tmp_path / "2.png"
    i1.write_bytes(_make_png_bytes((139, 92, 246)))
    i2.write_bytes(_make_png_bytes((16, 185, 129)))

    res = pdf_tools.images_to_pdf([i1, i2], tmp_path, output_name="album.pdf", batch_prefix="t4")
    assert res.success is True
    assert res.extra_data["page_count"] == 2
    assert Path(res.output_files[0]).exists()


def test_pdf_tools_api_endpoints():
    with TestClient(app) as client:
        pdf_a = _make_pdf_bytes(1, "API A")
        pdf_b = _make_pdf_bytes(2, "API B")
        png_1 = _make_png_bytes()

        r_merge = client.post(
            "/api/pdf/merge",
            files=[
                ("files", ("a.pdf", pdf_a, "application/pdf")),
                ("files", ("b.pdf", pdf_b, "application/pdf")),
            ],
            data={"output_name": "api_merged.pdf"},
        )
        assert r_merge.status_code == 200
        assert r_merge.json()["page_count"] == 3

        r_compress = client.post(
            "/api/pdf/compress",
            files={"file": ("a.pdf", pdf_a, "application/pdf")},
            data={"level": "balanced"},
        )
        assert r_compress.status_code == 200
        assert r_compress.json()["success"] is True

        r_p2i = client.post(
            "/api/pdf/to-images",
            files={"file": ("b.pdf", pdf_b, "application/pdf")},
            data={"image_format": "png", "dpi": "100"},
        )
        assert r_p2i.status_code == 200
        assert len(r_p2i.json()["items"]) == 2

        r_i2p = client.post(
            "/api/images/to-pdf",
            files=[("files", ("1.png", png_1, "image/png"))],
            data={"output_name": "api_img.pdf"},
        )
        assert r_i2p.status_code == 200
        assert r_i2p.json()["page_count"] == 1
