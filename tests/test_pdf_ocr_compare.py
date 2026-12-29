import sys
from pathlib import Path
from types import SimpleNamespace

import fitz
from docx import Document

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from converters import pdf_ocr
from converters.pdf_tools import ENCRYPTED_PDF_ERROR


def _make_pdf(path: Path, pages: list) -> Path:
    doc = fitz.open()
    for text in pages:
        page = doc.new_page(width=420, height=595)
        page.insert_text((48, 72), text, fontsize=12)
    doc.save(str(path))
    doc.close()
    return path


def _make_encrypted_pdf(path: Path, text: str = "Secret") -> Path:
    doc = fitz.open()
    page = doc.new_page(width=420, height=595)
    page.insert_text((48, 72), text, fontsize=12)
    doc.save(
        str(path),
        encryption=fitz.PDF_ENCRYPT_AES_256,
        user_pw="secret",
        owner_pw="owner-secret",
    )
    doc.close()
    return path


def test_compare_pdfs_identical(tmp_path: Path):
    pdf_a = _make_pdf(tmp_path / "a.pdf", ["Hello world", "Second page"])
    pdf_b = _make_pdf(tmp_path / "b.pdf", ["Hello world", "Second page"])
    out_dir = tmp_path / "out"

    res = pdf_ocr.compare_pdfs(pdf_a, pdf_b, out_dir, batch_prefix="cmp")

    assert res.success is True
    data = res.extra_data
    assert data["similarity_percent"] == 100
    assert data["modified_pages"] == 0
    assert data["added_pages"] == 0
    assert data["removed_pages"] == 0
    assert data["unchanged_pages"] == 2
    assert data["total_pages_a"] == 2
    assert data["total_pages_b"] == 2
    assert all(p["status"] == "unchanged" for p in data["pages"])

    report = Path(res.output_files[0])
    assert report.exists()
    assert report.name == "cmp_compare_report.html"
    assert report.read_text(encoding="utf-8").startswith("<!DOCTYPE html>")


def test_compare_pdfs_modified_and_added_page(tmp_path: Path):
    pdf_a = _make_pdf(tmp_path / "a.pdf", ["Original page one content"])
    pdf_b = _make_pdf(
        tmp_path / "b.pdf",
        ["Original page one content updated", "Brand new second page"],
    )
    out_dir = tmp_path / "out"

    res = pdf_ocr.compare_pdfs(pdf_a, pdf_b, out_dir, name_a="old.pdf", name_b="new.pdf")

    assert res.success is True
    data = res.extra_data
    assert data["total_pages_a"] == 1
    assert data["total_pages_b"] == 2
    assert data["modified_pages"] == 1
    assert data["added_pages"] == 1
    assert data["removed_pages"] == 0
    assert data["unchanged_pages"] == 0
    assert 0 <= data["similarity_percent"] < 100

    p1, p2 = data["pages"]
    assert p1["page"] == 1
    assert p1["status"] == "modified"
    assert p1["similarity_percent"] < 100
    assert len(p1["diff_lines"]) > 0
    assert any(line.startswith("-") and "content" in line for line in p1["diff_lines"])
    assert any(line.startswith("+") and "updated" in line for line in p1["diff_lines"])

    assert p2["page"] == 2
    assert p2["status"] == "added"
    assert p2["similarity_percent"] == 0
    assert len(p2["diff_lines"]) > 0
    assert any(line.startswith("+") and "Brand new second page" in line for line in p2["diff_lines"])

    report = Path(res.output_files[0])
    html_text = report.read_text(encoding="utf-8")
    assert "old.pdf" in html_text
    assert "new.pdf" in html_text
    assert "Thêm mới" in html_text


def test_compare_pdfs_rejects_encrypted(tmp_path: Path):
    pdf_a = _make_pdf(tmp_path / "a.pdf", ["Normal page"])
    pdf_b = _make_encrypted_pdf(tmp_path / "locked.pdf")
    out_dir = tmp_path / "out"

    res = pdf_ocr.compare_pdfs(pdf_a, pdf_b, out_dir)

    assert res.success is False
    assert res.error == ENCRYPTED_PDF_ERROR
    assert not (out_dir / "compare_report.html").exists()

    res2 = pdf_ocr.compare_pdfs(pdf_b, pdf_a, out_dir)
    assert res2.success is False
    assert res2.error == ENCRYPTED_PDF_ERROR


def test_ocr_pdf_missing_tesseract_returns_friendly_error(tmp_path: Path, monkeypatch):
    pdf = _make_pdf(tmp_path / "scan.pdf", ["Scanned page"])
    monkeypatch.setattr(pdf_ocr.shutil, "which", lambda name: None)

    res = pdf_ocr.ocr_pdf(pdf, tmp_path / "out", output_format="txt")

    assert res.success is False
    assert res.error == "Máy chủ chưa cài Tesseract OCR. Vui lòng sử dụng trên bản Cloud/Docker."
    assert "Tesseract" in res.message


def test_ocr_pdf_txt_docx_and_searchable_pdf_mocked(tmp_path: Path, monkeypatch):
    pdf = _make_pdf(tmp_path / "scan.pdf", ["Trang mot", "Trang hai"])
    monkeypatch.setattr(pdf_ocr.shutil, "which", lambda name: "tesseract")

    def fake_run(cmd, **kwargs):
        out_base = Path(cmd[2])
        if cmd[-1] == "pdf":
            doc = fitz.open()
            page = doc.new_page(width=420, height=595)
            page.insert_text((48, 72), "OCR page", fontsize=12)
            doc.save(str(out_base.with_suffix(".pdf")))
            doc.close()
        else:
            page_name = out_base.name  # page_001, page_002
            page_no = int(page_name.split("_")[-1])
            text = f"Xin chào trang {page_no} tiếng Việt"
            out_base.with_suffix(".txt").write_text(text, encoding="utf-8")
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(pdf_ocr.subprocess, "run", fake_run)

    # TXT output
    res_txt = pdf_ocr.ocr_pdf(
        pdf,
        tmp_path / "out",
        languages="vie+eng",
        output_format="txt",
        original_filename="Hoa don.pdf",
    )
    assert res_txt.success is True
    txt_path = Path(res_txt.output_files[0])
    assert txt_path.name == "Hoa don_ocr.txt"
    txt_content = txt_path.read_text(encoding="utf-8")
    assert "--- Trang 1 ---" in txt_content
    assert "--- Trang 2 ---" in txt_content
    assert "Xin chào trang 1 tiếng Việt" in txt_content
    assert "Xin chào trang 2 tiếng Việt" in txt_content
    assert res_txt.extra_data["page_count"] == 2
    assert res_txt.extra_data["processed_pages"] == 2
    assert res_txt.extra_data["truncated"] is False
    assert res_txt.extra_data["languages"] == "vie+eng"
    assert res_txt.extra_data["output_format"] == "txt"
    assert res_txt.extra_data["download_url"] == f"/api/download/{txt_path.name}"

    # DOCX output
    res_docx = pdf_ocr.ocr_pdf(
        pdf,
        tmp_path / "out",
        languages="vie",
        output_format="docx",
        batch_prefix="batch1",
    )
    assert res_docx.success is True
    docx_path = Path(res_docx.output_files[0])
    assert docx_path.name == "batch1_scan_ocr.docx"
    doc = Document(str(docx_path))
    all_text = "\n".join(p.text for p in doc.paragraphs)
    assert "Trang 1" in all_text
    assert "Trang 2" in all_text
    assert "Xin chào trang 1 tiếng Việt" in all_text
    assert "Xin chào trang 2 tiếng Việt" in all_text

    # Searchable PDF output
    res_pdf = pdf_ocr.ocr_pdf(
        pdf,
        tmp_path / "out",
        languages="eng",
        output_format="searchable_pdf",
        dpi=999,
    )
    assert res_pdf.success is True
    out_pdf = Path(res_pdf.output_files[0])
    assert out_pdf.name == "scan_ocr.pdf"
    assert out_pdf.exists()
    with fitz.open(str(out_pdf)) as merged:
        assert merged.page_count == 2
    assert res_pdf.extra_data["processed_pages"] == 2
    assert res_pdf.extra_data["output_format"] == "searchable_pdf"
    assert res_pdf.extra_data["filename"] == "scan_ocr.pdf"
