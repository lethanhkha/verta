from pathlib import Path
import difflib
import html
import shutil
import subprocess
import tempfile

import fitz  # PyMuPDF
from docx import Document

from converters.base import ConversionResult
from converters.pdf_tools import _sanitize_stem, ENCRYPTED_PDF_ERROR


TESSERACT_MISSING_ERROR = "Máy chủ chưa cài Tesseract OCR. Vui lòng sử dụng trên bản Cloud/Docker."

_VALID_LANGUAGES = ("vie+eng", "vie", "eng")
_VALID_OUTPUT_FORMATS = ("searchable_pdf", "txt", "docx")
_MAX_DIFF_LINES = 80


def is_tesseract_available() -> bool:
    return shutil.which("tesseract") is not None


def _round_percent(a: str, b: str) -> float:
    if a == b:
        return 100.0
    if not a or not b:
        return 0.0
    return round(difflib.SequenceMatcher(None, a, b).ratio() * 100.0, 1)


def _build_page_diff(old_text: str, new_text: str, page_no: int) -> list:
    old_lines = old_text.splitlines()
    new_lines = new_text.splitlines()
    diff = difflib.unified_diff(
        old_lines,
        new_lines,
        fromfile=f"a/Trang {page_no}",
        tofile=f"b/Trang {page_no}",
        lineterm="",
    )
    lines = []
    for line in diff:
        lines.append(line)
        if len(lines) >= _MAX_DIFF_LINES:
            break
    return lines


def _build_compare_report_html(
    *,
    name_a: str,
    name_b: str,
    total_pages_a: int,
    total_pages_b: int,
    similarity_percent: float,
    unchanged_pages: int,
    modified_pages: int,
    added_pages: int,
    removed_pages: int,
    pages: list,
) -> str:
    esc = html.escape
    status_labels = {
        "unchanged": "Không đổi",
        "modified": "Thay đổi",
        "added": "Thêm mới",
        "removed": "Đã xóa",
    }
    status_colors = {
        "unchanged": "#22c55e",
        "modified": "#f59e0b",
        "added": "#38bdf8",
        "removed": "#f87171",
    }

    page_cards = []
    for item in pages:
        status = item["status"]
        color = status_colors.get(status, "#94a3b8")
        label = status_labels.get(status, status)
        diff_lines = item.get("diff_lines") or []
        if diff_lines:
            rendered_lines = []
            for line in diff_lines:
                cls = "diff-line"
                if line.startswith("+++") or line.startswith("---"):
                    cls += " diff-meta"
                elif line.startswith("@@"):
                    cls += " diff-hunk"
                elif line.startswith("+"):
                    cls += " diff-add"
                elif line.startswith("-"):
                    cls += " diff-del"
                rendered_lines.append(f'<span class="{cls}">{esc(str(line))}</span>')
            diff_html = (
                '<pre class="diff-box">'
                + "\n".join(rendered_lines)
                + "</pre>"
            )
        else:
            diff_html = '<p class="no-diff">Không có thay đổi nội dung.</p>'

        page_cards.append(
            f"""
        <section class="page-card">
          <div class="page-head">
            <h3>Trang {esc(str(item["page"]))}</h3>
            <span class="badge" style="--badge-color: {color};">{esc(label)}</span>
            <span class="similarity">Độ tương đồng: {esc(str(item["similarity_percent"]))}%</span>
          </div>
          {diff_html}
        </section>"""
        )

    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Báo cáo so sánh PDF</title>
  <style>
    :root {{
      color-scheme: dark;
      --bg: #0b1120;
      --panel: #111827;
      --panel-2: #0f172a;
      --border: #1f2937;
      --text: #e5e7eb;
      --muted: #94a3b8;
      --accent: #8b5cf6;
      --add-bg: rgba(34, 197, 94, 0.12);
      --add-fg: #86efac;
      --del-bg: rgba(248, 113, 113, 0.12);
      --del-fg: #fca5a5;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      padding: 32px 20px;
      background: radial-gradient(circle at top, #1e1b4b 0%, var(--bg) 45%);
      color: var(--text);
      font-family: "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      line-height: 1.55;
    }}
    .container {{ max-width: 1080px; margin: 0 auto; }}
    h1 {{ margin: 0 0 8px; font-size: 28px; }}
    h2 {{ margin: 0 0 14px; font-size: 20px; }}
    h3 {{ margin: 0; font-size: 16px; }}
    .subtitle {{ margin: 0 0 24px; color: var(--muted); }}
    .summary {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }}
    .stat {{
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
    }}
    .stat .label {{ color: var(--muted); font-size: 13px; }}
    .stat .value {{ font-size: 24px; font-weight: 700; margin-top: 2px; }}
    .files {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }}
    .file {{
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
    }}
    .file .file-label {{ color: var(--muted); font-size: 13px; }}
    .file .file-name {{ font-weight: 600; word-break: break-word; }}
    .page-card {{
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px;
      margin-bottom: 14px;
    }}
    .page-head {{
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin-bottom: 12px;
    }}
    .badge {{
      display: inline-block;
      padding: 2px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      color: var(--badge-color);
      border: 1px solid var(--badge-color);
      background: color-mix(in srgb, var(--badge-color) 12%, transparent);
    }}
    .similarity {{ margin-left: auto; color: var(--muted); font-size: 13px; }}
    .diff-box {{
      margin: 0;
      padding: 12px 14px;
      border-radius: 10px;
      background: var(--panel-2);
      border: 1px solid var(--border);
      overflow-x: auto;
      font-family: Consolas, "Cascadia Code", Monaco, monospace;
      font-size: 13px;
      line-height: 1.5;
    }}
    .diff-line {{ display: block; white-space: pre; }}
    .diff-meta {{ color: var(--muted); }}
    .diff-hunk {{ color: #c4b5fd; }}
    .diff-add {{ background: var(--add-bg); color: var(--add-fg); }}
    .diff-del {{ background: var(--del-bg); color: var(--del-fg); }}
    .no-diff {{ margin: 0; color: var(--muted); font-size: 14px; }}
  </style>
</head>
<body>
  <div class="container">
    <h1>Báo cáo so sánh PDF</h1>
    <p class="subtitle">So sánh nội dung văn bản theo từng trang giữa hai tệp PDF.</p>

    <div class="files">
      <div class="file">
        <div class="file-label">Tệp A ({esc(str(total_pages_a))} trang)</div>
        <div class="file-name">{esc(name_a)}</div>
      </div>
      <div class="file">
        <div class="file-label">Tệp B ({esc(str(total_pages_b))} trang)</div>
        <div class="file-name">{esc(name_b)}</div>
      </div>
    </div>

    <div class="summary">
      <div class="stat">
        <div class="label">Độ tương đồng tổng thể</div>
        <div class="value">{esc(str(similarity_percent))}%</div>
      </div>
      <div class="stat">
        <div class="label">Trang không đổi</div>
        <div class="value">{esc(str(unchanged_pages))}</div>
      </div>
      <div class="stat">
        <div class="label">Trang thay đổi</div>
        <div class="value">{esc(str(modified_pages))}</div>
      </div>
      <div class="stat">
        <div class="label">Trang thêm mới</div>
        <div class="value">{esc(str(added_pages))}</div>
      </div>
      <div class="stat">
        <div class="label">Trang đã xóa</div>
        <div class="value">{esc(str(removed_pages))}</div>
      </div>
    </div>

    <h2>Chi tiết theo trang</h2>{"".join(page_cards)}
  </div>
</body>
</html>
"""


def ocr_pdf(
    input_path: Path,
    output_dir: Path,
    languages: str = "vie+eng",
    output_format: str = "searchable_pdf",
    dpi: int = 200,
    max_pages: int = 30,
    original_filename: str = "",
    batch_prefix: str = "",
) -> ConversionResult:
    """OCR PDF sử dụng Tesseract, xuất PDF có thể tìm kiếm, TXT hoặc DOCX."""
    display_name = original_filename or input_path.name

    if not input_path.exists():
        return ConversionResult(
            success=False,
            input_file=display_name,
            error="Không tìm thấy tệp PDF.",
        )

    norm_format = (output_format or "searchable_pdf").strip().lower()
    if norm_format not in _VALID_OUTPUT_FORMATS:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error="Định dạng đầu ra OCR không hợp lệ. Chỉ hỗ trợ searchable_pdf, txt hoặc docx.",
        )

    norm_languages = (languages or "vie+eng").strip().lower()
    if norm_languages not in _VALID_LANGUAGES:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error="Ngôn ngữ OCR không hợp lệ. Chỉ hỗ trợ vie+eng, vie hoặc eng.",
        )

    if not is_tesseract_available():
        return ConversionResult(
            success=False,
            input_file=display_name,
            message=TESSERACT_MISSING_ERROR,
            error=TESSERACT_MISSING_ERROR,
        )

    tesseract_bin = shutil.which("tesseract") or "tesseract"
    try:
        safe_dpi = max(120, min(int(dpi or 200), 300))
    except (TypeError, ValueError):
        safe_dpi = 200
    try:
        limit = max(1, int(max_pages or 30))
    except (TypeError, ValueError):
        limit = 30

    prefix = f"{batch_prefix}_" if batch_prefix else ""
    safe_stem = _sanitize_stem(display_name, "ocr")
    ext_map = {"searchable_pdf": "pdf", "txt": "txt", "docx": "docx"}
    out_path = output_dir / f"{prefix}{safe_stem}_ocr.{ext_map[norm_format]}"

    tmp_dir = Path(tempfile.mkdtemp(prefix="pdf_ocr_"))
    doc = None
    merged_doc = None
    try:
        doc = fitz.open(str(input_path))
        if doc.needs_pass:
            return ConversionResult(
                success=False,
                input_file=display_name,
                error=ENCRYPTED_PDF_ERROR,
            )

        total_pages = doc.page_count
        processed_pages = min(total_pages, limit)
        truncated = total_pages > processed_pages
        output_dir.mkdir(parents=True, exist_ok=True)

        page_texts = []
        per_page_pdfs = []

        for idx in range(processed_pages):
            page_no = idx + 1
            page = doc.load_page(idx)
            pix = page.get_pixmap(dpi=safe_dpi, alpha=False)
            img_path = tmp_dir / f"page_{page_no:03d}.png"
            pix.save(str(img_path))
            out_base = tmp_dir / f"page_{page_no:03d}"

            if norm_format == "searchable_pdf":
                cmd = [tesseract_bin, str(img_path), str(out_base), "-l", norm_languages, "pdf"]
                proc = subprocess.run(cmd, capture_output=True, text=True)
                if proc.returncode != 0:
                    err = (proc.stderr or "").strip()
                    raise RuntimeError(f"Tesseract lỗi ở trang {page_no}: {err or 'không rõ nguyên nhân'}")
                page_pdf = Path(f"{out_base}.pdf")
                if not page_pdf.exists():
                    raise RuntimeError(f"Tesseract không tạo được PDF cho trang {page_no}.")
                per_page_pdfs.append(page_pdf)
            else:
                cmd = [tesseract_bin, str(img_path), str(out_base), "-l", norm_languages]
                proc = subprocess.run(cmd, capture_output=True, text=True)
                if proc.returncode != 0:
                    err = (proc.stderr or "").strip()
                    raise RuntimeError(f"Tesseract lỗi ở trang {page_no}: {err or 'không rõ nguyên nhân'}")
                txt_file = Path(f"{out_base}.txt")
                text = txt_file.read_text(encoding="utf-8") if txt_file.exists() else ""
                page_texts.append(text)

        if norm_format == "searchable_pdf":
            merged_doc = fitz.open()
            for page_pdf in per_page_pdfs:
                with fitz.open(str(page_pdf)) as src_page:
                    merged_doc.insert_pdf(src_page)
            merged_doc.save(str(out_path), garbage=4, deflate=True)
        elif norm_format == "txt":
            blocks = []
            for i, text in enumerate(page_texts, start=1):
                blocks.append(f"--- Trang {i} ---\n{text.strip()}")
            out_path.write_text("\n\n".join(blocks).strip() + "\n", encoding="utf-8")
        else:
            docx_out = Document()
            for i, text in enumerate(page_texts, start=1):
                docx_out.add_heading(f"Trang {i}", level=1)
                docx_out.add_paragraph(text.strip())
            docx_out.save(str(out_path))
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Không thể OCR PDF: {e}",
        )
    finally:
        if merged_doc is not None:
            merged_doc.close()
        if doc is not None:
            doc.close()
        shutil.rmtree(tmp_dir, ignore_errors=True)

    rel_path = out_path.name
    size_bytes = out_path.stat().st_size if out_path.exists() else 0
    return ConversionResult(
        success=True,
        input_file=display_name,
        output_files=[str(out_path)],
        message=f"Đã OCR {processed_pages}/{total_pages} trang PDF ({norm_format}).",
        extra_data={
            "filename": out_path.name,
            "relative_path": rel_path,
            "size_bytes": size_bytes,
            "page_count": total_pages,
            "processed_pages": processed_pages,
            "truncated": truncated,
            "languages": norm_languages,
            "output_format": norm_format,
            "download_url": f"/api/download/{rel_path}",
        },
    )


def compare_pdfs(
    path_a: Path,
    path_b: Path,
    output_dir: Path,
    name_a: str = "file_a.pdf",
    name_b: str = "file_b.pdf",
    batch_prefix: str = "",
) -> ConversionResult:
    """So sánh nội dung văn bản hai PDF theo từng trang và xuất báo cáo HTML."""
    if not path_a.exists() or not path_b.exists():
        return ConversionResult(
            success=False,
            input_file=f"{name_a} vs {name_b}",
            error="Không tìm thấy tệp PDF để so sánh.",
        )

    doc_a = None
    doc_b = None
    try:
        doc_a = fitz.open(str(path_a))
        if doc_a.needs_pass:
            return ConversionResult(
                success=False,
                input_file=name_a,
                error=ENCRYPTED_PDF_ERROR,
            )
        doc_b = fitz.open(str(path_b))
        if doc_b.needs_pass:
            return ConversionResult(
                success=False,
                input_file=name_b,
                error=ENCRYPTED_PDF_ERROR,
            )

        pages_a = [page.get_text("text") for page in doc_a]
        pages_b = [page.get_text("text") for page in doc_b]
        total_pages_a = len(pages_a)
        total_pages_b = len(pages_b)

        full_a = "\n".join(pages_a)
        full_b = "\n".join(pages_b)
        overall_similarity = _round_percent(full_a, full_b)

        unchanged_pages = 0
        modified_pages = 0
        added_pages = 0
        removed_pages = 0
        page_results = []

        for idx in range(max(total_pages_a, total_pages_b)):
            page_no = idx + 1
            in_a = idx < total_pages_a
            in_b = idx < total_pages_b

            if in_a and in_b:
                text_a = pages_a[idx]
                text_b = pages_b[idx]
                if text_a == text_b:
                    status = "unchanged"
                    sim = 100.0
                    diff_lines = []
                    unchanged_pages += 1
                else:
                    status = "modified"
                    sim = _round_percent(text_a, text_b)
                    diff_lines = _build_page_diff(text_a, text_b, page_no)
                    modified_pages += 1
            elif in_b:
                status = "added"
                sim = 0.0
                diff_lines = _build_page_diff("", pages_b[idx], page_no)
                added_pages += 1
            else:
                status = "removed"
                sim = 0.0
                diff_lines = _build_page_diff(pages_a[idx], "", page_no)
                removed_pages += 1

            page_results.append({
                "page": page_no,
                "status": status,
                "similarity_percent": sim,
                "diff_lines": diff_lines,
            })
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=f"{name_a} vs {name_b}",
            error=f"Không thể so sánh PDF: {e}",
        )
    finally:
        if doc_a is not None:
            doc_a.close()
        if doc_b is not None:
            doc_b.close()

    prefix = f"{batch_prefix}_" if batch_prefix else ""
    out_path = output_dir / f"{prefix}compare_report.html"
    try:
        output_dir.mkdir(parents=True, exist_ok=True)
        report_html = _build_compare_report_html(
            name_a=name_a,
            name_b=name_b,
            total_pages_a=total_pages_a,
            total_pages_b=total_pages_b,
            similarity_percent=overall_similarity,
            unchanged_pages=unchanged_pages,
            modified_pages=modified_pages,
            added_pages=added_pages,
            removed_pages=removed_pages,
            pages=page_results,
        )
        out_path.write_text(report_html, encoding="utf-8")
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=f"{name_a} vs {name_b}",
            error=f"Không thể tạo báo cáo so sánh: {e}",
        )

    rel_path = out_path.name
    size_bytes = out_path.stat().st_size if out_path.exists() else 0
    return ConversionResult(
        success=True,
        input_file=f"{name_a} vs {name_b}",
        output_files=[str(out_path)],
        message=(
            f"So sánh xong: {unchanged_pages} trang không đổi, "
            f"{modified_pages} thay đổi, {added_pages} thêm, {removed_pages} xóa "
            f"({overall_similarity}% tương đồng)."
        ),
        extra_data={
            "filename": out_path.name,
            "relative_path": rel_path,
            "size_bytes": size_bytes,
            "download_url": f"/api/download/{rel_path}",
            "name_a": name_a,
            "name_b": name_b,
            "total_pages_a": total_pages_a,
            "total_pages_b": total_pages_b,
            "similarity_percent": overall_similarity,
            "unchanged_pages": unchanged_pages,
            "modified_pages": modified_pages,
            "added_pages": added_pages,
            "removed_pages": removed_pages,
            "pages": page_results,
        },
    )
