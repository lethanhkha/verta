from pathlib import Path

from PIL import Image

from converters.base import BaseConverter, ConversionResult
from converters.registry import register_converter

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
    _HEIF_AVAILABLE = True
except ImportError:
    _HEIF_AVAILABLE = False


@register_converter
class HeicToPngConverter(BaseConverter):
    converter_id = "heic_to_png"
    display_name = "HEIC / HEIF sang Ảnh PNG"
    description = "Chuyển ảnh iPhone (.heic, .heif) sang PNG chất lượng gốc."
    supported_extensions = [".heic", ".heif"]
    output_type = "png"

    def convert(self, input_path: Path, output_dir: Path, **kwargs) -> ConversionResult:
        input_path = input_path.resolve()
        output_dir = output_dir.resolve()

        try:
            if not input_path.is_file():
                raise ValueError(f"File không tồn tại: {input_path}")
            if input_path.suffix.lower() not in self.supported_extensions:
                raise ValueError("Vui lòng chọn file ảnh HEIC/HEIF (.heic, .heif).")
            if not _HEIF_AVAILABLE:
                raise RuntimeError("Máy chủ chưa cài thư viện pillow-heif để giải mã HEIC/HEIF.")

            with Image.open(input_path) as image:
                output_dir.mkdir(parents=True, exist_ok=True)
                output_path = output_dir / f"{input_path.stem}.png"
                image.save(output_path, format="PNG")

            return ConversionResult(
                success=True,
                input_file=input_path.name,
                output_files=[str(output_path)],
                message="Chuyển đổi ảnh HEIC/HEIF sang PNG thành công.",
            )
        except Exception as exc:
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error=f"Lỗi khi chuyển đổi HEIC/HEIF sang PNG: {exc}",
            )
