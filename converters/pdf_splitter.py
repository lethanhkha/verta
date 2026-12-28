"""
Module converters.pdf_splitter:
Xử lý cắt/tách tài liệu PDF thành nhiều file con theo các khoảng trang tùy chọn.
Tối ưu hóa hiệu năng cao cho các file PDF dung lượng lớn lên tới 1GB.
"""

from dataclasses import dataclass
from pathlib import Path
import re
import shutil
import tempfile
from typing import Any, Dict, List, Optional, Tuple
import uuid

import pymupdf

from converters.base import BaseConverter, ConversionResult
from converters.registry import register_converter


@dataclass
class PageRangeItem:
    """Đại diện cho một khoảng trang cần cắt."""
    start: int          # 1-indexed
    end: int            # 1-indexed
    label: str = ""     # Nhãn tùy chọn (ví dụ: 'Chương 1')

    @property
    def page_count(self) -> int:
        return self.end - self.start + 1

    @property
    def tag(self) -> str:
        if self.start == self.end:
            return f"p{self.start}"
        return f"p{self.start}-{self.end}"

    @property
    def display_text(self) -> str:
        name = f"Trang {self.start} - {self.end} ({self.page_count} trang)" if self.start != self.end else f"Trang {self.start} (1 trang)"
        if self.label:
            return f"{self.label}: {name}"
        return name


def parse_page_ranges(range_text: str, total_pages: Optional[int] = None) -> List[PageRangeItem]:
    """
    Phân tích chuỗi các khoảng trang do người dùng nhập.
    Hỗ trợ nhiều định dạng linh hoạt:
    - Mỗi khoảng trên một dòng:
        3-15
        16-29
        30-43
    - Phân cách bởi dấu phẩy hoặc chấm phẩy:
        3-15, 16-29, 30-43
    - Kèm nhãn tên:
        Chương 1: 3-15
        Phần 2 (16-29)
    - Trang đơn:
        5
        1-5, 8, 12-20
    """
    if not range_text or not range_text.strip():
        raise ValueError("Vui lòng nhập ít nhất một khoảng trang cần cắt (ví dụ: 3-15, 16-29, 30-43).")

    # Tách theo dòng trước
    raw_lines = range_text.strip().splitlines()
    tokens: List[str] = []
    for line in raw_lines:
        # Tách tiếp theo dấu phẩy hoặc chấm phẩy
        parts = re.split(r"[,;]+", line)
        for p in parts:
            p = p.strip()
            if p:
                tokens.append(p)

    if not tokens:
        raise ValueError("Không tìm thấy khoảng trang hợp lệ nào. Ví dụ: 3-15, 16-29, 30-43.")

    # Regex nhận diện khoảng: vd 3-15, 3 - 15, 3 to 15, 3 đến 15
    range_regex = re.compile(r"\b(\d+)\s*(?:-|–|—|\bto\b|\bđến\b)\s*(\d+)\b", re.IGNORECASE)
    # Regex nhận diện trang đơn: vd 5, 18
    single_regex = re.compile(r"\b(\d+)\b")

    items: List[PageRangeItem] = []
    for token in tokens:
        m_range = range_regex.search(token)
        if m_range:
            start = int(m_range.group(1))
            end = int(m_range.group(2))
            if start > end:
                start, end = end, start
            # Trích xuất nhãn nếu có (các ký tự trước hoặc sau khoảng)
            rest = (token[:m_range.start()] + " " + token[m_range.end():]).strip(" :-,;()[]")
            clean_label = re.sub(r'[\/\\:\*\?"<>\|]', "_", rest).strip()
            if clean_label.lower() in ["trang", "page", "p", "phần", "phan"]:
                clean_label = ""
        else:
            m_single = single_regex.search(token)
            if m_single:
                start = end = int(m_single.group(1))
                rest = (token[:m_single.start()] + " " + token[m_single.end():]).strip(" :-,;()[]")
                clean_label = re.sub(r'[\/\\:\*\?"<>\|]', "_", rest).strip()
                if clean_label.lower() in ["trang", "page", "p", "phần", "phan"]:
                    clean_label = ""
            else:
                continue

        # Kiểm tra tính hợp lệ
        if start < 1:
            raise ValueError(f"Khoảng '{token}': Trang bắt đầu phải từ trang 1 trở lên.")

        if total_pages is not None:
            if start > total_pages:
                raise ValueError(
                    f"Khoảng '{token}': Trang bắt đầu ({start}) vượt quá tổng số trang của file ({total_pages} trang)."
                )
            if end > total_pages:
                raise ValueError(
                    f"Khoảng '{token}': Trang kết thúc ({end}) vượt quá tổng số trang của file ({total_pages} trang)."
                )

        items.append(PageRangeItem(start=start, end=end, label=clean_label))

    if not items:
        raise ValueError("Không tìm thấy khoảng trang hợp lệ nào. Ví dụ: 3-15, 16-29, 30-43.")

    return items


def get_pdf_info(input_path: Path) -> Dict[str, Any]:
    """
    Lấy thông tin siêu dữ liệu cơ bản của file PDF: số trang, kích thước, tiêu đề,...
    Sử dụng PyMuPDF đọc nhanh phần đầu file mà không load toàn bộ dữ liệu vào RAM.
    """
    input_path = input_path.resolve()
    if not input_path.exists():
        raise FileNotFoundError(f"File PDF không tồn tại: {input_path}")

    file_size = input_path.stat().st_size
    doc = None
    try:
        doc = pymupdf.open(str(input_path))
        is_encrypted = bool(doc.is_encrypted)
        needs_pass = bool(doc.needs_pass)
        page_count = 0 if needs_pass else len(doc)
        metadata = doc.metadata or {}
        return {
            "success": True,
            "filename": input_path.name,
            "file_size": file_size,
            "page_count": page_count,
            "is_encrypted": is_encrypted,
            "needs_pass": needs_pass,
            "title": metadata.get("title") or input_path.stem,
            "author": metadata.get("author") or "",
        }
    finally:
        if doc is not None:
            doc.close()


def split_pdf(
    input_path: Path,
    output_dir: Path,
    range_text: Optional[str] = None,
    ranges: Optional[List[PageRangeItem]] = None,
    split_mode: str = "ranges",
    fixed_count: int = 10,
    batch_prefix: str = "",
) -> ConversionResult:
    """
    Cắt file PDF thành nhiều phần nhỏ.
    
    :param input_path: Đường dẫn file PDF nguồn (hỗ trợ file lớn tới 1GB).
    :param output_dir: Thư mục lưu kết quả.
    :param range_text: Chuỗi định dạng các khoảng (ví dụ: '3-15\\n16-29\\n30-43').
    :param ranges: Danh sách các đối tượng PageRangeItem (nếu đã parse sẵn).
    :param split_mode: Chế độ cắt: 'ranges' (theo khoảng), 'all' (từng trang đơn), 'fixed' (cố định N trang).
    :param fixed_count: Số trang mỗi file khi split_mode='fixed'.
    :param batch_prefix: Tiền tố nhận diện batch (tránh trùng tên).
    :return: ConversionResult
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

    src_doc = None
    try:
        # PyMuPDF mở file qua file mapping, không load 1GB vào RAM
        src_doc = pymupdf.open(str(input_path))
        total_pages = len(src_doc)
        if total_pages == 0:
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error="File PDF không chứa trang nào (0 trang)."
            )

        # Xác định danh sách khoảng trang cần cắt
        if split_mode == "all":
            range_items = [PageRangeItem(start=p, end=p) for p in range(1, total_pages + 1)]
        elif split_mode == "fixed":
            if fixed_count < 1:
                fixed_count = 10
            range_items = []
            for s in range(1, total_pages + 1, fixed_count):
                e = min(s + fixed_count - 1, total_pages)
                range_items.append(PageRangeItem(start=s, end=e))
        else:
            # Chế độ theo khoảng tùy chọn (ranges)
            if ranges:
                range_items = ranges
            else:
                if not range_text:
                    return ConversionResult(
                        success=False,
                        input_file=input_path.name,
                        error="Vui lòng nhập các khoảng trang cần cắt (ví dụ: 3-15, 16-29, 30-43)."
                    )
                range_items = parse_page_ranges(range_text, total_pages=total_pages)

        if not range_items:
            return ConversionResult(
                success=False,
                input_file=input_path.name,
                error="Không có khoảng trang nào được chỉ định để cắt."
            )

        # Tạo thư mục con riêng biệt cho batch này để tổ chức ngăn nắp
        clean_stem = re.sub(r'[\/\\:\*\?"<>\|]', "_", input_path.stem)
        prefix_tag = f"_{batch_prefix}" if batch_prefix else f"_{uuid.uuid4().hex[:6]}"
        batch_folder_name = f"{clean_stem}_split{prefix_tag}"
        target_folder = output_dir / batch_folder_name
        target_folder.mkdir(parents=True, exist_ok=True)

        output_files: List[str] = []
        items_detail: List[Dict[str, Any]] = []

        for idx, item in enumerate(range_items, start=1):
            # Tạo tài liệu PDF mới cho khoảng này
            out_doc = pymupdf.open()
            # insert_pdf sao chép trực tiếp xref và stream từ nguồn sang đích mà không decode raster
            # Lưu ý: PyMuPDF dùng 0-indexed cho from_page và to_page (inclusive)
            out_doc.insert_pdf(src_doc, from_page=item.start - 1, to_page=item.end - 1)

            # Đặt tên file đầu ra rõ ràng
            label_suffix = f"_{item.label}" if item.label else ""
            out_filename = f"{clean_stem}{label_suffix}_{item.tag}.pdf"
            out_path = target_folder / out_filename

            # Xử lý trường hợp trùng tên nếu có nhiều khoảng giống nhau
            counter = 1
            while out_path.exists():
                out_filename = f"{clean_stem}{label_suffix}_{item.tag}_{counter}.pdf"
                out_path = target_folder / out_filename
                counter += 1

            # Lưu tối ưu với garbage collection và nén deflate
            out_doc.save(str(out_path), garbage=3, deflate=True)
            out_doc.close()

            output_files.append(str(out_path))
            file_size = out_path.stat().st_size if out_path.exists() else 0
            rel_path = str(out_path.relative_to(output_dir)).replace("\\", "/")

            items_detail.append({
                "index": idx,
                "filename": out_filename,
                "relative_path": rel_path,
                "start_page": item.start,
                "end_page": item.end,
                "page_count": item.page_count,
                "size_bytes": file_size,
                "label": item.label,
                "download_url": f"/api/download/{rel_path}",
            })

        msg = f"Đã cắt thành công file '{input_path.name}' thành {len(output_files)} phần PDF."
        return ConversionResult(
            success=True,
            input_file=input_path.name,
            output_files=output_files,
            message=msg,
            extra_data={
                "batch_folder_name": batch_folder_name,
                "total_pages": total_pages,
                "split_count": len(output_files),
                "items": items_detail,
            }
        )

    except Exception as e:
        return ConversionResult(
            success=False,
            input_file=input_path.name,
            error=f"Lỗi khi cắt PDF: {str(e)}"
        )
    finally:
        # Luôn đảm bảo đóng tài liệu nguồn để giải phóng tài nguyên và file locks trên Windows
        if src_doc is not None:
            try:
                src_doc.close()
            except Exception:
                pass


@register_converter
class PdfSplitConverter(BaseConverter):
    """
    Bộ chuyển đổi tích hợp cho tính năng cắt file PDF.
    Tự động liên kết vào Registry của ứng dụng.
    """
    converter_id = "pdf_split"
    display_name = "Tách / Cắt file PDF (Split PDF)"
    description = "Cắt file PDF thành nhiều file con theo các khoảng trang tùy chọn (ví dụ: 3-15, 16-29, 30-43). Hỗ trợ file dung lượng lớn tới 1GB."
    supported_extensions = [".pdf"]
    output_type = "pdf"

    def convert(self, input_path: Path, output_dir: Path, **kwargs) -> ConversionResult:
        range_text = kwargs.get("range_text") or kwargs.get("ranges")
        split_mode = kwargs.get("split_mode", "ranges")
        fixed_count = int(kwargs.get("fixed_count", 10))
        batch_prefix = kwargs.get("batch_prefix", "")

        return split_pdf(
            input_path=input_path,
            output_dir=output_dir,
            range_text=range_text,
            split_mode=split_mode,
            fixed_count=fixed_count,
            batch_prefix=batch_prefix,
        )
