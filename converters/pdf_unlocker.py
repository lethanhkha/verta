"""
Module converters.pdf_unlocker:
Xử lý loại bỏ mật khẩu bảo vệ khỏi file PDF khi đã biết mật khẩu.
Sử dụng PyMuPDF (fitz) để giải mã và lưu lại bản PDF không còn mã hóa.
"""

from pathlib import Path
import re
from typing import Optional

import pymupdf

from converters.base import BaseConverter, ConversionResult
from converters.registry import register_converter


def unlock_pdf(
    input_path: Path,
    output_dir: Path,
    password: str = "",
    original_filename: Optional[str] = None,
    batch_prefix: str = "",
) -> ConversionResult:
    """
    Loại bỏ mật khẩu bảo vệ khỏi file PDF khi biết mật khẩu.

    :param input_path: Đường dẫn file PDF nguồn.
    :param output_dir: Thư mục lưu kết quả.
    :param password: Mật khẩu để mở khóa PDF (có thể rỗng nếu PDF chỉ khóa quyền chỉnh sửa/in ấn).
    :param original_filename: Tên file gốc (dùng để đặt tên file đầu ra đẹp hơn khi upload từ web).
    :param batch_prefix: Tiền tố nhận diện batch (tránh trùng tên).
    :return: ConversionResult
    """
    input_path = input_path.resolve()
    output_dir = output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    source_name = original_filename or input_path.name

    if not input_path.exists():
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=f"File không tồn tại: {source_name}",
        )

    doc = None
    try:
        doc = pymupdf.open(str(input_path))
        was_encrypted = bool(doc.is_encrypted)
        needed_pass = bool(doc.needs_pass)

        if needed_pass:
            if password is None or password == "":
                return ConversionResult(
                    success=False,
                    input_file=source_name,
                    error="File PDF yêu cầu mật khẩu để mở. Vui lòng nhập mật khẩu.",
                )
            auth_res = doc.authenticate(password)
            if auth_res == 0:
                return ConversionResult(
                    success=False,
                    input_file=source_name,
                    error="Mật khẩu không chính xác. Vui lòng kiểm tra lại mật khẩu PDF.",
                )
        elif was_encrypted and password:
            # File chỉ khóa quyền (owner password); authenticate nếu người dùng có nhập (bỏ qua nếu 0 vì file vẫn đọc được)
            doc.authenticate(password)

        page_count = len(doc)

        clean_stem = re.sub(r'[\/\\:\*\?"<>\|]', "_", Path(source_name).stem).strip() or "document"
        if batch_prefix:
            target_folder = output_dir / f"pdf_unlock_{batch_prefix}"
        else:
            target_folder = output_dir
        target_folder.mkdir(parents=True, exist_ok=True)

        out_filename = f"{clean_stem}_unlocked.pdf"
        out_path = target_folder / out_filename

        counter = 1
        while out_path.exists():
            out_filename = f"{clean_stem}_unlocked_{counter}.pdf"
            out_path = target_folder / out_filename
            counter += 1

        doc.save(
            str(out_path),
            encryption=pymupdf.PDF_ENCRYPT_NONE,
            garbage=3,
            deflate=True,
        )

        file_size = out_path.stat().st_size if out_path.exists() else 0
        rel_path = str(out_path.relative_to(output_dir)).replace("\\", "/")

        if needed_pass:
            msg = "Đã gỡ bỏ mật khẩu PDF thành công!"
        elif was_encrypted:
            msg = "File PDF chỉ khóa quyền chỉnh sửa/in ấn. Đã gỡ bỏ hoàn toàn mã hóa bảo vệ!"
        else:
            msg = "File PDF này không có mật khẩu bảo vệ. Đã lưu bản sao sạch."

        return ConversionResult(
            success=True,
            input_file=source_name,
            output_files=[str(out_path)],
            message=msg,
            extra_data={
                "filename": out_filename,
                "relative_path": rel_path,
                "size_bytes": file_size,
                "page_count": page_count,
                "was_encrypted": was_encrypted,
                "needed_pass": needed_pass,
                "download_url": f"/api/download/{rel_path}",
            },
        )
    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=f"Lỗi khi gỡ mật khẩu PDF: {str(e)}",
        )
    finally:
        if doc is not None:
            try:
                doc.close()
            except Exception:
                pass


@register_converter
class PdfUnlockConverter(BaseConverter):
    """
    Bộ chuyển đổi tích hợp cho tính năng gỡ mật khẩu file PDF.
    Tự động liên kết vào Registry của ứng dụng.
    """

    converter_id = "pdf_unlock"
    display_name = "Gỡ mật khẩu PDF (Unlock PDF)"
    description = "Loại bỏ mật khẩu bảo vệ khỏi file PDF khi đã biết mật khẩu. Hỗ trợ xử lý nhiều file cùng lúc."
    supported_extensions = [".pdf"]
    output_type = "pdf"

    def convert(self, input_path: Path, output_dir: Path, **kwargs) -> ConversionResult:
        password = kwargs.get("password", "")
        original_filename = kwargs.get("original_filename")
        batch_prefix = kwargs.get("batch_prefix", "")

        return unlock_pdf(
            input_path=input_path,
            output_dir=output_dir,
            password=password,
            original_filename=original_filename,
            batch_prefix=batch_prefix,
        )
