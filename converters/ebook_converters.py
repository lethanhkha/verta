"""Chuyển đổi sách điện tử và truyện tranh (E-book & Comic converters).

Định dạng đầu vào: EPUB, MOBI, AZW3, FB2, CBZ, CBR.
Định dạng đầu ra: EPUB, PDF, HTML, TXT, DOCX, CBZ.
"""

from __future__ import annotations

import base64
import html as html_lib
import io
import math
import mimetypes
import re
import shutil
import tempfile
import uuid
import zipfile
from pathlib import Path

import fitz
from bs4 import BeautifulSoup

from converters.archive_converters import safe_extract_archive


EBOOK_INPUT_FORMATS: dict[str, dict[str, str]] = {
    "epub": {
        "id": "epub",
        "label": "EPUB",
        "ext": ".epub",
        "mime": "application/epub+zip",
    },
    "mobi": {
        "id": "mobi",
        "label": "MOBI",
        "ext": ".mobi",
        "mime": "application/x-mobipocket-ebook",
    },
    "azw3": {
        "id": "azw3",
        "label": "AZW3 (Kindle)",
        "ext": ".azw3",
        "mime": "application/vnd.amazon.ebook",
    },
    "fb2": {
        "id": "fb2",
        "label": "FictionBook (FB2)",
        "ext": ".fb2",
        "mime": "application/x-fictionbook+xml",
    },
    "cbz": {
        "id": "cbz",
        "label": "Truyện tranh CBZ",
        "ext": ".cbz",
        "mime": "application/vnd.comicbook+zip",
    },
    "cbr": {
        "id": "cbr",
        "label": "Truyện tranh CBR",
        "ext": ".cbr",
        "mime": "application/vnd.comicbook-rar",
    },
}

EBOOK_OUTPUT_FORMATS: dict[str, dict[str, str]] = {
    "epub": {
        "id": "epub",
        "label": "EPUB",
        "ext": ".epub",
        "mime": "application/epub+zip",
    },
    "pdf": {
        "id": "pdf",
        "label": "PDF",
        "ext": ".pdf",
        "mime": "application/pdf",
    },
    "html": {
        "id": "html",
        "label": "HTML",
        "ext": ".html",
        "mime": "text/html",
    },
    "txt": {
        "id": "txt",
        "label": "Văn bản thuần (TXT)",
        "ext": ".txt",
        "mime": "text/plain",
    },
    "docx": {
        "id": "docx",
        "label": "Word (DOCX)",
        "ext": ".docx",
        "mime": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    },
    "cbz": {
        "id": "cbz",
        "label": "Truyện tranh CBZ",
        "ext": ".cbz",
        "mime": "application/vnd.comicbook+zip",
    },
}

_EBOOK_ALIASES: dict[str, str] = {
    "htm": "html",
    "text": "txt",
    "text/plain": "txt",
    "text/html": "html",
    "application/pdf": "pdf",
    "application/epub+zip": "epub",
    "application/x-mobipocket-ebook": "mobi",
    "application/x-mobi": "mobi",
    "application/vnd.amazon.ebook": "azw3",
    "azw": "azw3",
    "application/x-fictionbook+xml": "fb2",
    "application/x-fictionbook": "fb2",
    "fictionbook": "fb2",
    "application/vnd.comicbook+zip": "cbz",
    "application/x-cbz": "cbz",
    "application/vnd.comicbook-rar": "cbr",
    "application/x-cbr": "cbr",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
}

_COMIC_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}

_BASE_CSS = """
* { box-sizing: border-box; }
body {
    font-family: {font_family};
    font-size: 11pt;
    line-height: 1.65;
    color: #1f2937;
    margin: 0;
    padding: 0;
    background: #f3f4f6;
}
.book {
    max-width: 780px;
    margin: 0 auto;
    padding: 36px 28px;
    background: #ffffff;
}
.book-header {
    text-align: center;
    margin-bottom: 32px;
    padding-bottom: 20px;
    border-bottom: 1px solid #e5e7eb;
}
.book-header h1 { font-size: 22pt; margin: 0 0 8px 0; color: #111827; }
.book-header .author { font-size: 12pt; color: #4b5563; margin: 0; }
.chapter { margin-bottom: 28px; }
.chapter h2 { font-size: 15pt; margin: 0 0 12px 0; color: #111827; page-break-after: avoid; }
p { margin: 0 0 9pt 0; text-align: justify; }
h1, h2, h3, h4 { line-height: 1.3; }
img { max-width: 100%; height: auto; }
blockquote { margin: 10pt 0 10pt 18pt; padding-left: 10pt; border-left: 3px solid #d1d5db; color: #4b5563; }
pre { white-space: pre-wrap; font-size: 9.5pt; background: #f9fafb; padding: 8pt; }
.page { text-align: center; margin: 0 0 16px 0; page-break-after: always; }
.page img { max-width: 100%; height: auto; }
@media (max-width: 640px) { .book { padding: 18px 14px; } }
""".strip()


# ---------------------------------------------------------------------------
# Chuẩn hóa định dạng
# ---------------------------------------------------------------------------


def normalize_ebook_format(fmt: str) -> str:
    """Chuẩn hóa định dạng sách/truyện tranh (id, phần mở rộng hoặc MIME)."""
    if not isinstance(fmt, str) or not fmt.strip():
        raise ValueError("Định dạng sách điện tử không được để trống.")
    raw = fmt.strip().lower()
    all_formats = {**EBOOK_INPUT_FORMATS, **EBOOK_OUTPUT_FORMATS}
    if raw in all_formats:
        return raw
    bare = raw.lstrip(".")
    if bare in all_formats:
        return bare
    if bare in _EBOOK_ALIASES:
        return _EBOOK_ALIASES[bare]
    if raw in _EBOOK_ALIASES:
        return _EBOOK_ALIASES[raw]
    supported = ", ".join(sorted(all_formats))
    raise ValueError(
        f"Định dạng sách điện tử không được hỗ trợ: {fmt!r}. "
        f"Các định dạng hợp lệ: {supported}."
    )


def _detect_input_format(path: Path) -> str:
    raw = path.suffix.lower().lstrip(".")
    if not raw:
        raise ValueError(
            f"Không thể nhận diện định dạng đầu vào cho tệp: {path.name}"
        )
    fmt = normalize_ebook_format(raw)
    if fmt not in EBOOK_INPUT_FORMATS:
        supported = ", ".join(EBOOK_INPUT_FORMATS.keys())
        raise ValueError(
            f"Định dạng đầu vào không được hỗ trợ: {raw!r}. "
            f"Các định dạng đầu vào hợp lệ: {supported}."
        )
    return fmt


# ---------------------------------------------------------------------------
# Tiện ích văn bản / HTML
# ---------------------------------------------------------------------------


def _natural_key(value: str) -> list[tuple[int, object]]:
    parts = re.split(r"(\d+)", value)
    key: list[tuple[int, object]] = []
    for part in parts:
        if not part:
            continue
        if part.isdigit():
            key.append((0, int(part)))
        else:
            key.append((1, part.lower()))
    return key


def _clean_text(text: str) -> str:
    text = (text or "").replace("\r\n", "\n").replace("\r", "\n").replace("\xa0", " ")
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in text.split("\n")]
    out: list[str] = []
    for line in lines:
        if line:
            out.append(line)
        elif out and out[-1] != "":
            out.append("")
    while out and out[-1] == "":
        out.pop()
    return "\n".join(out)


def _sanitize_soup(soup: BeautifulSoup) -> BeautifulSoup:
    for bad in soup.find_all(
        ["script", "style", "iframe", "object", "embed", "form", "noscript", "link"]
    ):
        bad.decompose()
    for el in soup.find_all(True):
        for attr in list(el.attrs):
            lower = attr.lower()
            if lower.startswith("on"):
                del el.attrs[attr]
                continue
            if lower in ("href", "src", "xlink:href"):
                val = el.attrs[attr]
                if isinstance(val, list):
                    val = " ".join(str(x) for x in val)
                if re.match(r"^\s*(javascript|vbscript|data:text/html)", str(val), re.I):
                    del el.attrs[attr]
    return soup


def _html_fragment_to_text(fragment: str) -> str:
    soup = BeautifulSoup(fragment or "", "html.parser")
    for bad in soup(["script", "style", "noscript"]):
        bad.decompose()
    for br in soup.find_all("br"):
        br.replace_with("\n")
    blocks = soup.find_all(
        [
            "p", "div", "section", "article", "li", "h1", "h2", "h3", "h4",
            "h5", "h6", "blockquote", "pre", "tr", "table", "ul", "ol",
        ]
    )
    for block in blocks:
        block.insert_after("\n")
    return _clean_text(soup.get_text())


def _chapter_from_html_document(html_text: str, fallback_title: str) -> dict:
    soup = BeautifulSoup(html_text or "", "html.parser")
    body = soup.body or soup
    heading = body.find(["h1", "h2", "h3", "h4"])
    chapter_title = (
        _clean_text(heading.get_text(" ", strip=True)) if heading is not None else ""
    )
    if heading is not None:
        heading.decompose()
    _sanitize_soup(body)
    fragment = body.decode_contents().strip()
    text = _html_fragment_to_text(str(body))
    return {
        "title": chapter_title or fallback_title,
        "html": fragment,
        "text": text,
    }


def _meta_first(book, namespace: str, name: str) -> str:
    try:
        values = book.get_metadata(namespace, name)
    except Exception:
        values = []
    for value, _attrs in values or []:
        if value:
            text = _clean_text(str(value))
            if text:
                return text
    return ""


# ---------------------------------------------------------------------------
# Đọc từng định dạng đầu vào
# ---------------------------------------------------------------------------


def _extract_epub_images(book) -> list[dict]:
    images: list[dict] = []
    try:
        items = book.get_items()
    except Exception:
        items = []
    for item in items:
        media_type = (getattr(item, "media_type", "") or "").lower()
        if media_type.startswith("image/"):
            try:
                content = item.get_content()
            except Exception:
                continue
            if isinstance(content, str):
                content = content.encode("utf-8")
            if content:
                name = Path(getattr(item, "file_name", "") or "").name or f"image_{len(images) + 1}.png"
                images.append({"name": name, "data": bytes(content)})
    return images


def _read_epub(path: Path, source_format: str = "epub") -> dict:
    from ebooklib import epub as ebook_epub

    try:
        book = ebook_epub.read_epub(str(path))
    except Exception as exc:
        raise ValueError(f"Không thể đọc tệp EPUB: {exc}") from exc

    title = _meta_first(book, "DC", "title") or path.stem
    author = _meta_first(book, "DC", "creator")

    chapters: list[dict] = []
    used_ids: set[str] = set()
    spine_entries = list(book.spine or [])
    for entry in spine_entries:
        idref = entry[0] if isinstance(entry, (tuple, list)) else entry
        if idref in used_ids:
            continue
        item = book.get_item_with_id(idref)
        if item is None or not isinstance(item, ebook_epub.EpubHtml):
            continue
        item_name = (getattr(item, "get_name", lambda: "")() or "").lower()
        if (
            idref == "nav"
            or isinstance(item, ebook_epub.EpubNav)
            or item_name.endswith("nav.xhtml")
        ):
            continue
        used_ids.add(idref)
        raw = item.get_content()
        html_text = raw.decode("utf-8", errors="replace") if isinstance(raw, bytes) else str(raw or "")
        chapter = _chapter_from_html_document(
            html_text,
            getattr(item, "title", None) or f"Chương {len(chapters) + 1}",
        )
        chapters.append(chapter)

    if not chapters:
        # Một số EPUB không có spine chuẩn: quét toàn bộ tài liệu HTML.
        for item in book.get_items():
            if not isinstance(item, ebook_epub.EpubHtml):
                continue
            item_name = (getattr(item, "get_name", lambda: "")() or "").lower()
            if isinstance(item, ebook_epub.EpubNav) or item_name.endswith("nav.xhtml"):
                continue
            raw = item.get_content()
            html_text = raw.decode("utf-8", errors="replace") if isinstance(raw, bytes) else str(raw or "")
            chapter = _chapter_from_html_document(
                html_text,
                getattr(item, "title", None) or f"Chương {len(chapters) + 1}",
            )
            chapters.append(chapter)

    return {
        "format": source_format,
        "title": title,
        "author": author,
        "chapters": chapters,
        "images": _extract_epub_images(book),
        "pages": [],
        "is_comic": False,
    }


def _read_mobi(path: Path, fmt: str) -> dict:
    import mobi

    try:
        tempdir, main_path = mobi.extract(str(path))
    except Exception as exc:
        raise ValueError(f"Không thể trích xuất tệp MOBI/AZW3: {exc}") from exc

    try:
        extracted = Path(main_path)
        if not extracted.is_file():
            raise ValueError("Không tìm thấy nội dung đã trích xuất từ tệp MOBI/AZW3.")
        suffix = extracted.suffix.lower()
        if suffix == ".epub":
            data = _read_epub(extracted, source_format=fmt)
            if not data["title"]:
                data["title"] = path.stem
            return data
        if suffix in (".html", ".htm", ".xhtml"):
            html_text = extracted.read_text(encoding="utf-8", errors="replace")
            soup = BeautifulSoup(html_text, "html.parser")
            title_tag = soup.find("title")
            title = (
                _clean_text(title_tag.get_text(" ", strip=True))
                if title_tag is not None
                else ""
            ) or path.stem
            chapter = _chapter_from_html_document(html_text, "Chương 1")
            return {
                "format": fmt,
                "title": title,
                "author": "",
                "chapters": [chapter],
                "images": [],
                "pages": [],
                "is_comic": False,
            }
        raise ValueError(
            f"Định dạng nội dung trích xuất từ MOBI/AZW3 không được hỗ trợ: {suffix}"
        )
    finally:
        shutil.rmtree(tempdir, ignore_errors=True)


def _read_fb2(path: Path) -> dict:
    try:
        raw = path.read_bytes()
    except OSError as exc:
        raise ValueError(f"Không thể đọc tệp FB2: {exc}") from exc

    try:
        soup = BeautifulSoup(raw, "xml")
    except Exception as exc:
        raise ValueError(f"Không thể phân tích tệp FB2: {exc}") from exc

    title_info = soup.find("title-info")
    title = path.stem
    author = ""
    if title_info is not None:
        book_title = title_info.find("book-title")
        if book_title is not None:
            candidate = _clean_text(book_title.get_text(" ", strip=True))
            if candidate:
                title = candidate
        author_tag = title_info.find("author")
        if author_tag is not None:
            parts: list[str] = []
            for tag_name in ("first-name", "middle-name", "last-name"):
                tag = author_tag.find(tag_name)
                if tag is not None:
                    txt = _clean_text(tag.get_text(" ", strip=True))
                    if txt:
                        parts.append(txt)
            if not parts:
                nick = author_tag.find("nickname")
                if nick is not None:
                    txt = _clean_text(nick.get_text(" ", strip=True))
                    if txt:
                        parts.append(txt)
            author = " ".join(parts)

    chapters: list[dict] = []
    for body in soup.find_all("body"):
        sections = body.find_all("section", recursive=False)
        if not sections:
            sections = [body]
        for section in sections:
            title_tag = section.find("title", recursive=False)
            chapter_title = (
                _clean_text(title_tag.get_text(" ", strip=True))
                if title_tag is not None
                else f"Chương {len(chapters) + 1}"
            )
            paragraphs: list[str] = []
            for elem in section.find_all(["p", "subtitle", "text-author"]):
                # Bỏ qua đoạn nằm trong phần tử con lồng trong title.
                txt = _clean_text(elem.get_text(" ", strip=True))
                if txt:
                    paragraphs.append(txt)
            if not paragraphs:
                fallback = _clean_text(section.get_text("\n", strip=True))
                if fallback and fallback != chapter_title:
                    paragraphs = [fallback]
            text = "\n\n".join(paragraphs)
            fragment = "".join(
                f"<p>{html_lib.escape(paragraph)}</p>" for paragraph in paragraphs
            )
            chapters.append(
                {"title": chapter_title or f"Chương {len(chapters) + 1}", "html": fragment, "text": text}
            )

    if not chapters:
        fallback_text = _clean_text(soup.get_text("\n", strip=True))
        chapters.append(
            {
                "title": title,
                "html": "".join(
                    f"<p>{html_lib.escape(p)}</p>"
                    for p in fallback_text.split("\n\n")
                    if p.strip()
                ),
                "text": fallback_text,
            }
        )

    return {
        "format": "fb2",
        "title": title,
        "author": author,
        "chapters": chapters,
        "images": [],
        "pages": [],
        "is_comic": False,
    }


def _read_comic(path: Path, fmt: str, workdir: Path) -> dict:
    extract_dir = workdir / "comic"
    try:
        extracted = safe_extract_archive(str(path), str(extract_dir))
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"Không thể giải nén tệp truyện tranh {fmt.upper()}: {exc}") from exc

    root = extract_dir.resolve()
    image_paths = [
        p
        for p in extracted
        if p.is_file() and p.suffix.lower() in _COMIC_IMAGE_EXTS
    ]

    def sort_key(p: Path) -> list[tuple[int, object]]:
        try:
            rel = p.relative_to(root).as_posix()
        except ValueError:
            rel = p.name
        return _natural_key(rel)

    image_paths.sort(key=sort_key)
    if not image_paths:
        raise ValueError(
            "Không tìm thấy trang ảnh hợp lệ (.jpg, .jpeg, .png, .webp) trong tệp truyện tranh."
        )

    return {
        "format": fmt,
        "title": path.stem,
        "author": "",
        "chapters": [],
        "images": [],
        "pages": image_paths,
        "is_comic": True,
    }


def _read_ebook(path: Path, fmt: str, workdir: Path) -> dict:
    if fmt == "epub":
        return _read_epub(path, source_format="epub")
    if fmt in ("mobi", "azw3"):
        return _read_mobi(path, fmt)
    if fmt == "fb2":
        return _read_fb2(path)
    if fmt in ("cbz", "cbr"):
        return _read_comic(path, fmt, workdir)
    raise ValueError(f"Định dạng đầu vào không được hỗ trợ: {fmt}")


# ---------------------------------------------------------------------------
# Kiểm tra thông tin sách
# ---------------------------------------------------------------------------


def _estimate_pages(chapters: list[dict]) -> int:
    if not chapters:
        return 0
    total_chars = 0
    for chapter in chapters:
        total_chars += len(chapter.get("title", "")) + len(chapter.get("text", ""))
    return max(1, math.ceil(total_chars / 1800))


def inspect_ebook(input_path: str) -> dict:
    """Xem thông tin cơ bản của sách điện tử / truyện tranh."""
    p = Path(input_path)
    if not p.is_file():
        raise ValueError(f"Không tìm thấy tệp đầu vào: {p}")
    fmt = _detect_input_format(p)
    with tempfile.TemporaryDirectory(prefix="verta_ebook_inspect_") as tmp:
        data = _read_ebook(p, fmt, Path(tmp))
        if data["is_comic"]:
            page_count = len(data["pages"])
        else:
            page_count = _estimate_pages(data["chapters"])
        return {
            "format": fmt,
            "title": data["title"],
            "author": data["author"],
            "chapter_count": len(data["chapters"]),
            "page_count": page_count,
            "is_comic": bool(data["is_comic"]),
        }


# ---------------------------------------------------------------------------
# Ghi định dạng đầu ra
# ---------------------------------------------------------------------------


def _unique_name(name: str, used: set[str], default_ext: str = ".png") -> str:
    base = Path(str(name).replace("\\", "/")).name or f"image{default_ext}"
    base = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", base).strip() or f"image{default_ext}"
    if "." not in base:
        base = f"{base}{default_ext}"
    stem = Path(base).stem
    suffix = Path(base).suffix
    candidate = base
    counter = 2
    while candidate.lower() in used:
        candidate = f"{stem}_{counter}{suffix}"
        counter += 1
    used.add(candidate.lower())
    return candidate


def _write_txt(data: dict, output_path: Path, title: str, author: str) -> None:
    blocks: list[str] = []
    if title or author:
        header = "\n".join(part for part in (title, author) if part)
        blocks.append(header)

    if data["is_comic"]:
        page_blocks = [f"Trang {index}" for index in range(1, len(data["pages"]) + 1)]
        if page_blocks:
            blocks.append("\n\n".join(page_blocks))
    else:
        for index, chapter in enumerate(data["chapters"], 1):
            heading = chapter.get("title") or f"Chương {index}"
            body = chapter.get("text") or ""
            blocks.append(f"{heading}\n\n{body}".strip())

    content = "\n\n".join(block for block in blocks if block).strip() + "\n"
    output_path.write_text(content, encoding="utf-8")


def _base_css(primary_font: str | None = None) -> str:
    font_family = '"Segoe UI", "DejaVu Sans", "Noto Sans", Arial, sans-serif'
    if primary_font:
        font_family = f'"{primary_font}", {font_family}'
    return _BASE_CSS.replace("{font_family}", font_family)


def _build_book_body(data: dict, title: str, author: str) -> str:
    parts: list[str] = []
    if title or author:
        author_html = f'<p class="author">{html_lib.escape(author)}</p>' if author else ""
        parts.append(
            '<header class="book-header">'
            f"<h1>{html_lib.escape(title)}</h1>{author_html}"
            "</header>"
        )

    if data["is_comic"]:
        for index, page_path in enumerate(data["pages"], 1):
            try:
                image_bytes = page_path.read_bytes()
            except OSError:
                continue
            mime = mimetypes.guess_type(page_path.name)[0] or "image/png"
            b64 = base64.b64encode(image_bytes).decode("ascii")
            parts.append(
                f'<section class="page"><img src="data:{mime};base64,{b64}" '
                f'alt="Trang {index}"/></section>'
            )
        return "\n".join(parts)

    for index, chapter in enumerate(data["chapters"], 1):
        heading = chapter.get("title") or f"Chương {index}"
        body_html = chapter.get("html") or ""
        if not body_html and chapter.get("text"):
            body_html = "".join(
                f"<p>{html_lib.escape(paragraph)}</p>"
                for paragraph in chapter["text"].split("\n\n")
                if paragraph.strip()
            )
        parts.append(
            f'<section class="chapter" id="chapter-{index}">'
            f"<h2>{html_lib.escape(heading)}</h2>{body_html}</section>"
        )
    if not data["chapters"]:
        parts.append('<section class="chapter"><p></p></section>')
    return "\n".join(parts)


def _html_document(body: str, title: str, css: str) -> str:
    return (
        "<!DOCTYPE html>\n"
        '<html lang="vi">\n'
        "<head>\n"
        '<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"<title>{html_lib.escape(title or 'Sách điện tử')}</title>\n"
        f"<style>\n{css}\n</style>\n"
        "</head>\n"
        "<body>\n"
        f'<main class="book">\n{body}\n</main>\n'
        "</body>\n"
        "</html>\n"
    )


def _write_html(data: dict, output_path: Path, title: str, author: str) -> None:
    body = _build_book_body(data, title, author)
    document = _html_document(body, title, _base_css())
    output_path.write_text(document, encoding="utf-8")


def _write_docx(data: dict, output_path: Path, title: str, author: str) -> None:
    from docx import Document
    from docx.shared import Inches

    doc = Document()
    try:
        normal = doc.styles["Normal"]
        normal.font.name = "Segoe UI"
    except Exception:
        pass

    if title:
        doc.add_heading(title, level=0)
    if author:
        doc.add_paragraph(author)

    if data["is_comic"]:
        for index, page_path in enumerate(data["pages"], 1):
            try:
                doc.add_picture(str(page_path), width=Inches(6.2))
            except Exception as exc:
                raise ValueError(
                    f"Không thể chèn ảnh trang {index} vào DOCX: {exc}"
                ) from exc
    else:
        for index, chapter in enumerate(data["chapters"], 1):
            heading = chapter.get("title") or f"Chương {index}"
            doc.add_heading(heading, level=1)
            text = chapter.get("text") or ""
            for paragraph in re.split(r"\n\s*\n", text):
                paragraph = paragraph.strip()
                if paragraph:
                    doc.add_paragraph(paragraph)
    doc.save(str(output_path))


# ----------------------------- PDF -----------------------------------------


def _find_unicode_font() -> Path | None:
    candidates = [
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\tahoma.ttf",
        r"C:\Windows\Fonts\calibri.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/truetype/noto/NotoSans.ttf",
        "/usr/share/fonts/noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/google-noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/Library/Fonts/Arial.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
    ]
    for candidate in candidates:
        font_path = Path(candidate)
        if font_path.is_file():
            return font_path
    return None


def _story_to_pdf_file(html_doc: str, output_path: Path, font_path: Path | None) -> None:
    css = _base_css("VertaSans" if font_path else None)
    css += "\n.book { max-width: none; margin: 0; padding: 0; background: transparent; }\nbody { background: transparent; }\n"
    archive = None
    if font_path is not None:
        css = (
            f'@font-face {{ font-family: "VertaSans"; src: url("{font_path.name}"); }}\n'
            + css
        )
        archive = fitz.Archive(str(font_path.parent))

    if archive is not None:
        story = fitz.Story(html=html_doc, user_css=css, archive=archive)
    else:
        story = fitz.Story(html=html_doc, user_css=css)

    writer = fitz.DocumentWriter(str(output_path))
    try:
        mediabox = fitz.paper_rect("a4")
        where = mediabox + (54, 54, -54, -54)
        page_guard = 0
        while True:
            device = writer.begin_page(mediabox)
            more, _filled = story.place(where)
            story.draw(device)
            writer.end_page()
            page_guard += 1
            if not more or page_guard > 20000:
                break
    finally:
        writer.close()


def _write_pdf_text(data: dict, output_path: Path, title: str, author: str) -> None:
    body = _build_book_body(data, title, author)
    html_doc = (
        "<!DOCTYPE html>\n"
        '<html lang="vi"><head><meta charset="utf-8"/>'
        f"<title>{html_lib.escape(title or 'Sách điện tử')}</title></head>"
        f"<body>{body}</body></html>"
    )
    font_path = _find_unicode_font()
    try:
        _story_to_pdf_file(html_doc, output_path, font_path)
    except Exception:
        # Dự phòng an toàn nếu font trên đĩa không dùng được với Story.
        _story_to_pdf_file(html_doc, output_path, None)


def _append_image_as_pdf_page(pdf_doc: fitz.Document, page_path: Path) -> None:
    try:
        img_doc = fitz.open(str(page_path))
        try:
            if img_doc.page_count < 1:
                raise ValueError("Ảnh không có trang hợp lệ.")
            pdf_bytes = img_doc.convert_to_pdf()
        finally:
            img_doc.close()
        src_pdf = fitz.open("pdf", pdf_bytes)
        try:
            pdf_doc.insert_pdf(src_pdf)
        finally:
            src_pdf.close()
        return
    except Exception:
        pass

    from PIL import Image

    try:
        with Image.open(page_path) as im:
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGB")
            buf = io.BytesIO()
            im.save(buf, format="PNG")
            png_bytes = buf.getvalue()
    except Exception as exc:
        raise ValueError(f"Không thể xử lý ảnh trang truyện {page_path.name}: {exc}") from exc

    img_doc = fitz.open(stream=png_bytes, filetype="png")
    try:
        pdf_bytes = img_doc.convert_to_pdf()
    finally:
        img_doc.close()
    src_pdf = fitz.open("pdf", pdf_bytes)
    try:
        pdf_doc.insert_pdf(src_pdf)
    finally:
        src_pdf.close()


def _write_pdf_comic(data: dict, output_path: Path) -> None:
    pdf_doc = fitz.open()
    try:
        for page_path in data["pages"]:
            _append_image_as_pdf_page(pdf_doc, page_path)
        if pdf_doc.page_count == 0:
            raise ValueError("Không có trang ảnh nào để tạo PDF.")
        pdf_doc.save(str(output_path), garbage=3, deflate=True)
    finally:
        pdf_doc.close()


def _write_pdf(data: dict, output_path: Path, title: str, author: str) -> None:
    if data["is_comic"]:
        _write_pdf_comic(data, output_path)
    else:
        _write_pdf_text(data, output_path, title, author)


# ----------------------------- EPUB ----------------------------------------


def _xhtml_document(title: str, body: str) -> str:
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<!DOCTYPE html>\n"
        '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="vi" lang="vi">\n'
        "<head>\n"
        '  <meta charset="utf-8"/>\n'
        f"  <title>{html_lib.escape(title)}</title>\n"
        "</head>\n"
        f"<body>\n{body}\n</body>\n"
        "</html>\n"
    )


def _write_epub(data: dict, output_path: Path, title: str, author: str) -> None:
    from ebooklib import epub as eb

    book = eb.EpubBook()
    book.set_identifier(f"urn:uuid:{uuid.uuid4()}")
    book.set_title(title or "Không tiêu đề")
    book.set_language("vi")
    book.add_author(author or "Không rõ")

    chapters = []
    if data["is_comic"]:
        used_names: set[str] = set()
        for index, page_path in enumerate(data["pages"], 1):
            content = page_path.read_bytes()
            file_name = _unique_name(page_path.name, used_names)
            media_type = mimetypes.guess_type(file_name)[0] or "image/png"
            image_item = eb.EpubImage()
            image_item.file_name = f"images/{file_name}"
            image_item.media_type = media_type
            image_item.content = content
            book.add_item(image_item)

            chapter_title = f"Trang {index}"
            body = (
                '<div style="text-align:center;">'
                f'<img src="images/{html_lib.escape(file_name)}" '
                f'alt="{html_lib.escape(chapter_title)}" />'
                "</div>"
            )
            chapter = eb.EpubHtml(
                title=chapter_title,
                file_name=f"page_{index:04d}.xhtml",
                lang="vi",
            )
            chapter.content = _xhtml_document(chapter_title, body)
            book.add_item(chapter)
            chapters.append(chapter)
    else:
        for index, ch in enumerate(data["chapters"], 1):
            chapter_title = ch.get("title") or f"Chương {index}"
            body_html = ch.get("html") or ""
            if not body_html and ch.get("text"):
                body_html = "".join(
                    f"<p>{html_lib.escape(paragraph)}</p>"
                    for paragraph in ch["text"].split("\n\n")
                    if paragraph.strip()
                )
            body = f"<h1>{html_lib.escape(chapter_title)}</h1>\n{body_html}"
            chapter = eb.EpubHtml(
                title=chapter_title,
                file_name=f"chap_{index:04d}.xhtml",
                lang="vi",
            )
            chapter.content = _xhtml_document(chapter_title, body)
            book.add_item(chapter)
            chapters.append(chapter)

    if not chapters:
        chapter = eb.EpubHtml(title=title or "Nội dung", file_name="chap_0001.xhtml", lang="vi")
        chapter.content = _xhtml_document(title or "Nội dung", "<p></p>")
        book.add_item(chapter)
        chapters.append(chapter)

    book.toc = tuple(chapters)
    book.add_item(eb.EpubNcx())
    book.add_item(eb.EpubNav())
    book.spine = ["nav"] + chapters
    eb.write_epub(str(output_path), book)


# ----------------------------- CBZ -----------------------------------------


def _render_text_pages_png(data: dict, title: str, author: str) -> list[bytes]:
    with tempfile.TemporaryDirectory(prefix="verta_cbz_render_") as tmp:
        pdf_path = Path(tmp) / "render.pdf"
        _write_pdf_text(data, pdf_path, title, author)
        doc = fitz.open(str(pdf_path))
        try:
            pages: list[bytes] = []
            for page in doc:
                pix = page.get_pixmap(dpi=150)
                pages.append(pix.tobytes("png"))
            return pages
        finally:
            doc.close()


def _write_cbz(data: dict, output_path: Path, title: str, author: str) -> None:
    with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        if data["is_comic"]:
            used_names: set[str] = set()
            for page_path in data["pages"]:
                name = _unique_name(page_path.name, used_names)
                zf.write(str(page_path), arcname=name)
            return

        if data.get("images"):
            used_names = set()
            for image in data["images"]:
                name = _unique_name(image["name"], used_names)
                zf.writestr(name, image["data"])
            return

        # Không có ảnh nhúng: kết xuất các trang PDF thành PNG.
        png_pages = _render_text_pages_png(data, title, author)
        for index, png_bytes in enumerate(png_pages, 1):
            zf.writestr(f"page_{index:03d}.png", png_bytes)


# ---------------------------------------------------------------------------
# API công khai
# ---------------------------------------------------------------------------


def convert_ebook(
    input_path: str,
    output_path: str,
    target_format: str,
    title: str | None = None,
    author: str | None = None,
) -> dict:
    """Chuyển đổi sách điện tử / truyện tranh sang định dạng đích."""
    src = Path(input_path)
    if not src.is_file():
        raise ValueError(f"Không tìm thấy tệp đầu vào: {src}")

    source_format = _detect_input_format(src)
    target_fmt = normalize_ebook_format(target_format)
    if target_fmt not in EBOOK_OUTPUT_FORMATS:
        supported = ", ".join(EBOOK_OUTPUT_FORMATS.keys())
        raise ValueError(
            f"Định dạng đầu ra không được hỗ trợ: {target_format!r}. "
            f"Các định dạng đầu ra hợp lệ: {supported}."
        )

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="verta_ebook_") as tmp:
        data = _read_ebook(src, source_format, Path(tmp))
        final_title = title.strip() if isinstance(title, str) and title.strip() else data["title"]
        if isinstance(author, str) and author.strip():
            final_author = author.strip()
        elif author is not None and author == "":
            final_author = ""
        else:
            final_author = data["author"]

        try:
            if target_fmt == "txt":
                _write_txt(data, out, final_title, final_author)
            elif target_fmt == "html":
                _write_html(data, out, final_title, final_author)
            elif target_fmt == "docx":
                _write_docx(data, out, final_title, final_author)
            elif target_fmt == "pdf":
                _write_pdf(data, out, final_title, final_author)
            elif target_fmt == "epub":
                _write_epub(data, out, final_title, final_author)
            elif target_fmt == "cbz":
                _write_cbz(data, out, final_title, final_author)
            else:  # pragma: no cover - đã kiểm tra ở trên
                raise ValueError(f"Định dạng đầu ra không được hỗ trợ: {target_fmt}")
        except ValueError:
            out.unlink(missing_ok=True)
            raise
        except Exception as exc:
            out.unlink(missing_ok=True)
            raise ValueError(
                f"Không thể chuyển đổi sách sang {target_fmt.upper()}: {exc}"
            ) from exc

    meta = EBOOK_OUTPUT_FORMATS[target_fmt]
    return {
        "source_format": source_format,
        "target_format": target_fmt,
        "title": final_title,
        "author": final_author,
        "output_size": out.stat().st_size,
        "ext": meta["ext"],
        "mime": meta["mime"],
    }
