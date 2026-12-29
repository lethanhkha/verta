import csv
import html
import io
import json
import re
import shutil
import tempfile
from datetime import date, datetime, time
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Dict, List, Optional

import fitz  # PyMuPDF
import markdown
from docx import Document as DocxDocument
from docx.shared import Pt
from openpyxl import Workbook, load_workbook

from converters.base import ConversionResult
from converters.office_engine import (
    convert_office_to_pdf,
    convert_with_soffice,
    find_unicode_font,
)
from converters.pdf_tools import _sanitize_stem


DOCUMENT_FORMAT_MATRIX: Dict[str, List[str]] = {
    ".docx": ["pdf", "png"],
    ".doc": ["pdf", "png"],
    ".rtf": ["pdf", "png"],
    ".odt": ["pdf", "png"],
    ".xlsx": ["pdf", "png", "csv", "json"],
    ".xls": ["pdf", "png", "csv", "json"],
    ".ods": ["pdf", "png", "csv", "json"],
    ".csv": ["xlsx", "json", "pdf"],
    ".pptx": ["pdf", "png"],
    ".ppt": ["pdf", "png"],
    ".odp": ["pdf", "png"],
    ".md": ["pdf", "html", "docx"],
    ".html": ["pdf", "txt"],
    ".htm": ["pdf", "txt"],
    ".txt": ["pdf", "docx"],
}

OFFICE_EXTENSIONS = {
    ".docx", ".doc", ".rtf", ".odt",
    ".xlsx", ".xls", ".ods",
    ".pptx", ".ppt", ".odp",
}

SPREADSHEET_EXTENSIONS = {".xlsx", ".xls", ".ods"}

TEXT_ENCODINGS = ["utf-8-sig", "utf-8", "utf-16", "utf-16-le", "cp1258", "cp1252", "latin-1"]


def _read_text(path: Path) -> str:
    for enc in TEXT_ENCODINGS:
        try:
            return path.read_text(encoding=enc)
        except (UnicodeDecodeError, LookupError):
            continue
    return path.read_text(encoding="utf-8", errors="replace")


def _cell_to_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    return str(value)


def _json_value(value: Any) -> Any:
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def _rows_to_json_records(rows: List[List[Any]]) -> List[Dict[str, Any]]:
    if not rows:
        return []
    headers: List[str] = []
    seen: Dict[str, int] = {}
    for idx, cell in enumerate(rows[0]):
        name = _cell_to_text(cell).strip() or f"column_{idx + 1}"
        if name in seen:
            seen[name] += 1
            name = f"{name}_{seen[name]}"
        else:
            seen[name] = 1
        headers.append(name)

    records: List[Dict[str, Any]] = []
    for row in rows[1:]:
        values = list(row)
        if not any(_cell_to_text(v).strip() for v in values):
            continue
        record: Dict[str, Any] = {}
        for idx, header in enumerate(headers):
            value = values[idx] if idx < len(values) else ""
            record[header] = _json_value(value)
        records.append(record)
    return records


def _read_csv_rows(path: Path) -> List[List[str]]:
    text = _read_text(path)
    reader = csv.reader(io.StringIO(text))
    return [list(row) for row in reader]


def _build_pdf_css() -> tuple[str, Optional[fitz.Archive]]:
    font_path = find_unicode_font()
    base_css = (
        "body { font-size: 11pt; line-height: 1.5; color: #1f2937; }"
        " h1 { font-size: 20pt; margin-bottom: 8pt; }"
        " h2 { font-size: 16pt; } h3 { font-size: 13pt; }"
        " p { margin: 0 0 6pt 0; }"
        " table { border-collapse: collapse; width: 100%; }"
        " th, td { border: 1px solid #94a3b8; padding: 5px 7px; text-align: left; vertical-align: top; }"
        " th { background-color: #f1f5f9; font-weight: bold; }"
        " pre, code { font-family: monospace; background-color: #f8fafc; }"
        " pre { padding: 6pt; white-space: pre-wrap; }"
        " blockquote { border-left: 3pt solid #cbd5e1; padding-left: 8pt; color: #475569; }"
    )
    if font_path and font_path.is_file():
        font_css = (
            f'@font-face {{ font-family: "VNDoc"; src: url("{font_path.name}"); }}'
            ' body { font-family: "VNDoc", sans-serif; }'
        )
        try:
            archive = fitz.Archive(str(font_path.parent))
        except Exception:
            archive = None
        if archive is not None:
            return font_css + base_css, archive
    return 'body { font-family: sans-serif; }' + base_css, None


def _render_html_to_pdf(html_content: str, out_path: Path) -> None:
    css, archive = _build_pdf_css()
    kwargs: Dict[str, Any] = {"html": html_content, "user_css": css}
    if archive is not None:
        kwargs["archive"] = archive
    story = fitz.Story(**kwargs)
    writer = fitz.DocumentWriter(str(out_path))
    try:
        mediabox = fitz.paper_rect("a4")
        where = mediabox + (36, 36, -36, -36)
        more = 1
        while more:
            device = writer.begin_page(mediabox)
            more, _ = story.place(where)
            story.draw(device)
            writer.end_page()
    finally:
        writer.close()


def _wrap_html_document(body: str, title: str = "Document") -> str:
    return (
        "<!DOCTYPE html>\n"
        '<html lang="vi">\n'
        "<head>\n"
        '<meta charset="utf-8">\n'
        f"<title>{html.escape(title)}</title>\n"
        "</head>\n"
        f"<body>\n{body}\n</body>\n"
        "</html>\n"
    )


def _rows_to_html_table(rows: List[List[Any]]) -> str:
    if not rows:
        return "<p>Bảng dữ liệu trống.</p>"
    header = rows[0]
    body_rows = rows[1:]
    parts = ["<table>", "<thead><tr>"]
    for cell in header:
        parts.append(f"<th>{html.escape(_cell_to_text(cell))}</th>")
    parts.append("</tr></thead>")
    parts.append("<tbody>")
    for row in body_rows:
        parts.append("<tr>")
        for cell in row:
            parts.append(f"<td>{html.escape(_cell_to_text(cell))}</td>")
        parts.append("</tr>")
    parts.append("</tbody></table>")
    return "\n".join(parts)


def _load_spreadsheet_rows(path: Path, tmp_dir: Path) -> List[List[Any]]:
    source = path
    if path.suffix.lower() in (".xls", ".ods"):
        converted = tmp_dir / f"{path.stem}.xlsx"
        try:
            convert_with_soffice(path, converted, "xlsx")
        except Exception as exc:
            raise RuntimeError(
                f"Không thể đọc tệp {path.suffix} bằng openpyxl; cần LibreOffice để chuyển đổi trước: {exc}"
            ) from exc
        source = converted

    wb = None
    try:
        wb = load_workbook(str(source), data_only=True, read_only=True)
        ws = wb.active
        rows: List[List[Any]] = []
        if ws is not None:
            for row in ws.iter_rows(values_only=True):
                rows.append(list(row))
        return rows
    except Exception as exc:
        raise RuntimeError(f"Không thể đọc bảng tính: {exc}") from exc
    finally:
        if wb is not None:
            wb.close()


def _html_to_plain_text(html_content: str) -> str:
    class _TextExtractor(HTMLParser):
        BLOCK_TAGS = {
            "p", "div", "br", "li", "tr", "table", "h1", "h2", "h3", "h4", "h5", "h6",
            "section", "article", "header", "footer", "pre", "blockquote", "hr", "ul", "ol",
        }
        SKIP_TAGS = {"script", "style", "head", "noscript", "template"}

        def __init__(self) -> None:
            super().__init__(convert_charrefs=True)
            self._skip_depth = 0
            self._parts: List[str] = []

        def handle_starttag(self, tag: str, attrs) -> None:
            t = tag.lower()
            if t in self.SKIP_TAGS:
                self._skip_depth += 1
                return
            if self._skip_depth:
                return
            if t in ("br", "hr"):
                self._parts.append("\n")
            elif t in ("td", "th"):
                self._parts.append(" ")
            elif t in self.BLOCK_TAGS:
                self._parts.append("\n")

        def handle_startendtag(self, tag: str, attrs) -> None:
            t = tag.lower()
            if not self._skip_depth and t in ("br", "hr"):
                self._parts.append("\n")

        def handle_endtag(self, tag: str) -> None:
            t = tag.lower()
            if t in self.SKIP_TAGS:
                if self._skip_depth > 0:
                    self._skip_depth -= 1
                return
            if not self._skip_depth and t in self.BLOCK_TAGS:
                self._parts.append("\n")

        def handle_data(self, data: str) -> None:
            if self._skip_depth == 0:
                self._parts.append(data)

        def get_text(self) -> str:
            raw = "".join(self._parts).replace("\r\n", "\n").replace("\r", "\n")
            lines = [re.sub(r"[ \t]+", " ", line).strip() for line in raw.split("\n")]
            out: List[str] = []
            prev_blank = False
            for line in lines:
                if line:
                    out.append(line)
                    prev_blank = False
                elif out and not prev_blank:
                    out.append("")
                    prev_blank = True
            while out and not out[-1]:
                out.pop()
            return "\n".join(out)

    parser = _TextExtractor()
    parser.feed(html_content)
    parser.close()
    return parser.get_text()


def _create_docx_from_text(text: str, out_path: Path, markdown_mode: bool = False) -> None:
    doc = DocxDocument()
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)

    if not markdown_mode:
        for line in text.splitlines():
            p = doc.add_paragraph()
            if line.strip():
                p.add_run(line)
        doc.save(str(out_path))
        return

    in_code_block = False
    for raw_line in text.splitlines():
        line = raw_line.rstrip()
        if line.strip().startswith("```"):
            in_code_block = not in_code_block
            continue
        if in_code_block:
            p = doc.add_paragraph()
            run = p.add_run(raw_line)
            run.font.name = "Consolas"
            run.font.size = Pt(10)
            continue
        if not line.strip():
            continue
        heading = re.match(r"^(#{1,6})\s+(.*)$", line.strip())
        if heading:
            level = min(len(heading.group(1)), 6)
            doc.add_heading(heading.group(2).strip(), level=level)
            continue
        bullet = re.match(r"^\s*[-*+]\s+(.*)$", line)
        if bullet:
            doc.add_paragraph(bullet.group(1).strip(), style="List Bullet")
            continue
        numbered = re.match(r"^\s*\d+\.\s+(.*)$", line)
        if numbered:
            doc.add_paragraph(numbered.group(1).strip(), style="List Number")
            continue
        doc.add_paragraph(line.strip())
    doc.save(str(out_path))


def _success_single(
    out_path: Path,
    output_dir: Path,
    input_name: str,
    message: str,
    extra: Optional[Dict[str, Any]] = None,
) -> ConversionResult:
    rel_path = out_path.relative_to(output_dir).as_posix()
    extra_data: Dict[str, Any] = {
        "filename": out_path.name,
        "relative_path": rel_path,
        "size_bytes": out_path.stat().st_size if out_path.exists() else 0,
        "is_multi_page": False,
        "download_url": f"/api/download/{rel_path}",
    }
    if extra:
        extra_data.update(extra)
    return ConversionResult(
        success=True,
        input_file=input_name,
        output_files=[str(out_path)],
        message=message,
        extra_data=extra_data,
    )


def _office_to_png(
    input_path: Path,
    output_dir: Path,
    base_name: str,
    dpi: int,
    input_name: str,
) -> ConversionResult:
    safe_dpi = max(72, min(int(dpi or 150), 300))
    folder_name = f"doc_img_{base_name}"
    target_dir = output_dir / folder_name
    target_dir.mkdir(parents=True, exist_ok=True)

    tmp_dir = Path(tempfile.mkdtemp(prefix="doc_pdf_"))
    tmp_pdf = tmp_dir / f"{base_name}.pdf"
    items: List[Dict[str, Any]] = []
    output_files: List[str] = []
    doc = None
    try:
        convert_office_to_pdf(input_path, tmp_pdf)
        doc = fitz.open(str(tmp_pdf))
        page_count = doc.page_count
        for idx, page in enumerate(doc, start=1):
            pix = page.get_pixmap(dpi=safe_dpi, alpha=False)
            filename = f"page_{idx:03d}.png"
            out_path = target_dir / filename
            pix.save(str(out_path))
            rel_path = f"{folder_name}/{filename}"
            output_files.append(str(out_path))
            items.append({
                "filename": filename,
                "relative_path": rel_path,
                "size_bytes": out_path.stat().st_size if out_path.exists() else 0,
                "is_image": True,
                "download_url": f"/api/download/{rel_path}",
                "preview_url": f"/api/preview/{rel_path}",
            })
    finally:
        if doc is not None:
            doc.close()
        shutil.rmtree(tmp_dir, ignore_errors=True)

    return ConversionResult(
        success=True,
        input_file=input_name,
        output_files=output_files,
        message=f"Đã xuất {page_count} trang sang ảnh PNG.",
        extra_data={
            "items": items,
            "is_multi_page": True,
            "folder_name": folder_name,
            "page_count": page_count,
            "dpi": safe_dpi,
        },
    )


def convert_document(
    input_path: Path,
    output_dir: Path,
    target_format: str,
    dpi: int = 150,
    original_filename: str = "",
    batch_prefix: str = "",
) -> ConversionResult:
    """Chuyển đổi tài liệu giữa các định dạng văn phòng, bảng tính, văn bản và đánh dấu."""
    input_path = Path(input_path)
    output_dir = Path(output_dir)
    display_name = original_filename or input_path.name

    if not input_path.exists() or not input_path.is_file():
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Không tìm thấy tệp đầu vào: {display_name}",
        )

    src_ext = input_path.suffix.lower()
    target = (target_format or "").strip().lower().lstrip(".")

    if src_ext not in DOCUMENT_FORMAT_MATRIX:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Định dạng nguồn '{src_ext or 'không xác định'}' không được hỗ trợ.",
        )
    allowed = DOCUMENT_FORMAT_MATRIX[src_ext]
    if target not in allowed:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=(
                f"Không hỗ trợ chuyển đổi từ {src_ext} sang .{target or '?'}. "
                f"Các định dạng đích hợp lệ: {', '.join(allowed)}."
            ),
        )

    output_dir.mkdir(parents=True, exist_ok=True)
    prefix = f"{batch_prefix}_" if batch_prefix else ""
    safe_stem = _sanitize_stem(display_name, "document")
    base_name = f"{prefix}{safe_stem}"

    try:
        # Office -> PDF / PNG
        if src_ext in OFFICE_EXTENSIONS and target in ("pdf", "png"):
            if target == "pdf":
                out_path = output_dir / f"{base_name}.pdf"
                convert_office_to_pdf(input_path, out_path)
                return _success_single(
                    out_path, output_dir, display_name,
                    f"Đã chuyển đổi {display_name} sang PDF.",
                )
            return _office_to_png(input_path, output_dir, base_name, dpi, display_name)

        # Any supported source -> PDF (via HTML + PyMuPDF Story with Unicode font)
        if target == "pdf":
            if src_ext == ".csv":
                rows = _read_csv_rows(input_path)
                body = _rows_to_html_table(rows)
                html_content = _wrap_html_document(body, Path(display_name).stem)
            elif src_ext == ".md":
                body = markdown.markdown(_read_text(input_path), extensions=["tables", "fenced_code"])
                html_content = _wrap_html_document(body, Path(display_name).stem)
            elif src_ext in (".html", ".htm"):
                html_content = _read_text(input_path)
            else:  # .txt
                escaped = html.escape(_read_text(input_path), quote=False).replace("\n", "<br/>\n")
                body = f'<div class="plain">{escaped}</div>'
                html_content = _wrap_html_document(body, Path(display_name).stem)

            out_path = output_dir / f"{base_name}.pdf"
            _render_html_to_pdf(html_content, out_path)
            return _success_single(
                out_path, output_dir, display_name,
                f"Đã chuyển đổi {display_name} sang PDF.",
                {"page_count": _count_pdf_pages(out_path)},
            )

        # Spreadsheet exports
        if src_ext in SPREADSHEET_EXTENSIONS and target in ("csv", "json"):
            tmp_dir = Path(tempfile.mkdtemp(prefix="doc_sheet_"))
            try:
                rows = _load_spreadsheet_rows(input_path, tmp_dir)
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)
            if target == "csv":
                out_path = output_dir / f"{base_name}.csv"
                with open(out_path, "w", encoding="utf-8-sig", newline="") as f:
                    writer = csv.writer(f)
                    for row in rows:
                        writer.writerow([_cell_to_text(v) for v in row])
                return _success_single(
                    out_path, output_dir, display_name,
                    f"Đã chuyển đổi {display_name} sang CSV.",
                )
            out_path = output_dir / f"{base_name}.json"
            out_path.write_text(
                json.dumps(_rows_to_json_records(rows), ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            return _success_single(
                out_path, output_dir, display_name,
                f"Đã chuyển đổi {display_name} sang JSON.",
            )

        # CSV exports
        if src_ext == ".csv" and target in ("xlsx", "json"):
            rows = _read_csv_rows(input_path)
            if target == "xlsx":
                out_path = output_dir / f"{base_name}.xlsx"
                wb = Workbook()
                ws = wb.active
                ws.title = "Sheet1"
                for row in rows:
                    ws.append(row)
                wb.save(str(out_path))
                wb.close()
                return _success_single(
                    out_path, output_dir, display_name,
                    f"Đã chuyển đổi {display_name} sang XLSX.",
                )
            out_path = output_dir / f"{base_name}.json"
            out_path.write_text(
                json.dumps(_rows_to_json_records(rows), ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            return _success_single(
                out_path, output_dir, display_name,
                f"Đã chuyển đổi {display_name} sang JSON.",
            )

        # Markdown -> HTML
        if src_ext == ".md" and target == "html":
            body = markdown.markdown(_read_text(input_path), extensions=["tables", "fenced_code"])
            html_content = _wrap_html_document(body, Path(display_name).stem)
            out_path = output_dir / f"{base_name}.html"
            out_path.write_text(html_content, encoding="utf-8")
            return _success_single(
                out_path, output_dir, display_name,
                f"Đã chuyển đổi {display_name} sang HTML.",
            )

        # HTML -> TXT
        if src_ext in (".html", ".htm") and target == "txt":
            text = _html_to_plain_text(_read_text(input_path))
            out_path = output_dir / f"{base_name}.txt"
            out_path.write_text(text, encoding="utf-8")
            return _success_single(
                out_path, output_dir, display_name,
                f"Đã chuyển đổi {display_name} sang TXT.",
            )

        # Markdown / TXT -> DOCX
        if target == "docx" and src_ext in (".md", ".txt"):
            out_path = output_dir / f"{base_name}.docx"
            _create_docx_from_text(
                _read_text(input_path),
                out_path,
                markdown_mode=(src_ext == ".md"),
            )
            return _success_single(
                out_path, output_dir, display_name,
                f"Đã chuyển đổi {display_name} sang DOCX.",
            )

        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Không hỗ trợ chuyển đổi từ {src_ext} sang .{target}.",
        )
    except Exception as exc:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Không thể chuyển đổi {display_name}: {exc}",
        )


def _count_pdf_pages(pdf_path: Path) -> int:
    doc = None
    try:
        doc = fitz.open(str(pdf_path))
        return doc.page_count
    except Exception:
        return 0
    finally:
        if doc is not None:
            doc.close()
