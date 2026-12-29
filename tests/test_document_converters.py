import json
import sys
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlparse
from urllib.request import url2pathname

import fitz
import pytest
from docx import Document

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from converters import office_engine
from converters.document_converters import convert_document


def _pdf_text(pdf_path: Path) -> str:
    doc = fitz.open(str(pdf_path))
    try:
        return "\n".join(page.get_text() for page in doc).replace("\xa0", " ")
    finally:
        doc.close()


def test_csv_xlsx_roundtrip_preserves_vietnamese(tmp_path: Path):
    src = tmp_path / "danhba.csv"
    src.write_text("Họ tên,Thành phố\nNguyễn Văn Ánh,Hà Nội\n", encoding="utf-8-sig")
    out_dir = tmp_path / "out"

    res_xlsx = convert_document(src, out_dir, "xlsx", original_filename="danhba.csv")
    assert res_xlsx.success is True, res_xlsx.error
    xlsx_path = Path(res_xlsx.output_files[0])
    assert xlsx_path.exists()
    assert res_xlsx.extra_data["filename"] == "danhba.xlsx"
    assert res_xlsx.extra_data["relative_path"] == "danhba.xlsx"
    assert res_xlsx.extra_data["is_multi_page"] is False
    assert res_xlsx.extra_data["size_bytes"] == xlsx_path.stat().st_size
    assert res_xlsx.extra_data["download_url"] == "/api/download/danhba.xlsx"

    res_csv = convert_document(xlsx_path, out_dir, "csv")
    assert res_csv.success is True, res_csv.error
    csv_content = Path(res_csv.output_files[0]).read_text(encoding="utf-8-sig")
    assert "Nguyễn Văn Ánh" in csv_content
    assert "Hà Nội" in csv_content

    res_json = convert_document(xlsx_path, out_dir, "json")
    assert res_json.success is True, res_json.error
    data = json.loads(Path(res_json.output_files[0]).read_text(encoding="utf-8"))
    assert data == [{"Họ tên": "Nguyễn Văn Ánh", "Thành phố": "Hà Nội"}]

    res_csv_json = convert_document(src, out_dir, "json")
    assert res_csv_json.success is True, res_csv_json.error
    assert json.loads(Path(res_csv_json.output_files[0]).read_text(encoding="utf-8"))[0]["Họ tên"] == "Nguyễn Văn Ánh"


def test_markdown_vietnamese_to_pdf_html_docx(tmp_path: Path):
    src = tmp_path / "gioithieu.md"
    src.write_text(
        "# Nguyễn Văn Ánh\n\n"
        "Xin chào **tiếng Việt** có dấu: ầ ẩ ẫ ậ đ ơ ư.\n\n"
        "| Cột | Giá trị |\n"
        "| --- | --- |\n"
        "| Tên | Nguyễn Văn Ánh |\n\n"
        "```python\nprint('xin chào')\n```\n",
        encoding="utf-8",
    )
    out_dir = tmp_path / "out"

    res_pdf = convert_document(src, out_dir, "pdf")
    assert res_pdf.success is True, res_pdf.error
    pdf_path = Path(res_pdf.output_files[0])
    assert pdf_path.exists() and pdf_path.suffix == ".pdf"
    assert res_pdf.extra_data["is_multi_page"] is False
    assert res_pdf.extra_data["download_url"] == "/api/download/gioithieu.pdf"
    text = _pdf_text(pdf_path)
    assert "Nguyễn Văn Ánh" in text
    assert "tiếng Việt" in text

    res_html = convert_document(src, out_dir, "html")
    assert res_html.success is True, res_html.error
    html_content = Path(res_html.output_files[0]).read_text(encoding="utf-8")
    assert "<h1>Nguyễn Văn Ánh</h1>" in html_content
    assert "<table>" in html_content
    assert "<strong>tiếng Việt</strong>" in html_content

    res_docx = convert_document(src, out_dir, "docx")
    assert res_docx.success is True, res_docx.error
    doc = Document(str(Path(res_docx.output_files[0])))
    full_text = "\n".join(p.text for p in doc.paragraphs)
    assert "Nguyễn Văn Ánh" in full_text
    assert "ầ ẩ ẫ ậ đ ơ ư" in full_text


def test_html_to_pdf_and_txt_strips_script(tmp_path: Path):
    src = tmp_path / "trang.html"
    src.write_text(
        "<!DOCTYPE html><html><head><title>Tiêu đề ẩn</title>"
        "<style>.x { color: red; }</style>"
        "<script>var hidden = 'HEAD_SCRIPT';</script></head>"
        "<body><h1>Nguyễn Văn Ánh</h1>"
        "<script>alert('BODY_SCRIPT');</script>"
        "<p>Đoạn văn tiếng Việt có dấu.</p></body></html>",
        encoding="utf-8",
    )
    out_dir = tmp_path / "out"

    res_txt = convert_document(src, out_dir, "txt")
    assert res_txt.success is True, res_txt.error
    txt_content = Path(res_txt.output_files[0]).read_text(encoding="utf-8")
    assert "Nguyễn Văn Ánh" in txt_content
    assert "Đoạn văn tiếng Việt có dấu." in txt_content
    assert "BODY_SCRIPT" not in txt_content
    assert "HEAD_SCRIPT" not in txt_content
    assert "alert" not in txt_content
    assert "color: red" not in txt_content
    assert "Tiêu đề ẩn" not in txt_content

    res_pdf = convert_document(src, out_dir, "pdf")
    assert res_pdf.success is True, res_pdf.error
    pdf_text = _pdf_text(Path(res_pdf.output_files[0]))
    assert "Nguyễn Văn Ánh" in pdf_text
    assert "Đoạn văn tiếng Việt" in pdf_text
    assert "BODY_SCRIPT" not in pdf_text


def test_txt_to_pdf_and_docx(tmp_path: Path):
    src = tmp_path / "ghichu.txt"
    src.write_text(
        "Nguyễn Văn Ánh\n"
        "Xin chào tiếng Việt có dấu: ầ ẩ ẫ ậ đ ơ ư.\n"
        "Dòng thứ ba.",
        encoding="utf-8",
    )
    out_dir = tmp_path / "out"

    res_pdf = convert_document(src, out_dir, "pdf")
    assert res_pdf.success is True, res_pdf.error
    pdf_text = _pdf_text(Path(res_pdf.output_files[0]))
    assert "Nguyễn Văn Ánh" in pdf_text
    assert "ầ ẩ ẫ ậ đ ơ ư" in pdf_text

    res_docx = convert_document(src, out_dir, "docx")
    assert res_docx.success is True, res_docx.error
    doc = Document(str(Path(res_docx.output_files[0])))
    full_text = "\n".join(p.text for p in doc.paragraphs)
    assert "Nguyễn Văn Ánh" in full_text
    assert "Dòng thứ ba." in full_text


def test_invalid_format_pair_returns_error(tmp_path: Path):
    src = tmp_path / "note.txt"
    src.write_text("Nội dung", encoding="utf-8")
    out_dir = tmp_path / "out"

    res = convert_document(src, out_dir, "xlsx")
    assert res.success is False
    assert res.error
    assert "Không hỗ trợ" in res.error

    res_missing = convert_document(tmp_path / "khongton_tai.txt", out_dir, "pdf")
    assert res_missing.success is False
    assert res_missing.error
    assert "Không tìm thấy" in res_missing.error

    res_bad_target = convert_document(src, out_dir, "exe")
    assert res_bad_target.success is False
    assert "Không hỗ trợ" in res_bad_target.error


def test_pptx_to_pdf_with_mocked_soffice(tmp_path: Path, monkeypatch):
    src = tmp_path / "slide.pptx"
    src.write_bytes(b"fake-pptx-content")
    out_dir = tmp_path / "out"
    captured = {}

    def fake_run(cmd, **kwargs):
        captured["cmd"] = cmd
        out_index = cmd.index("--outdir") + 1
        lo_out_dir = Path(cmd[out_index])
        input_name = Path(cmd[-1])
        doc = fitz.open()
        page = doc.new_page(width=300, height=200)
        page.insert_text((36, 72), "Slide PDF")
        (lo_out_dir / f"{input_name.stem}.pdf").write_bytes(doc.tobytes())
        doc.close()
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(office_engine, "find_soffice", lambda: "soffice")
    monkeypatch.setattr(office_engine.subprocess, "run", fake_run)

    res = convert_document(src, out_dir, "pdf", original_filename="slide.pptx", batch_prefix="b1")
    assert res.success is True, res.error
    out_pdf = Path(res.output_files[0])
    assert out_pdf.exists()
    assert out_pdf.name == "b1_slide.pdf"
    assert res.extra_data["filename"] == "b1_slide.pdf"
    assert res.extra_data["relative_path"] == "b1_slide.pdf"
    assert res.extra_data["is_multi_page"] is False
    assert res.extra_data["download_url"] == "/api/download/b1_slide.pdf"
    assert res.extra_data["size_bytes"] == out_pdf.stat().st_size
    assert "Slide PDF" in _pdf_text(out_pdf)

    cmd = captured["cmd"]
    assert cmd[0] == "soffice"
    assert "--headless" in cmd
    assert "--nologo" in cmd
    assert "--nofirststartwizard" in cmd
    assert "--convert-to" in cmd and cmd[cmd.index("--convert-to") + 1] == "pdf"
    env_arg = next(a for a in cmd if a.startswith("-env:UserInstallation=file://"))
    profile_path = Path(url2pathname(urlparse(env_arg.split("=", 1)[1]).path))
    if profile_path.drive and str(profile_path).startswith("\\"):
        profile_path = Path(str(profile_path).lstrip("\\"))
    assert not profile_path.exists()
    lo_out_dir = Path(cmd[cmd.index("--outdir") + 1])
    assert not lo_out_dir.exists()


def test_missing_soffice_returns_clear_error(tmp_path: Path, monkeypatch):
    src = tmp_path / "slide.pptx"
    src.write_bytes(b"fake-pptx-content")
    out_dir = tmp_path / "out"

    monkeypatch.setattr(office_engine, "find_soffice", lambda: None)

    with pytest.raises(RuntimeError, match="LibreOffice"):
        office_engine.convert_office_to_pdf(src, tmp_path / "slide.pdf")

    res = convert_document(src, out_dir, "pdf", original_filename="slide.pptx")
    assert res.success is False
    assert res.error
    assert "LibreOffice" in res.error
