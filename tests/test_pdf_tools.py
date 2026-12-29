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


def test_render_pdf_thumbnails(tmp_path: Path):
    src = tmp_path / "album.pdf"
    src.write_bytes(_make_pdf_bytes(3, "Thumb"))

    res = pdf_tools.render_pdf_thumbnails(src, tmp_path, batch_prefix="th", max_pages=2)
    assert res.success is True
    data = res.extra_data
    assert data["total_pages"] == 3
    assert data["rendered_pages"] == 2
    assert data["truncated"] is True
    assert data["folder_name"] == "pdf_thumb_th"
    assert len(data["pages"]) == 2
    first = data["pages"][0]
    assert first["page"] == 1
    assert first["filename"] == "page_001.jpg"
    assert first["relative_path"] == "pdf_thumb_th/page_001.jpg"
    assert first["preview_url"] == "/api/preview/pdf_thumb_th/page_001.jpg"
    assert first["width"] > 0 and first["height"] > 0
    assert first["rotation"] == 0
    assert (tmp_path / "pdf_thumb_th" / "page_001.jpg").exists()


def test_organize_pdf_reorder_rotate_delete(tmp_path: Path):
    src = tmp_path / "three.pdf"
    src.write_bytes(_make_pdf_bytes(3, "Page"))

    res = pdf_tools.organize_pdf_pages(
        src,
        tmp_path,
        page_specs=[{"page": 3, "rotate": 90}, {"page": 1, "rotate": 0}],
        output_name="organized.pdf",
        batch_prefix="org",
    )
    assert res.success is True
    assert res.extra_data["page_count"] == 2
    out_path = Path(res.output_files[0])
    assert out_path.exists()
    doc = fitz.open(str(out_path))
    try:
        assert doc.page_count == 2
        assert doc[0].rotation == 90
        assert doc[1].rotation == 0
        assert "Page 3" in doc[0].get_text()
        assert "Page 1" in doc[1].get_text()
    finally:
        doc.close()


def test_organize_pdf_rejects_empty_or_oob(tmp_path: Path):
    src = tmp_path / "two.pdf"
    src.write_bytes(_make_pdf_bytes(2, "Page"))

    empty_res = pdf_tools.organize_pdf_pages(src, tmp_path, page_specs=[])
    assert empty_res.success is False
    assert "trống" in (empty_res.error or "").lower()

    zero_res = pdf_tools.organize_pdf_pages(src, tmp_path, page_specs=[{"page": 0, "rotate": 0}])
    assert zero_res.success is False
    assert zero_res.error

    oob_res = pdf_tools.organize_pdf_pages(src, tmp_path, page_specs=[{"page": 3, "rotate": 0}])
    assert oob_res.success is False
    assert oob_res.error


def test_watermark_pdf_vietnamese_and_page_numbers(tmp_path: Path):
    src = tmp_path / "viet.pdf"
    src.write_bytes(_make_pdf_bytes(2, "Watermark"))

    res = pdf_tools.watermark_pdf(
        src,
        tmp_path,
        text="Tài liệu mật — Nội bộ",
        position="center",
        opacity=0.3,
        font_size=30,
        angle=45,
        color_hex="#8B5CF6",
        add_page_numbers=True,
        page_number_position="bottom-center",
        original_filename="viet.pdf",
        batch_prefix="wm",
    )
    assert res.success is True
    assert res.extra_data["page_count"] == 2
    out_path = Path(res.output_files[0])
    assert out_path.exists()
    doc = fitz.open(str(out_path))
    try:
        assert doc.page_count == 2
        assert not doc.needs_pass
        text1 = doc[0].get_text()
        text2 = doc[1].get_text()
        assert "1/2" in text1
        assert "2/2" in text2
        assert "Tài liệu mật" in text1.replace("\xa0", " ")
    finally:
        doc.close()


def test_protect_pdf_aes256(tmp_path: Path):
    src = tmp_path / "secret.pdf"
    src.write_bytes(_make_pdf_bytes(2, "Secret"))

    res = pdf_tools.protect_pdf(
        src,
        tmp_path,
        user_password="verta123",
        allow_print=True,
        allow_copy=False,
        original_filename="secret.pdf",
        batch_prefix="prot",
    )
    assert res.success is True
    assert res.extra_data["page_count"] == 2
    out_path = Path(res.output_files[0])
    assert out_path.exists()

    enc_doc = fitz.open(str(out_path))
    try:
        assert bool(enc_doc.needs_pass) is True
        assert enc_doc.authenticate("wrong-password") == 0
    finally:
        enc_doc.close()

    enc_doc2 = fitz.open(str(out_path))
    try:
        assert enc_doc2.authenticate("verta123") > 0
        assert enc_doc2.page_count == 2
        assert "Secret 1" in enc_doc2[0].get_text()
    finally:
        enc_doc2.close()


def test_encrypted_pdf_rejected_gracefully(tmp_path: Path):
    src = tmp_path / "plain.pdf"
    src.write_bytes(_make_pdf_bytes(2, "Locked"))
    prot = pdf_tools.protect_pdf(src, tmp_path, user_password="pw12345", original_filename="plain.pdf")
    assert prot.success is True
    enc_path = Path(prot.output_files[0])
    expected_error = "PDF đang bị khóa mật khẩu, vui lòng dùng công cụ Mở khóa PDF trước."

    r_thumb = pdf_tools.render_pdf_thumbnails(enc_path, tmp_path, batch_prefix="enc")
    assert r_thumb.success is False
    assert r_thumb.error == expected_error

    r_org = pdf_tools.organize_pdf_pages(
        enc_path, tmp_path, page_specs=[{"page": 1, "rotate": 0}], output_name="enc_org.pdf"
    )
    assert r_org.success is False
    assert r_org.error == expected_error

    r_wm = pdf_tools.watermark_pdf(enc_path, tmp_path, text="Mật", add_page_numbers=True)
    assert r_wm.success is False
    assert r_wm.error == expected_error
