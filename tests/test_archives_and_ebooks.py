import io
import sys
import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import fitz
import pytest
from docx import Document
from ebooklib import epub
from PIL import Image

from converters import archive_converters
from converters.archive_converters import (
    ARCHIVE_FORMATS,
    create_archive,
    detect_archive_format,
    inspect_archive,
    normalize_archive_format,
    repack_archive,
    safe_extract_archive,
)
from converters.ebook_converters import (
    EBOOK_INPUT_FORMATS,
    EBOOK_OUTPUT_FORMATS,
    convert_ebook,
    inspect_ebook,
    normalize_ebook_format,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _png_bytes(color: tuple[int, int, int], size: tuple[int, int] = (30, 40)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def _make_source_files(tmp_path: Path) -> list[tuple[str, str]]:
    src_dir = tmp_path / "src"
    (src_dir / "docs").mkdir(parents=True, exist_ok=True)
    (src_dir / "hello.txt").write_text("Xin chào Việt Nam!", encoding="utf-8")
    (src_dir / "docs" / "note.txt").write_text("Ghi chú: Hà Nội mùa thu.", encoding="utf-8")
    (src_dir / "data.bin").write_bytes(bytes(range(64)))
    return [
        (str(src_dir / "hello.txt"), "hello.txt"),
        (str(src_dir / "docs" / "note.txt"), "docs/note.txt"),
        (str(src_dir / "data.bin"), "data.bin"),
    ]


def _make_epub(path: Path) -> None:
    book = epub.EpubBook()
    book.set_identifier("urn:uuid:verta-test-epub-0001")
    book.set_title("Truyện Việt")
    book.set_language("vi")
    book.add_author("Nguyễn Văn Ánh")

    c1 = epub.EpubHtml(title="Chương 1", file_name="chap_01.xhtml", lang="vi")
    c1.content = (
        "<html><body><h1>Chương 1: Khởi đầu</h1>"
        "<p>Hà Nội mùa thu, lá vàng rơi trên phố cổ.</p>"
        "<p>Nguyễn Văn Ánh dạo bước bên hồ Hoàn Kiếm.</p></body></html>"
    )
    c2 = epub.EpubHtml(title="Chương 2", file_name="chap_02.xhtml", lang="vi")
    c2.content = (
        "<html><body><h1>Chương 2: Tiếp nối</h1>"
        "<p>Huế mộng mơ, sông Hương thơ mộng dưới nắng chiều.</p></body></html>"
    )

    book.add_item(c1)
    book.add_item(c2)
    book.toc = (c1, c2)
    book.add_item(epub.EpubNcx())
    book.add_item(epub.EpubNav())
    book.spine = ["nav", c1, c2]
    epub.write_epub(str(path), book)


def _make_fb2(path: Path) -> None:
    content = """<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
  <description>
    <title-info>
      <genre>prose</genre>
      <author>
        <first-name>Trần</first-name>
        <last-name>Ánh</last-name>
      </author>
      <book-title>Truyện FB2</book-title>
      <lang>vi</lang>
    </title-info>
  </description>
  <body>
    <title><p>Truyện FB2</p></title>
    <section>
      <title><p>Chương 1: Hà Nội</p></title>
      <p>Hà Nội mùa thu, lá vàng rơi.</p>
      <p>Nguyễn Văn Ánh dạo phố cổ.</p>
    </section>
    <section>
      <title><p>Chương 2: Huế</p></title>
      <p>Huế mộng mơ, sông Hương thơ mộng.</p>
    </section>
  </body>
</FictionBook>
"""
    path.write_text(content, encoding="utf-8")


def _make_cbz(path: Path) -> None:
    # Cố tình ghi page_10 trước page_2 để kiểm tra natural sort.
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("page_10.png", _png_bytes((0, 0, 255)))
        zf.writestr("page_2.png", _png_bytes((255, 0, 0)))


# ---------------------------------------------------------------------------
# Archive tests
# ---------------------------------------------------------------------------


def test_archive_metadata_and_normalize():
    expected = {"zip", "7z", "rar", "tar", "tar.gz", "tar.bz2", "tar.xz"}
    assert set(ARCHIVE_FORMATS) == expected
    for fmt_id, meta in ARCHIVE_FORMATS.items():
        assert meta["id"] == fmt_id
        assert meta["label"]
        assert meta["ext"].startswith(".")
        assert "/" in meta["mime"]
        assert isinstance(meta["can_create"], bool)

    assert ARCHIVE_FORMATS["rar"]["can_create"] is False
    assert normalize_archive_format("ZIP") == "zip"
    assert normalize_archive_format(".7z") == "7z"
    assert normalize_archive_format("tgz") == "tar.gz"
    assert normalize_archive_format(".tgz") == "tar.gz"
    assert normalize_archive_format(".tar.gz") == "tar.gz"
    assert normalize_archive_format("application/x-xz") == "tar.xz"
    with pytest.raises(ValueError):
        normalize_archive_format("iso")
    with pytest.raises(ValueError):
        normalize_archive_format("")


def test_archive_inspect_create_and_repack_chain(tmp_path: Path):
    inputs = _make_source_files(tmp_path)

    zip_path = tmp_path / "archive.zip"
    res_zip = create_archive(inputs, str(zip_path), "zip")
    assert res_zip["target_format"] == "zip"
    assert res_zip["file_count"] == 3
    assert res_zip["ext"] == ".zip"
    assert res_zip["output_size"] == zip_path.stat().st_size
    assert detect_archive_format(str(zip_path)) == "zip"

    info = inspect_archive(str(zip_path))
    assert info["format"] == "zip"
    assert info["file_count"] == 3
    assert info["total_size"] == sum(len(Path(p).read_bytes()) for p, _ in inputs)
    names = {entry["name"] for entry in info["entries"]}
    assert {"hello.txt", "docs/note.txt", "data.bin"} <= names
    assert len(info["entries"]) <= 500

    seven = tmp_path / "archive.7z"
    r1 = repack_archive(str(zip_path), str(seven), "7z")
    assert r1["source_format"] == "zip"
    assert r1["target_format"] == "7z"
    assert r1["file_count"] == 3
    assert r1["output_size"] == seven.stat().st_size
    assert r1["ext"] == ".7z"
    assert r1["mime"] == ARCHIVE_FORMATS["7z"]["mime"]
    assert inspect_archive(str(seven))["format"] == "7z"

    tgz = tmp_path / "archive.tar.gz"
    r2 = repack_archive(str(seven), str(tgz), "tar.gz")
    assert r2["source_format"] == "7z"
    assert r2["target_format"] == "tar.gz"
    assert inspect_archive(str(tgz))["file_count"] == 3
    assert inspect_archive(str(tgz))["format"] == "tar.gz"

    txz = tmp_path / "archive.tar.xz"
    r3 = repack_archive(str(tgz), str(txz), "tar.xz")
    assert r3["source_format"] == "tar.gz"
    assert r3["target_format"] == "tar.xz"
    assert inspect_archive(str(txz))["file_count"] == 3
    assert inspect_archive(str(txz))["format"] == "tar.xz"

    final_zip = tmp_path / "final.zip"
    r4 = repack_archive(str(txz), str(final_zip), "zip")
    assert r4["source_format"] == "tar.xz"
    assert r4["target_format"] == "zip"
    assert inspect_archive(str(final_zip))["file_count"] == 3

    out_dir = tmp_path / "extracted_final"
    files = safe_extract_archive(str(final_zip), str(out_dir))
    assert len(files) == 3
    assert (out_dir / "hello.txt").read_text(encoding="utf-8") == "Xin chào Việt Nam!"
    assert "Hà Nội" in (out_dir / "docs" / "note.txt").read_text(encoding="utf-8")
    assert (out_dir / "data.bin").read_bytes() == bytes(range(64))


def test_archive_7z_password(tmp_path: Path):
    inputs = _make_source_files(tmp_path)
    encrypted = tmp_path / "secret.7z"
    res = create_archive(inputs, str(encrypted), "7z", password="matkhau123")
    assert res["file_count"] == 3

    info = inspect_archive(str(encrypted), password="matkhau123")
    assert info["format"] == "7z"
    assert info["file_count"] == 3

    out_dir = tmp_path / "secret_out"
    files = safe_extract_archive(str(encrypted), str(out_dir), password="matkhau123")
    assert len(files) == 3
    assert (out_dir / "hello.txt").read_text(encoding="utf-8") == "Xin chào Việt Nam!"

    with pytest.raises(ValueError):
        safe_extract_archive(str(encrypted), str(tmp_path / "no_pwd"), password=None)

    with pytest.raises(ValueError):
        safe_extract_archive(str(encrypted), str(tmp_path / "wrong_pwd"), password="sai-mat-khau")

    # Đóng gói lại từ 7z có mật khẩu sang 7z mới với mật khẩu mới.
    reencrypted = tmp_path / "reencrypted.7z"
    repack_archive(
        str(encrypted),
        str(reencrypted),
        "7z",
        password="matkhau123",
        output_password="matkhau456",
    )
    out2 = tmp_path / "reencrypted_out"
    assert len(safe_extract_archive(str(reencrypted), str(out2), password="matkhau456")) == 3


def test_archive_zip_slip_rejected(tmp_path: Path):
    evil_zip = tmp_path / "evil.zip"
    with zipfile.ZipFile(evil_zip, "w") as zf:
        zf.writestr("../../evil.txt", "đã thoát ra ngoài")
        zf.writestr("safe.txt", "an toàn")

    target = tmp_path / "extract_target"
    with pytest.raises(ValueError):
        safe_extract_archive(str(evil_zip), str(target))

    # Không được ghi tệp ra ngoài thư mục đích.
    escaped = (target / "../../evil.txt").resolve()
    assert not escaped.exists()


def test_archive_zip_slip_absolute_and_drive_rejected(tmp_path: Path):
    abs_zip = tmp_path / "abs.zip"
    with zipfile.ZipFile(abs_zip, "w") as zf:
        zf.writestr("/tmp/evil_abs.txt", "x")
    with pytest.raises(ValueError):
        safe_extract_archive(str(abs_zip), str(tmp_path / "out_abs"))

    drive_zip = tmp_path / "drive.zip"
    with zipfile.ZipFile(drive_zip, "w") as zf:
        zf.writestr("C:/Windows/evil_drive.txt", "x")
    with pytest.raises(ValueError):
        safe_extract_archive(str(drive_zip), str(tmp_path / "out_drive"))


def test_archive_zip_bomb_limits(tmp_path: Path, monkeypatch):
    small_zip = tmp_path / "small.zip"
    with zipfile.ZipFile(small_zip, "w") as zf:
        zf.writestr("a.txt", "a" * 50)
        zf.writestr("b.txt", "b" * 50)
        zf.writestr("c.txt", "c" * 50)

    monkeypatch.setattr(archive_converters, "MAX_EXTRACT_FILES", 2)
    with pytest.raises(ValueError, match="quá nhiều tệp"):
        safe_extract_archive(str(small_zip), str(tmp_path / "bomb_files"))

    monkeypatch.undo()

    monkeypatch.setattr(archive_converters, "MAX_EXTRACT_BYTES", 100)
    with pytest.raises(ValueError, match="dung lượng giải nén"):
        safe_extract_archive(str(small_zip), str(tmp_path / "bomb_bytes"))


def test_archive_symlink_entry_rejected(tmp_path: Path):
    link_zip = tmp_path / "link.zip"
    info = zipfile.ZipInfo("link")
    info.external_attr = (0o120777 << 16)
    with zipfile.ZipFile(link_zip, "w") as zf:
        zf.writestr(info, "../../outside")
    with pytest.raises(ValueError):
        safe_extract_archive(str(link_zip), str(tmp_path / "out_link"))


# ---------------------------------------------------------------------------
# E-book tests
# ---------------------------------------------------------------------------


def test_ebook_metadata_and_inspect(tmp_path: Path):
    assert set(EBOOK_INPUT_FORMATS) == {"epub", "mobi", "azw3", "fb2", "cbz", "cbr"}
    assert set(EBOOK_OUTPUT_FORMATS) == {"epub", "pdf", "html", "txt", "docx", "cbz"}
    for collection in (EBOOK_INPUT_FORMATS, EBOOK_OUTPUT_FORMATS):
        for fmt_id, meta in collection.items():
            assert meta["id"] == fmt_id
            assert meta["label"]
            assert meta["ext"].startswith(".")
            assert "/" in meta["mime"]

    assert normalize_ebook_format("EPUB") == "epub"
    assert normalize_ebook_format(".cbz") == "cbz"
    assert normalize_ebook_format("text/html") == "html"
    assert normalize_ebook_format("application/pdf") == "pdf"
    assert normalize_ebook_format("cbr") == "cbr"
    with pytest.raises(ValueError):
        normalize_ebook_format("m4b")
    with pytest.raises(ValueError):
        normalize_ebook_format("")

    epub_path = tmp_path / "truyen.epub"
    _make_epub(epub_path)
    info = inspect_ebook(str(epub_path))
    assert info["format"] == "epub"
    assert info["title"] == "Truyện Việt"
    assert "Nguyễn Văn Ánh" in info["author"]
    assert info["chapter_count"] >= 2
    assert info["page_count"] >= 1
    assert info["is_comic"] is False

    fb2_path = tmp_path / "truyen.fb2"
    _make_fb2(fb2_path)
    fb2_info = inspect_ebook(str(fb2_path))
    assert fb2_info["format"] == "fb2"
    assert fb2_info["title"] == "Truyện FB2"
    assert "Trần" in fb2_info["author"] and "Ánh" in fb2_info["author"]
    assert fb2_info["chapter_count"] == 2
    assert fb2_info["is_comic"] is False

    cbz_path = tmp_path / "comic.cbz"
    _make_cbz(cbz_path)
    cbz_info = inspect_ebook(str(cbz_path))
    assert cbz_info["format"] == "cbz"
    assert cbz_info["title"] == "comic"
    assert cbz_info["is_comic"] is True
    assert cbz_info["page_count"] == 2
    assert cbz_info["chapter_count"] == 0


def test_ebook_epub_to_txt_html_docx_pdf(tmp_path: Path):
    epub_path = tmp_path / "truyen.epub"
    _make_epub(epub_path)
    out_dir = tmp_path / "out"

    # EPUB -> TXT (có ghi đè title/author)
    txt_path = out_dir / "truyen.txt"
    res_txt = convert_ebook(str(epub_path), str(txt_path), "txt", title="Tựa mới", author="Tác giả mới")
    assert res_txt["source_format"] == "epub"
    assert res_txt["target_format"] == "txt"
    assert res_txt["title"] == "Tựa mới"
    assert res_txt["author"] == "Tác giả mới"
    assert res_txt["ext"] == ".txt"
    assert res_txt["mime"] == EBOOK_OUTPUT_FORMATS["txt"]["mime"]
    assert res_txt["output_size"] == txt_path.stat().st_size
    txt_content = txt_path.read_text(encoding="utf-8")
    assert "Tựa mới" in txt_content
    assert "Chương 1: Khởi đầu" in txt_content
    assert "Hà Nội mùa thu" in txt_content
    assert "Huế mộng mơ" in txt_content
    assert "\n\n" in txt_content

    # EPUB -> HTML
    html_path = out_dir / "truyen.html"
    res_html = convert_ebook(str(epub_path), str(html_path), "html")
    assert res_html["source_format"] == "epub"
    assert res_html["target_format"] == "html"
    assert res_html["title"] == "Truyện Việt"
    assert res_html["ext"] == ".html"
    assert res_html["output_size"] == html_path.stat().st_size
    html_content = html_path.read_text(encoding="utf-8")
    assert html_content.lower().startswith("<!doctype html>")
    assert 'charset="utf-8"' in html_content
    assert "<style>" in html_content and "</style>" in html_content
    assert "Truyện Việt" in html_content
    assert "Nguyễn Văn Ánh" in html_content
    assert "Hà Nội mùa thu" in html_content
    assert "Huế mộng mơ" in html_content

    # EPUB -> DOCX
    docx_path = out_dir / "truyen.docx"
    res_docx = convert_ebook(str(epub_path), str(docx_path), "docx")
    assert res_docx["source_format"] == "epub"
    assert res_docx["target_format"] == "docx"
    assert res_docx["ext"] == ".docx"
    assert res_docx["output_size"] == docx_path.stat().st_size
    doc = Document(str(docx_path))
    doc_text = "\n".join(p.text for p in doc.paragraphs)
    assert "Truyện Việt" in doc_text
    assert "Hà Nội mùa thu" in doc_text
    assert "Huế mộng mơ" in doc_text

    # EPUB -> PDF (tiếng Việt có dấu phải trích xuất được)
    pdf_path = out_dir / "truyen.pdf"
    res_pdf = convert_ebook(str(epub_path), str(pdf_path), "pdf")
    assert res_pdf["source_format"] == "epub"
    assert res_pdf["target_format"] == "pdf"
    assert res_pdf["ext"] == ".pdf"
    assert res_pdf["mime"] == "application/pdf"
    assert res_pdf["output_size"] == pdf_path.stat().st_size
    pdf = fitz.open(str(pdf_path))
    try:
        assert pdf.page_count >= 1
        pdf_text = " ".join(" ".join(page.get_text().split()) for page in pdf)
    finally:
        pdf.close()
    assert "Truyện Việt" in pdf_text
    assert "Hà Nội mùa thu" in pdf_text
    assert "Huế mộng mơ" in pdf_text


def test_ebook_fb2_to_epub_and_txt(tmp_path: Path):
    fb2_path = tmp_path / "truyen.fb2"
    _make_fb2(fb2_path)
    out_dir = tmp_path / "out"

    txt_path = out_dir / "fb2.txt"
    res_txt = convert_ebook(str(fb2_path), str(txt_path), "txt")
    assert res_txt["source_format"] == "fb2"
    assert res_txt["target_format"] == "txt"
    assert res_txt["title"] == "Truyện FB2"
    txt_content = txt_path.read_text(encoding="utf-8")
    assert "Hà Nội mùa thu" in txt_content
    assert "Huế mộng mơ" in txt_content
    assert "Chương 1: Hà Nội" in txt_content

    epub_path = out_dir / "fb2.epub"
    res_epub = convert_ebook(str(fb2_path), str(epub_path), "epub")
    assert res_epub["source_format"] == "fb2"
    assert res_epub["target_format"] == "epub"
    assert res_epub["title"] == "Truyện FB2"
    assert res_epub["author"] == "Trần Ánh"
    assert res_epub["ext"] == ".epub"
    assert res_epub["mime"] == EBOOK_OUTPUT_FORMATS["epub"]["mime"]
    assert res_epub["output_size"] == epub_path.stat().st_size

    # Kiểm tra cấu trúc EPUB 3 hợp lệ: có mimetype, nav.xhtml, container.xml.
    with zipfile.ZipFile(epub_path) as zf:
        names = set(zf.namelist())
        assert "mimetype" in names
        assert "META-INF/container.xml" in names
        assert any(name.endswith("nav.xhtml") for name in names)
        assert any(name.endswith(".xhtml") and "chap_" in name for name in names)

    info = inspect_ebook(str(epub_path))
    assert info["format"] == "epub"
    assert info["title"] == "Truyện FB2"
    assert info["author"] == "Trần Ánh"
    assert info["chapter_count"] == 2
    assert info["is_comic"] is False

    # Đọc lại EPUB vừa tạo và chuyển sang txt để chắc chắn nội dung tiếng Việt còn nguyên.
    roundtrip = out_dir / "roundtrip.txt"
    convert_ebook(str(epub_path), str(roundtrip), "txt")
    roundtrip_text = roundtrip.read_text(encoding="utf-8")
    assert "Hà Nội mùa thu" in roundtrip_text
    assert "Huế mộng mơ" in roundtrip_text


def test_ebook_cbz_natural_sort_to_pdf_epub_docx_cbz(tmp_path: Path):
    cbz_path = tmp_path / "comic.cbz"
    _make_cbz(cbz_path)
    out_dir = tmp_path / "out"

    # Natural sort: page_2 phải đứng trước page_10.
    cbz_sorted = out_dir / "sorted.cbz"
    res_cbz = convert_ebook(str(cbz_path), str(cbz_sorted), "cbz")
    assert res_cbz["source_format"] == "cbz"
    assert res_cbz["target_format"] == "cbz"
    with zipfile.ZipFile(cbz_sorted) as zf:
        assert zf.namelist() == ["page_2.png", "page_10.png"]

    # CBZ -> PDF: mỗi ảnh là một trang PDF đầy đủ, đúng thứ tự natural sort.
    pdf_path = out_dir / "comic.pdf"
    res_pdf = convert_ebook(str(cbz_path), str(pdf_path), "pdf")
    assert res_pdf["source_format"] == "cbz"
    assert res_pdf["target_format"] == "pdf"
    assert res_pdf["ext"] == ".pdf"
    assert res_pdf["output_size"] == pdf_path.stat().st_size
    pdf = fitz.open(str(pdf_path))
    try:
        assert pdf.page_count == 2
        pix0 = pdf[0].get_pixmap()
        pix1 = pdf[1].get_pixmap()
        r0, g0, b0 = pix0.pixel(pix0.width // 2, pix0.height // 2)[:3]
        r1, g1, b1 = pix1.pixel(pix1.width // 2, pix1.height // 2)[:3]
        # Trang đầu là page_2 (đỏ), trang sau là page_10 (xanh).
        assert r0 > 200 and g0 < 60 and b0 < 60
        assert b1 > 200 and r1 < 60 and g1 < 60
    finally:
        pdf.close()

    # CBZ -> EPUB
    epub_path = out_dir / "comic.epub"
    res_epub = convert_ebook(str(cbz_path), str(epub_path), "epub")
    assert res_epub["source_format"] == "cbz"
    assert res_epub["target_format"] == "epub"
    assert res_epub["title"] == "comic"
    epub_info = inspect_ebook(str(epub_path))
    assert epub_info["format"] == "epub"
    assert epub_info["title"] == "comic"
    assert epub_info["is_comic"] is False
    assert epub_info["chapter_count"] == 2
    assert epub_info["page_count"] >= 1
    with zipfile.ZipFile(epub_path) as zf:
        names = zf.namelist()
        assert any(name.endswith("nav.xhtml") for name in names)
        assert sum(1 for name in names if "/images/" in f"/{name}" and name.endswith(".png")) == 2

    # CBZ -> DOCX: nhúng đủ 2 ảnh
    docx_path = out_dir / "comic.docx"
    res_docx = convert_ebook(str(cbz_path), str(docx_path), "docx")
    assert res_docx["source_format"] == "cbz"
    assert res_docx["target_format"] == "docx"
    assert res_docx["output_size"] == docx_path.stat().st_size
    doc = Document(str(docx_path))
    assert len(doc.inline_shapes) == 2


def test_archives_and_ebooks_api_endpoints(tmp_path: Path):
    from fastapi.testclient import TestClient
    from web.app import app

    epub_path = tmp_path / "api_book.epub"
    _make_epub(epub_path)

    zip_path = tmp_path / "api_sample.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("hello.txt", "Xin chào Verta v0.6.0")
        zf.writestr("sub/data.txt", "12345")

    with TestClient(app) as client:
        # Archive formats
        r = client.get("/api/archives/formats")
        assert r.status_code == 200
        arc_ids = {item["id"] for item in r.json()["formats"]}
        assert {"zip", "7z", "rar", "tar", "tar.gz", "tar.bz2", "tar.xz"}.issubset(arc_ids)

        # Archive inspect
        r = client.post(
            "/api/archives/inspect",
            files={"file": ("api_sample.zip", zip_path.read_bytes(), "application/zip")},
        )
        assert r.status_code == 200, r.text
        info = r.json()
        assert info["success"] is True
        assert info["file_count"] == 2

        # Archive repack ZIP -> TAR.GZ
        r = client.post(
            "/api/archives/repack",
            files={"file": ("api_sample.zip", zip_path.read_bytes(), "application/zip")},
            data={"target_format": "tar.gz"},
        )
        assert r.status_code == 200, r.text
        repack = r.json()
        assert repack["success"] is True
        assert repack["filename"].endswith(".tar.gz")
        assert repack["download_url"].startswith("/api/download/")

        # Archive create multi-file ZIP
        r = client.post(
            "/api/archives/create",
            files=[
                ("files", ("a.txt", b"hello A", "text/plain")),
                ("files", ("b.txt", b"hello B", "text/plain")),
            ],
            data={"target_format": "zip", "archive_name": "bundle_test"},
        )
        assert r.status_code == 200, r.text
        created = r.json()
        assert created["success"] is True
        assert created["filename"] == "bundle_test.zip"

        # E-book formats
        r = client.get("/api/ebooks/formats")
        assert r.status_code == 200
        in_ids = {item["id"] for item in r.json()["input_formats"]}
        out_ids = {item["id"] for item in r.json()["output_formats"]}
        assert {"epub", "mobi", "azw3", "fb2", "cbz", "cbr"}.issubset(in_ids)
        assert {"epub", "pdf", "html", "txt", "docx", "cbz"}.issubset(out_ids)

        # E-book inspect
        epub_bytes = epub_path.read_bytes()
        r = client.post(
            "/api/ebooks/inspect",
            files={"file": ("api_book.epub", epub_bytes, "application/epub+zip")},
        )
        assert r.status_code == 200, r.text
        eb = r.json()
        assert eb["success"] is True
        assert eb["format"] == "epub"
        assert eb["chapter_count"] >= 1

        # E-book convert EPUB -> PDF
        r = client.post(
            "/api/ebooks/convert",
            files={"file": ("api_book.epub", epub_bytes, "application/epub+zip")},
            data={"target_format": "pdf", "title": "Sách Thử Nghiệm", "author": "Verta"},
        )
        assert r.status_code == 200, r.text
        conv = r.json()
        assert conv["success"] is True
        assert conv["filename"].endswith(".pdf")
        assert conv["download_url"].startswith("/api/download/")
