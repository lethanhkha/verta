from pathlib import Path
from typing import Dict, List, Optional, Type
from converters.base import BaseConverter


class ConverterRegistry:
    """
    Quản lý tập trung các bộ chuyển đổi đã đăng ký.
    Hỗ trợ tìm kiếm theo ID hoặc tự động nhận diện theo đuôi file.
    """
    def __init__(self):
        self._converters: Dict[str, BaseConverter] = {}

    def register(self, converter_class: Type[BaseConverter]) -> Type[BaseConverter]:
        """Decorator để tự động đăng ký một lớp Converter mới."""
        instance = converter_class()
        if not instance.converter_id:
            raise ValueError(f"Converter class {converter_class.__name__} chưa định nghĩa converter_id.")
        self._converters[instance.converter_id] = instance
        return converter_class

    def get_converter(self, converter_id: str) -> Optional[BaseConverter]:
        """Lấy bộ chuyển đổi theo converter_id."""
        return self._converters.get(converter_id)

    def find_by_extension(self, extension: str) -> Optional[BaseConverter]:
        """Tìm bộ chuyển đổi phù hợp nhất dựa trên phần mở rộng của file (ví dụ: .docx, .txt)."""
        ext = extension.lower()
        if not ext.startswith("."):
            ext = "." + ext
        for converter in self._converters.values():
            if ext in [s.lower() for s in converter.supported_extensions]:
                return converter
        return None

    def list_converters(self) -> List[Dict[str, any]]:
        """Trả về danh sách metadata của tất cả các bộ chuyển đổi đang khả dụng."""
        result = []
        for c in self._converters.values():
            result.append({
                "id": c.converter_id,
                "name": c.display_name,
                "description": c.description,
                "supported_extensions": c.supported_extensions,
                "output_type": c.output_type,
            })
        return result


# Singleton registry instance dùng chung cho toàn bộ ứng dụng
registry = ConverterRegistry()
register_converter = registry.register
