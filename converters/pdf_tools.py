from pathlib import Path
import re
from typing import List

import fitz  # PyMuPDF
from PIL import Image

from converters.base import ConversionResult
from converters.office_engine import find_unicode_font


ENCRYPTED_PDF_ERROR = "PDF đang bị khóa mật khẩu, vui lòng dùng công cụ Mở khóa PDF trước."


def _sanitize_stem(raw: str, fallback: str = "output") -> str:
    stem = Path(raw).stem if raw else fallback
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", stem).strip(" ._")
    return stem or fallback


def merge_pdfs(
    input_paths: List[Path],
    output_dir: Path,
    output_name: str = "merged.pdf",
    batch_prefix: str = "",
) -> ConversionResult:
    """Gộp nhiều file PDF thành một file PDF duy nhất theo đúng thứ tự."""
    if not input_paths:
        return ConversionResult(success=False, input_file="", error="Chưa có tệp PDF nào để gộp.")

    prefix = f"{batch_prefix}_" if batch_prefix else ""
    safe_stem = _sanitize_stem(output_name, "merged")
    out_path = output_dir / f"{prefix}{safe_stem}.pdf"

    out_doc = fitz.open()
    try:
        for path in input_paths:
            with fitz.open(str(path)) as src:
                out_doc.insert_pdf(src)
        page_count = out_doc.page_count
        out_doc.save(str(out_path), garbage=4, deflate=True)
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=output_name,
            error=f"Không thể gộp PDF: {e}",
        )
    finally:
        out_doc.close()

    rel_path = out_path.name
    size_bytes = out_path.stat().st_size if out_path.exists() else 0
    return ConversionResult(
        success=True,
        input_file=f"{len(input_paths)} files",
        output_files=[str(out_path)],
        message=f"Đã gộp {len(input_paths)} tệp PDF thành {page_count} trang.",
        extra_data={
            "filename": out_path.name,
            "relative_path": rel_path,
            "size_bytes": size_bytes,
            "page_count": page_count,
            "source_count": len(input_paths),
            "download_url": f"/api/download/{rel_path}",
        },
    )


def compress_pdf(
    input_path: Path,
    output_dir: Path,
    level: str = "balanced",
    original_filename: str = "",
    batch_prefix: str = "",
) -> ConversionResult:
    """Nén tối ưu dung lượng file PDF bằng PyMuPDF."""
    if not input_path.exists():
        return ConversionResult(success=False, input_file=original_filename, error="Không tìm thấy tệp PDF.")

    original_size = input_path.stat().st_size
    prefix = f"{batch_prefix}_" if batch_prefix else ""
    safe_stem = _sanitize_stem(original_filename or input_path.name, "compressed")
    out_path = output_dir / f"{prefix}{safe_stem}_compressed.pdf"

    norm_level = (level or "balanced").strip().lower()
    doc = None
    try:
        doc = fitz.open(str(input_path))
        if norm_level == "balanced":
            try:
                doc.rewrite_images(dpi_threshold=150, dpi_target=110, quality=75)
            except (AttributeError, TypeError):
                pass
        elif norm_level == "strong":
            try:
                doc.rewrite_images(dpi_threshold=120, dpi_target=85, quality=60)
            except (AttributeError, TypeError):
                pass

        page_count = doc.page_count
        doc.save(str(out_path), garbage=4, deflate=True, clean=True)
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=original_filename or input_path.name,
            error=f"Không thể nén PDF: {e}",
        )
    finally:
        if doc is not None:
            doc.close()

    output_size = out_path.stat().st_size if out_path.exists() else 0
    saved_percent = (
        max(0, round(((original_size - output_size) / original_size) * 100))
        if original_size > 0
        else 0
    )
    rel_path = out_path.name
    return ConversionResult(
        success=True,
        input_file=original_filename or input_path.name,
        output_files=[str(out_path)],
        message=f"Đã nén xong ({saved_percent}% nhỏ hơn).",
        extra_data={
            "filename": out_path.name,
            "relative_path": rel_path,
            "original_size": original_size,
            "output_size": output_size,
            "saved_percent": saved_percent,
            "page_count": page_count,
            "level": norm_level,
            "download_url": f"/api/download/{rel_path}",
        },
    )


def pdf_to_images(
    input_path: Path,
    output_dir: Path,
    image_format: str = "png",
    dpi: int = 150,
    original_filename: str = "",
    batch_prefix: str = "",
) -> ConversionResult:
    """Chuyển đổi từng trang PDF thành ảnh PNG hoặc JPEG."""
    if not input_path.exists():
        return ConversionResult(success=False, input_file=original_filename, error="Không tìm thấy tệp PDF.")

    norm_fmt = (image_format or "png").strip().lower()
    if norm_fmt == "jpg":
        norm_fmt = "jpeg"
    if norm_fmt not in ("png", "jpeg"):
        norm_fmt = "png"
    ext = "jpg" if norm_fmt == "jpeg" else "png"
    safe_dpi = max(72, min(int(dpi or 150), 300))

    folder_name = f"pdf_img_{batch_prefix or _sanitize_stem(original_filename or input_path.name, 'doc')}"
    target_dir = output_dir / folder_name
    target_dir.mkdir(parents=True, exist_ok=True)

    items = []
    output_files = []
    doc = None
    try:
        doc = fitz.open(str(input_path))
        page_count = doc.page_count
        for idx, page in enumerate(doc, start=1):
            pix = page.get_pixmap(dpi=safe_dpi, alpha=False)
            filename = f"page_{idx:03d}.{ext}"
            out_path = target_dir / filename
            if norm_fmt == "jpeg":
                img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                img.save(str(out_path), format="JPEG", quality=88, optimize=True)
            else:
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
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=original_filename or input_path.name,
            error=f"Không thể xuất ảnh từ PDF: {e}",
        )
    finally:
        if doc is not None:
            doc.close()

    return ConversionResult(
        success=True,
        input_file=original_filename or input_path.name,
        output_files=output_files,
        message=f"Đã xuất {page_count} trang sang ảnh {ext.upper()}.",
        extra_data={
            "items": items,
            "page_count": page_count,
            "folder_name": folder_name,
            "image_format": norm_fmt,
            "dpi": safe_dpi,
        },
    )


def images_to_pdf(
    input_paths: List[Path],
    output_dir: Path,
    output_name: str = "images.pdf",
    batch_prefix: str = "",
) -> ConversionResult:
    """Gộp nhiều ảnh thành một tệp PDF nhiều trang."""
    if not input_paths:
        return ConversionResult(success=False, input_file="", error="Chưa có ảnh nào để tạo PDF.")

    prefix = f"{batch_prefix}_" if batch_prefix else ""
    safe_stem = _sanitize_stem(output_name, "images")
    out_path = output_dir / f"{prefix}{safe_stem}.pdf"

    pages: List[Image.Image] = []
    try:
        for path in input_paths:
            with Image.open(str(path)) as img:
                if img.mode in ("RGBA", "LA", "P"):
                    rgba = img.convert("RGBA")
                    bg = Image.new("RGB", rgba.size, (255, 255, 255))
                    bg.paste(rgba, mask=rgba.split()[3])
                    pages.append(bg)
                else:
                    pages.append(img.convert("RGB"))

        first, rest = pages[0], pages[1:]
        first.save(
            str(out_path),
            "PDF",
            resolution=150.0,
            save_all=True,
            append_images=rest,
        )
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=output_name,
            error=f"Không thể tạo PDF từ ảnh: {e}",
        )
    finally:
        for page in pages:
            page.close()

    rel_path = out_path.name
    size_bytes = out_path.stat().st_size if out_path.exists() else 0
    return ConversionResult(
        success=True,
        input_file=f"{len(input_paths)} images",
        output_files=[str(out_path)],
        message=f"Đã tạo PDF gồm {len(pages)} trang từ ảnh.",
        extra_data={
            "filename": out_path.name,
            "relative_path": rel_path,
            "size_bytes": size_bytes,
            "page_count": len(pages),
            "download_url": f"/api/download/{rel_path}",
        },
    )


def _parse_hex_color(color_hex: str, fallback=(0.545, 0.361, 0.965)):
    raw = (color_hex or "").strip().lstrip("#")
    if len(raw) == 3:
        raw = "".join(ch * 2 for ch in raw)
    if len(raw) != 6:
        return fallback
    try:
        return (
            int(raw[0:2], 16) / 255.0,
            int(raw[2:4], 16) / 255.0,
            int(raw[4:6], 16) / 255.0,
        )
    except ValueError:
        return fallback


def _clamp_opacity(opacity: float) -> float:
    try:
        value = float(opacity)
    except (TypeError, ValueError):
        value = 0.25
    return max(0.05, min(value, 1.0))


def render_pdf_thumbnails(
    input_path: Path,
    output_dir: Path,
    batch_prefix: str = "",
    max_pages: int = 80,
) -> ConversionResult:
    """Render tối đa max_pages trang PDF thành ảnh JPEG nhỏ (72 DPI) để xem trước."""
    if not input_path.exists():
        return ConversionResult(success=False, input_file=input_path.name, error="Không tìm thấy tệp PDF.")

    folder_name = f"pdf_thumb_{batch_prefix or _sanitize_stem(input_path.name, 'doc')}"
    target_dir = output_dir / folder_name
    target_dir.mkdir(parents=True, exist_ok=True)

    doc = None
    try:
        doc = fitz.open(str(input_path))
        if doc.needs_pass:
            return ConversionResult(success=False, input_file=input_path.name, error=ENCRYPTED_PDF_ERROR)

        total_pages = doc.page_count
        limit = max(1, int(max_pages or 80))
        render_count = min(total_pages, limit)
        pages_data = []
        output_files = []
        for idx in range(render_count):
            page = doc.load_page(idx)
            pix = page.get_pixmap(dpi=72, alpha=False)
            filename = f"page_{idx + 1:03d}.jpg"
            out_path = target_dir / filename
            img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            img.save(str(out_path), format="JPEG", quality=70, optimize=True)

            rel_path = f"{folder_name}/{filename}"
            output_files.append(str(out_path))
            pages_data.append({
                "page": idx + 1,
                "width": pix.width,
                "height": pix.height,
                "rotation": page.rotation,
                "filename": filename,
                "relative_path": rel_path,
                "preview_url": f"/api/preview/{rel_path}",
            })
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=input_path.name,
            error=f"Không thể tạo ảnh xem trước PDF: {e}",
        )
    finally:
        if doc is not None:
            doc.close()

    return ConversionResult(
        success=True,
        input_file=input_path.name,
        output_files=output_files,
        message=f"Đã tạo {render_count}/{total_pages} ảnh xem trước PDF.",
        extra_data={
            "total_pages": total_pages,
            "rendered_pages": render_count,
            "truncated": total_pages > render_count,
            "folder_name": folder_name,
            "pages": pages_data,
        },
    )


def organize_pdf_pages(
    input_path: Path,
    output_dir: Path,
    page_specs: List[dict],
    output_name: str = "organized.pdf",
    batch_prefix: str = "",
) -> ConversionResult:
    """Sắp xếp lại, xoay và loại bỏ trang PDF theo danh sách page_specs."""
    if not input_path.exists():
        return ConversionResult(success=False, input_file=input_path.name, error="Không tìm thấy tệp PDF.")

    src_doc = None
    out_doc = None
    try:
        src_doc = fitz.open(str(input_path))
        if src_doc.needs_pass:
            return ConversionResult(success=False, input_file=input_path.name, error=ENCRYPTED_PDF_ERROR)

        if not page_specs:
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error="Danh sách trang không được để trống.",
            )

        total_pages = src_doc.page_count
        normalized = []
        for spec in page_specs:
            if not isinstance(spec, dict) or "page" not in spec:
                return ConversionResult(
                    success=False,
                    input_file=input_path.name,
                    error="Danh sách trang không hợp lệ.",
                )
            try:
                page_no = int(spec.get("page"))
                rotate = int(spec.get("rotate", 0) or 0)
            except (TypeError, ValueError):
                return ConversionResult(
                    success=False,
                    input_file=input_path.name,
                    error="Số trang hoặc góc xoay không hợp lệ.",
                )
            if page_no < 1 or page_no > total_pages:
                return ConversionResult(
                    success=False,
                    input_file=input_path.name,
                    error=f"Trang {page_no} không hợp lệ (PDF có {total_pages} trang).",
                )
            normalized.append((page_no, rotate))

        prefix = f"{batch_prefix}_" if batch_prefix else ""
        safe_stem = _sanitize_stem(output_name, "organized")
        out_path = output_dir / f"{prefix}{safe_stem}.pdf"
        output_dir.mkdir(parents=True, exist_ok=True)

        out_doc = fitz.open()
        for page_no, rotate in normalized:
            src_page = src_doc.load_page(page_no - 1)
            out_doc.insert_pdf(src_doc, from_page=page_no - 1, to_page=page_no - 1)
            new_page = out_doc.load_page(out_doc.page_count - 1)
            new_page.set_rotation((src_page.rotation + rotate) % 360)

        page_count = out_doc.page_count
        out_doc.save(str(out_path), garbage=4, deflate=True)
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=input_path.name,
            error=f"Không thể sắp xếp trang PDF: {e}",
        )
    finally:
        if src_doc is not None:
            src_doc.close()
        if out_doc is not None:
            out_doc.close()

    rel_path = out_path.name
    size_bytes = out_path.stat().st_size if out_path.exists() else 0
    return ConversionResult(
        success=True,
        input_file=input_path.name,
        output_files=[str(out_path)],
        message=f"Đã tạo PDF mới gồm {page_count} trang.",
        extra_data={
            "filename": out_path.name,
            "relative_path": rel_path,
            "size_bytes": size_bytes,
            "page_count": page_count,
            "download_url": f"/api/download/{rel_path}",
        },
    )


def watermark_pdf(
    input_path: Path,
    output_dir: Path,
    text: str = "",
    position: str = "center",
    opacity: float = 0.25,
    font_size: int = 36,
    angle: int = 45,
    color_hex: str = "#8B5CF6",
    add_page_numbers: bool = False,
    page_number_position: str = "bottom-center",
    original_filename: str = "",
    batch_prefix: str = "",
) -> ConversionResult:
    """Thêm watermark chữ (hỗ trợ tiếng Việt) và/hoặc số trang vào PDF."""
    display_name = original_filename or input_path.name
    if not input_path.exists():
        return ConversionResult(success=False, input_file=display_name, error="Không tìm thấy tệp PDF.")

    text_clean = (text or "").strip()
    if not text_clean and not add_page_numbers:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error="Cần nhập nội dung watermark hoặc bật đánh số trang.",
        )

    doc = None
    try:
        doc = fitz.open(str(input_path))
        if doc.needs_pass:
            return ConversionResult(success=False, input_file=display_name, error=ENCRYPTED_PDF_ERROR)

        font_path = find_unicode_font()
        if font_path is not None:
            try:
                font = fitz.Font(fontfile=str(font_path))
            except Exception:
                font = fitz.Font("helv")
        else:
            font = fitz.Font("helv")

        color = _parse_hex_color(color_hex)
        opacity_val = _clamp_opacity(opacity)
        try:
            size = max(6.0, float(font_size or 36))
        except (TypeError, ValueError):
            size = 36.0
        try:
            angle_val = float(angle or 0)
        except (TypeError, ValueError):
            angle_val = 0.0

        pos = (position or "center").strip().lower()
        pn_pos = (page_number_position or "bottom-center").strip().lower()
        page_count = doc.page_count
        asc = font.ascender * size
        desc = font.descender * size
        text_height = asc - desc
        margin = 24.0

        for idx in range(page_count):
            page = doc.load_page(idx)
            rect = page.rect

            if text_clean:
                text_width = font.text_length(text_clean, fontsize=size)

                def _draw_at(cx: float, cy: float):
                    start = fitz.Point(cx - text_width / 2.0, cy - text_height / 2.0 + asc)
                    tw = fitz.TextWriter(page.rect, opacity=opacity_val, color=color)
                    tw.append(start, text_clean, font=font, fontsize=size)
                    pivot = fitz.Point(cx, cy)
                    tw.write_text(page, morph=(pivot, fitz.Matrix(angle_val)))

                if pos == "tile":
                    cell_w = max(text_width + 90.0, 220.0)
                    cell_h = max(text_height + 90.0, 140.0)
                    # Dịch nửa ô để watermark lặp đều, không bị lệch góc.
                    x = rect.x0 - cell_w + (cell_w / 2.0)
                    row = 0
                    while x < rect.x1 + cell_w:
                        y = rect.y0 + cell_h / 2.0 + (cell_w / 4.0 if row % 2 else 0.0)
                        while y < rect.y1 + cell_h:
                            if rect.x0 - cell_w <= x <= rect.x1 + cell_w and rect.y0 - cell_h <= y <= rect.y1 + cell_h:
                                _draw_at(x, y)
                            y += cell_h
                        x += cell_w
                        row += 1
                else:
                    if pos == "top-left":
                        cx = rect.x0 + margin + text_width / 2.0
                        cy = rect.y0 + margin + text_height / 2.0
                    elif pos == "top-right":
                        cx = rect.x1 - margin - text_width / 2.0
                        cy = rect.y0 + margin + text_height / 2.0
                    elif pos == "bottom-left":
                        cx = rect.x0 + margin + text_width / 2.0
                        cy = rect.y1 - margin - text_height / 2.0
                    elif pos == "bottom-right":
                        cx = rect.x1 - margin - text_width / 2.0
                        cy = rect.y1 - margin - text_height / 2.0
                    else:  # center
                        cx = (rect.x0 + rect.x1) / 2.0
                        cy = (rect.y0 + rect.y1) / 2.0
                    _draw_at(cx, cy)

            if add_page_numbers:
                label = f"Trang {idx + 1}/{page_count}"
                pn_size = max(9.0, min(size * 0.33, 14.0))
                pn_width = font.text_length(label, fontsize=pn_size)
                pn_asc = font.ascender * pn_size
                pn_desc = font.descender * pn_size
                pn_h = pn_asc - pn_desc
                if pn_pos == "bottom-right":
                    px = rect.x1 - margin - pn_width
                    py = rect.y1 - margin - pn_desc
                elif pn_pos == "top-right":
                    px = rect.x1 - margin - pn_width
                    py = rect.y0 + margin + pn_asc
                else:  # bottom-center
                    px = (rect.x0 + rect.x1 - pn_width) / 2.0
                    py = rect.y1 - margin - pn_desc
                tw_pn = fitz.TextWriter(page.rect, opacity=1.0, color=color)
                tw_pn.append(fitz.Point(px, py), label, font=font, fontsize=pn_size)
                tw_pn.write_text(page)

        prefix = f"{batch_prefix}_" if batch_prefix else ""
        safe_stem = _sanitize_stem(original_filename or input_path.name, "watermarked")
        out_path = output_dir / f"{prefix}{safe_stem}_watermarked.pdf"
        output_dir.mkdir(parents=True, exist_ok=True)
        page_count = doc.page_count
        doc.save(str(out_path), garbage=4, deflate=True)
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Không thể thêm watermark: {e}",
        )
    finally:
        if doc is not None:
            doc.close()

    rel_path = out_path.name
    size_bytes = out_path.stat().st_size if out_path.exists() else 0
    return ConversionResult(
        success=True,
        input_file=display_name,
        output_files=[str(out_path)],
        message=f"Đã thêm watermark cho {page_count} trang PDF.",
        extra_data={
            "filename": out_path.name,
            "relative_path": rel_path,
            "size_bytes": size_bytes,
            "page_count": page_count,
            "download_url": f"/api/download/{rel_path}",
        },
    )


def protect_pdf(
    input_path: Path,
    output_dir: Path,
    user_password: str,
    owner_password: str = "",
    allow_print: bool = True,
    allow_copy: bool = False,
    original_filename: str = "",
    batch_prefix: str = "",
) -> ConversionResult:
    """Mã hóa PDF bằng AES-256 với mật khẩu người dùng và phân quyền in/sao chép."""
    display_name = original_filename or input_path.name
    if not input_path.exists():
        return ConversionResult(success=False, input_file=display_name, error="Không tìm thấy tệp PDF.")
    if not (user_password or "").strip():
        return ConversionResult(
            success=False,
            input_file=display_name,
            error="Mật khẩu người dùng không được để trống.",
        )

    doc = None
    try:
        doc = fitz.open(str(input_path))
        if doc.needs_pass:
            return ConversionResult(success=False, input_file=display_name, error=ENCRYPTED_PDF_ERROR)

        perm = 0
        if allow_print:
            perm |= fitz.PDF_PERM_PRINT
        if allow_copy:
            perm |= fitz.PDF_PERM_COPY | fitz.PDF_PERM_ACCESSIBILITY

        prefix = f"{batch_prefix}_" if batch_prefix else ""
        safe_stem = _sanitize_stem(original_filename or input_path.name, "protected")
        out_path = output_dir / f"{prefix}{safe_stem}_protected.pdf"
        output_dir.mkdir(parents=True, exist_ok=True)

        page_count = doc.page_count
        doc.save(
            str(out_path),
            encryption=fitz.PDF_ENCRYPT_AES_256,
            owner_pw=owner_password or user_password,
            user_pw=user_password,
            permissions=perm,
            garbage=4,
            deflate=True,
        )
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Không thể mã hóa PDF: {e}",
        )
    finally:
        if doc is not None:
            doc.close()

    rel_path = out_path.name
    size_bytes = out_path.stat().st_size if out_path.exists() else 0
    return ConversionResult(
        success=True,
        input_file=display_name,
        output_files=[str(out_path)],
        message=f"Đã mã hóa PDF bằng AES-256 ({page_count} trang).",
        extra_data={
            "filename": out_path.name,
            "relative_path": rel_path,
            "size_bytes": size_bytes,
            "page_count": page_count,
            "download_url": f"/api/download/{rel_path}",
        },
    )
