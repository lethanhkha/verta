from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional, Dict, Any


@dataclass
class ConversionResult:
    """Kết quả sau khi thực hiện chuyển đổi một file."""
    success: bool
    input_file: str
    output_files: List[str] = field(default_factory=list)
    message: str = ""
    error: Optional[str] = None
    extra_data: Dict[str, Any] = field(default_factory=dict)


class BaseConverter(ABC):
    """
    Lớp cơ sở trừu tượng cho mọi bộ chuyển đổi định dạng file.
    Mọi converter mới chỉ cần kế thừa lớp này và định nghĩa các thuộc tính, phương thức tương ứng.
    """
    converter_id: str = ""
    display_name: str = ""
    description: str = ""
    supported_extensions: List[str] = []  # ví dụ: ['.docx', '.doc']
    output_type: str = ""                 # ví dụ: 'png', 'docx'

    @abstractmethod
    def convert(self, input_path: Path, output_dir: Path, **kwargs) -> ConversionResult:
        """
        Thực hiện chuyển đổi file từ input_path và lưu kết quả vào output_dir.

        :param input_path: Đường dẫn tới file đầu vào.
        :param output_dir: Thư mục lưu các file đầu ra.
        :param kwargs: Các tham số tùy chọn bổ sung (ví dụ dpi, font_name,...).
        :return: Đối tượng ConversionResult chứa kết quả và danh sách file tạo ra.
        """
        pass
