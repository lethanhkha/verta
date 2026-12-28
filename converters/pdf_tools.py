from pathlib import Path
import re
from typing import List

import fitz  # PyMuPDF
from PIL import Image

from converters.base import ConversionResult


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
