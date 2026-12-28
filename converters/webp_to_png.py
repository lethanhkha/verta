from pathlib import Path

from PIL import Image

from converters.base import BaseConverter, ConversionResult
from converters.registry import register_converter


@register_converter
class WebpToPngConverter(BaseConverter):
    converter_id = "webp_to_png"
    display_name = "WebP sang Ảnh PNG"
    description = (
        "Chuyển ảnh WebP (.webp) sang PNG, giữ nguyên kích thước và độ trong suốt. "
        "Ảnh WebP động sẽ lấy khung hình đầu tiên."
    )
    supported_extensions = [".webp"]
    output_type = "png"

    def convert(self, input_path: Path, output_dir: Path, **kwargs) -> ConversionResult:
        input_path = input_path.resolve()
        output_dir = output_dir.resolve()

        try:
            if not input_path.is_file():
                raise ValueError(f"File không tồn tại: {input_path}")
            if input_path.suffix.lower() not in self.supported_extensions:
                raise ValueError("Vui lòng chọn file ảnh WebP (.webp).")

            with Image.open(input_path) as image:
                if image.format != "WEBP":
                    raise ValueError("Nội dung file không phải ảnh WebP hợp lệ.")
                animated = getattr(image, "is_animated", False)
                output_dir.mkdir(parents=True, exist_ok=True)
                output_path = output_dir / f"{input_path.stem}.png"
                image.save(output_path, format="PNG")

            message = "Chuyển đổi ảnh WebP sang PNG thành công."
            if animated:
                message += " Đã lấy khung hình đầu tiên của ảnh động."
            return ConversionResult(
                success=True,
                input_file=input_path.name,
                output_files=[str(output_path)],
                message=message,
            )
        except Exception as exc:
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error=f"Lỗi khi chuyển đổi WebP sang PNG: {exc}",
            )
