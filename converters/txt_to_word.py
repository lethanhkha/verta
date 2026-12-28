from pathlib import Path
from typing import List

import docx
from docx.shared import Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH

from converters.base import BaseConverter, ConversionResult
from converters.registry import register_converter


@register_converter
class TxtToWordConverter(BaseConverter):
    converter_id = "txt_to_word"
    display_name = "TXT sang Word (.docx)"
    description = "Chuyển đổi file văn bản thô (.txt) thành tài liệu Word (.docx) chuẩn định dạng, hỗ trợ đầy đủ tiếng Việt."
    supported_extensions = [".txt"]
    output_type = "docx"

    def _read_text_file(self, file_path: Path) -> str:
        """Đọc nội dung file text với việc tự động thử các bảng mã thông dụng."""
        encodings = ["utf-8-sig", "utf-8", "utf-16", "utf-16-le", "cp1258", "cp1252", "latin-1"]
        for enc in encodings:
            try:
                with open(file_path, "r", encoding=enc) as f:
                    return f.read()
            except (UnicodeDecodeError, LookupError):
                continue
        # Fallback cuối cùng nếu các bảng mã trên đều lỗi
        with open(file_path, "r", encoding="utf-8", errors="replace") as f:
            return f.read()

    def convert(self, input_path: Path, output_dir: Path, font_name: str = "Calibri", font_size: int = 12, **kwargs) -> ConversionResult:
        input_path = input_path.resolve()
        output_dir = output_dir.resolve()
        output_dir.mkdir(parents=True, exist_ok=True)

        if not input_path.exists():
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error=f"File không tồn tại: {input_path}"
            )

        try:
            content = self._read_text_file(input_path)
            lines = content.splitlines()

            # Tạo tài liệu Word mới
            doc = docx.Document()

            # Thiết lập định dạng mặc định cho Style "Normal"
            style = doc.styles["Normal"]
            font = style.font
            font.name = font_name
            font.size = Pt(font_size)
            font.color.rgb = RGBColor(33, 37, 41)

            # Thêm nội dung từng dòng vào tài liệu
            for line in lines:
                p = doc.add_paragraph()
                p.paragraph_format.line_spacing = 1.15
                p.paragraph_format.space_after = Pt(4)
                p.paragraph_format.space_before = Pt(0)
                
                # Nếu dòng trống, chỉ cần để đoạn văn rỗng làm khoảng cách
                if line.strip():
                    p.add_run(line)

            # Đường dẫn file docx đầu ra
            output_file = output_dir / f"{input_path.stem}.docx"
            doc.save(str(output_file))

            return ConversionResult(
                success=True,
                input_file=input_path.name,
                output_files=[str(output_file)],
                message=f"Đã chuyển đổi thành công {len(lines)} dòng sang file Word.",
                extra_data={"line_count": len(lines), "font": font_name, "size": font_size}
            )

        except Exception as e:
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error=f"Lỗi khi chuyển đổi file TXT sang Word: {str(e)}"
            )
