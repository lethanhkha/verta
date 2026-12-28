import os
import platform
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path
from typing import List

import pymupdf

from converters.base import BaseConverter, ConversionResult
from converters.registry import register_converter


@register_converter
class WordToPngConverter(BaseConverter):
    converter_id = "word_to_png"
    display_name = "Word sang Ảnh PNG (Tách từng trang)"
    description = "Chuyển tài liệu Word (.docx, .doc) thành các file ảnh PNG sắc nét, mỗi trang 1 file ảnh."
    supported_extensions = [".docx", ".doc"]
    output_type = "png"

    def _convert_word_to_pdf_windows(self, input_path: Path, temp_pdf: Path) -> None:
        import pythoncom
        import win32com.client

        pythoncom.CoInitialize()
        word = None
        doc = None
        try:
            word = win32com.client.DispatchEx("Word.Application")
            word.Visible = False
            word.DisplayAlerts = 0  # wdAlertsNone
            doc = word.Documents.Open(FileName=str(input_path), ReadOnly=True, ConfirmConversions=False)
            doc.SaveAs(FileName=str(temp_pdf), FileFormat=17)  # 17 = wdFormatPDF
            doc.Close(SaveChanges=False)
            doc = None
        finally:
            if doc is not None:
                try:
                    doc.Close(SaveChanges=False)
                except Exception:
                    pass
            if word is not None:
                try:
                    word.Quit()
                except Exception:
                    pass
            pythoncom.CoUninitialize()

    def _convert_word_to_pdf_libreoffice(self, input_path: Path, temp_pdf: Path) -> None:
        soffice = shutil.which("soffice") or shutil.which("libreoffice")
        if not soffice:
            raise RuntimeError("Không tìm thấy LibreOffice (soffice) trên hệ thống Linux.")

        lo_out_dir = Path(tempfile.mkdtemp(prefix="lo_pdf_"))
        lo_profile_dir = Path(tempfile.mkdtemp(prefix="lo_profile_"))
        try:
            env = os.environ.copy()
            env["HOME"] = str(lo_profile_dir)
            cmd = [
                soffice,
                "--headless",
                "--nologo",
                "--nofirststartwizard",
                f"-env:UserInstallation=file://{lo_profile_dir}",
                "--convert-to",
                "pdf",
                "--outdir",
                str(lo_out_dir),
                str(input_path),
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120, env=env)
            if proc.returncode != 0:
                raise RuntimeError(proc.stderr.strip() or proc.stdout.strip() or "LibreOffice trả về mã lỗi.")

            generated_pdf = lo_out_dir / f"{input_path.stem}.pdf"
            if not generated_pdf.exists():
                pdfs = list(lo_out_dir.glob("*.pdf"))
                if not pdfs:
                    raise RuntimeError("LibreOffice không tạo ra file PDF đầu ra.")
                generated_pdf = pdfs[0]

            shutil.move(str(generated_pdf), str(temp_pdf))
        finally:
            shutil.rmtree(lo_out_dir, ignore_errors=True)
            shutil.rmtree(lo_profile_dir, ignore_errors=True)

    def convert(self, input_path: Path, output_dir: Path, dpi: int = 150, **kwargs) -> ConversionResult:
        """
        Chuyển đổi Word -> PDF (MS Word COM trên Windows, LibreOffice Headless trên Linux/macOS),
        sau đó PDF -> PNGs từng trang bằng PyMuPDF.
        """
        input_path = input_path.resolve()
        output_dir = output_dir.resolve()
        output_dir.mkdir(parents=True, exist_ok=True)

        if not input_path.exists():
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error=f"File không tồn tại: {input_path}"
            )

        # Tạo file PDF tạm thời với UUID để tránh trùng lặp
        temp_pdf = Path(tempfile.gettempdir()) / f"conv_{uuid.uuid4().hex}.pdf"
        output_images: List[str] = []

        try:
            if platform.system() == "Windows":
                self._convert_word_to_pdf_windows(input_path, temp_pdf)
            else:
                self._convert_word_to_pdf_libreoffice(input_path, temp_pdf)
        except Exception as e:
            engine = "MS Word" if platform.system() == "Windows" else "LibreOffice"
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error=f"Lỗi khi chuyển đổi Word sang PDF qua {engine}: {str(e)}"
            )

        # Render PDF sang từng file ảnh PNG bằng PyMuPDF
        try:
            if not temp_pdf.exists():
                return ConversionResult(
                    success=False,
                    input_file=input_path.name,
                    error="Không tìm thấy file PDF trung gian sau khi xuất từ Word."
                )

            pdf_doc = pymupdf.open(str(temp_pdf))
            page_count = len(pdf_doc)
            file_stem = input_path.stem

            for page_index in range(page_count):
                page = pdf_doc[page_index]
                # Render trang thành ảnh với DPI mong muốn (150 DPI cho độ nét cao và tốc độ nhanh)
                pix = page.get_pixmap(dpi=dpi)
                image_name = f"{file_stem}_page_{page_index + 1}.png"
                image_path = output_dir / image_name
                pix.save(str(image_path))
                output_images.append(str(image_path))

            pdf_doc.close()

            return ConversionResult(
                success=True,
                input_file=input_path.name,
                output_files=output_images,
                message=f"Chuyển đổi thành công {page_count} trang thành ảnh PNG.",
                extra_data={"page_count": page_count, "dpi": dpi}
            )

        except Exception as e:
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error=f"Lỗi khi xuất ảnh từ PDF: {str(e)}"
            )
        finally:
            # Xóa file PDF tạm
            if temp_pdf.exists():
                try:
                    temp_pdf.unlink()
                except Exception:
                    pass
