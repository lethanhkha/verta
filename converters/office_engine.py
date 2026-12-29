import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Optional


UNICODE_FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    r"C:\Windows\Fonts\arial.ttf",
    r"C:\Windows\Fonts\segoeui.ttf",
    r"C:\Windows\Fonts\tahoma.ttf",
]

WINDOWS_SOFFICE_CANDIDATES = [
    r"C:\Program Files\LibreOffice\program\soffice.exe",
    r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
]


def find_unicode_font() -> Optional[Path]:
    """Tìm font hỗ trợ tiếng Việt có sẵn trên hệ thống."""
    for candidate in UNICODE_FONT_CANDIDATES:
        path = Path(candidate)
        if path.is_file():
            return path
    return None


def find_soffice() -> Optional[str]:
    """Tìm thực thi LibreOffice (soffice) trên hệ thống."""
    for name in ("soffice", "libreoffice"):
        found = shutil.which(name)
        if found:
            return found
    if sys.platform == "win32":
        for candidate in WINDOWS_SOFFICE_CANDIDATES:
            if Path(candidate).is_file():
                return candidate
    return None


def _run_soffice_convert(
    soffice: str,
    input_path: Path,
    output_path: Path,
    target_format: str,
    timeout: int = 120,
) -> None:
    """Chạy LibreOffice headless để chuyển đổi sang target_format và dọn thư mục tạm."""
    profile_dir = Path(tempfile.mkdtemp(prefix="lo_profile_"))
    out_dir = Path(tempfile.mkdtemp(prefix="lo_out_"))
    try:
        cmd = [
            soffice,
            "--headless",
            "--nologo",
            "--nofirststartwizard",
            f"-env:UserInstallation={profile_dir.as_uri()}",
            "--convert-to",
            target_format,
            "--outdir",
            str(out_dir),
            str(input_path),
        ]
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=timeout,
            )
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError(
                f"LibreOffice chuyển đổi quá thời gian ({timeout}s). Vui lòng thử lại hoặc giảm dung lượng tệp."
            ) from exc
        except FileNotFoundError as exc:
            raise RuntimeError(
                "Không tìm thấy LibreOffice (soffice) để chuyển đổi tệp Office."
            ) from exc

        out_ext = target_format.split(":")[0].lower()
        produced = out_dir / f"{input_path.stem}.{out_ext}"
        stderr = (getattr(proc, "stderr", "") or "").strip()
        stdout = (getattr(proc, "stdout", "") or "").strip()
        if proc.returncode != 0 or not produced.exists():
            detail = stderr or stdout or f"mã lỗi {proc.returncode}"
            raise RuntimeError(f"LibreOffice không thể chuyển đổi tệp: {detail}")

        output_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(produced), str(output_path))
    finally:
        shutil.rmtree(profile_dir, ignore_errors=True)
        shutil.rmtree(out_dir, ignore_errors=True)


def _convert_word_com_to_pdf(input_path: Path, output_pdf: Path) -> None:
    """Dự phòng trên Windows: dùng MS Word COM để xuất PDF cho tệp .doc/.docx."""
    try:
        import pythoncom
        import win32com.client
    except ImportError as exc:
        raise RuntimeError(
            "Không tìm thấy LibreOffice (soffice) và không thể dùng MS Word COM để chuyển đổi tệp Word. "
            "Vui lòng cài đặt LibreOffice."
        ) from exc

    pythoncom.CoInitialize()
    word = None
    doc = None
    try:
        word = win32com.client.DispatchEx("Word.Application")
        word.Visible = False
        word.DisplayAlerts = 0
        doc = word.Documents.Open(str(input_path.resolve()), ReadOnly=True)
        output_pdf.parent.mkdir(parents=True, exist_ok=True)
        # 17 = wdExportFormatPDF
        doc.ExportAsFixedFormat(str(output_pdf.resolve()), 17)
    except Exception as exc:
        raise RuntimeError(
            f"Không tìm thấy LibreOffice (soffice) và MS Word COM không thể chuyển đổi tệp: {exc}"
        ) from exc
    finally:
        if doc is not None:
            try:
                doc.Close(False)
            except Exception:
                pass
        if word is not None:
            try:
                word.Quit()
            except Exception:
                pass
        pythoncom.CoUninitialize()


def convert_with_soffice(
    input_path: Path,
    output_path: Path,
    target_format: str = "pdf",
    timeout: int = 120,
) -> None:
    """Chuyển đổi tệp Office bằng LibreOffice sang định dạng đích."""
    input_path = Path(input_path)
    output_path = Path(output_path)
    if not input_path.exists():
        raise RuntimeError(f"Không tìm thấy tệp đầu vào: {input_path.name}")

    soffice = find_soffice()
    if not soffice:
        raise RuntimeError(
            "Không tìm thấy LibreOffice (soffice) trên hệ thống. "
            "Vui lòng cài đặt LibreOffice để chuyển đổi định dạng này."
        )
    _run_soffice_convert(soffice, input_path, output_path, target_format, timeout)


def convert_office_to_pdf(input_path: Path, output_pdf: Path, timeout: int = 120) -> None:
    """Chuyển đổi tệp Office (.docx, .pptx, .xlsx, ...) sang PDF."""
    input_path = Path(input_path)
    output_pdf = Path(output_pdf)
    if not input_path.exists():
        raise RuntimeError(f"Không tìm thấy tệp đầu vào: {input_path.name}")

    soffice = find_soffice()
    if soffice:
        _run_soffice_convert(soffice, input_path, output_pdf, "pdf", timeout)
        return

    if sys.platform == "win32" and input_path.suffix.lower() in (".doc", ".docx"):
        _convert_word_com_to_pdf(input_path, output_pdf)
        return

    raise RuntimeError(
        "Không tìm thấy LibreOffice (soffice) trên hệ thống. "
        "Vui lòng cài đặt LibreOffice để chuyển đổi tệp Office sang PDF."
    )
