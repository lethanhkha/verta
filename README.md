# Multi-File Converter Tool (Công cụ chuyển đổi file cá nhân)

Công cụ chuyển đổi định dạng file chuyên nghiệp phục vụ nhu cầu cá nhân, hoạt động hoàn toàn cục bộ trên máy tính (Local) với giao diện trực quan, hỗ trợ kéo thả nhiều file cùng lúc và tốc độ xử lý nhanh chóng.

---

## 🌟 Tính năng chính

1. **Word & Google Docs sang Ảnh PNG**:
   - Hỗ trợ tài liệu Word `.docx` và `.doc` từ máy tính.
   - **Hỗ trợ trực tiếp Link Google Docs** (tự động nhận diện):
     - **Link 1 tab** (có `tab=t.xxx`): Chỉ xuất ảnh của riêng tab được chỉ định.
     - **Link tổng** (không có `tab=`): Tự động quét tất cả các tab và chuyển đổi thành **nhiều thư mục riêng biệt**, mỗi thư mục chứa ảnh các trang của 1 tab.
     - Tải song song đa luồng (ThreadPool) tốc độ cao, hoàn tất 20+ tabs chỉ trong vài giây.
   - Kết xuất chính xác 100% bố cục gốc qua engine Microsoft Word COM và PyMuPDF.
   - Mỗi trang tài liệu xuất thành 1 file ảnh PNG độc lập.
   - Tùy chỉnh độ phân giải: 150 DPI (chuẩn nét, nhanh), 200 DPI hoặc 300 DPI (siêu nét để in ấn).
   - Đóng gói file ZIP bảo toàn trọn vẹn cấu trúc cây thư mục của từng tab.
   - Xem trước (preview) trực tiếp từng trang ảnh trên trình duyệt.

2. **TXT sang Word (`txt_to_word`)**:
   - Chuyển file văn bản thô `.txt` thành tài liệu Word `.docx` chuẩn.
   - Tự động nhận diện bảng mã (hỗ trợ đầy đủ tiếng Việt UTF-8, UTF-16, CP1258, Windows ANSI).
   - Giữ nguyên cấu trúc dòng, tự động căn lề và định dạng phông chữ chuẩn.

3. **Tách / Cắt file PDF (Split PDF)**:
   - **Hỗ trợ file dung lượng lớn lên tới 1GB**: Xử lý streaming và sao chép đối tượng nguyên bản qua PyMuPDF (Fitz C++ engine) mà không tải toàn bộ 1GB vào bộ nhớ RAM, tốc độ cắt chỉ tính bằng mili-giây.
   - **Hỗ trợ cắt nhiều khoảng cùng lúc**:
     - Ví dụ: `3-15`, `16-29`, `30-43`.
     - Nhập linh hoạt: mỗi khoảng trên 1 dòng hoặc cách nhau bởi dấu phẩy/chấm phẩy.
     - Hỗ trợ kèm nhãn: ví dụ `Chương 1: 3-15`, `Phần 2: 16-29`.
     - Hỗ trợ cắt trang đơn: ví dụ `5`, `1-5, 8, 12-20`.
   - **Xem trước trực quan thời gian thực (Live Preview)**: Hiển thị ngay các thẻ pill badge số trang và số lượng trang của từng khoảng ngay khi bạn gõ.
   - **Nhiều chế độ cắt**:
     - *Theo nhiều khoảng tùy chọn*: 3-15, 16-29, 30-43,...
     - *Tách tất cả từng trang đơn*: Mỗi trang thành 1 file PDF riêng biệt.
     - *Cắt cố định theo số trang*: Chia đều tài liệu, cứ mỗi N trang thành 1 file PDF.
   - Thanh tiến trình tải lên file thật bằng XHR Progress (hiển thị % và dung lượng MB trực tiếp).
   - Đóng gói file ZIP toàn bộ kết quả với 1-Click (hỗ trợ chuẩn ZIP64 cho file tổng hợp dung lượng lớn).

4. **Gỡ mật khẩu PDF (Unlock PDF)**:
   - Loại bỏ mật khẩu mở file hoặc mật khẩu khóa quyền chỉnh sửa/in ấn khi bạn đã biết mật khẩu.
   - Hỗ trợ kéo thả và xử lý hàng loạt nhiều file PDF cùng lúc, tải về từng file hoặc gói `.ZIP`.
   - Giải mã hoàn toàn cục bộ trên máy tính thông qua PyMuPDF (`PDF_ENCRYPT_NONE`), không lưu mật khẩu.

5. **WebP sang PNG (`webp_to_png`)**:
   - Chuyển ảnh `.webp` sang `.png`, giữ nguyên kích thước và độ trong suốt.
   - Hỗ trợ tự động nhận diện, chọn nhiều ảnh, xem trước và tải kết quả riêng lẻ hoặc gói ZIP.
   - Với WebP động, xuất khung hình đầu tiên thành ảnh PNG tĩnh.

6. **Xử lý hàng loạt (Batch Processing)**:
   - Kéo thả hoặc chọn nhiều file cùng lúc (10, 20+ file).
   - Chế độ **Tự động nhận diện** hoặc chọn thủ công từng chế độ.
   - Tải về từng file kết quả hoặc bấm **"Tải tất cả kết quả (.ZIP)"** chỉ với 1 click.
   - Nút **"Mở thư mục lưu file"** mở trực tiếp thư mục `output/` trên Windows Explorer.

---

## 🚀 Hướng dẫn khởi chạy

### Cách 1: Bấm 1-Click (Khuyên dùng trên Windows)
- Nhấp đúp chuột vào file **`run.bat`**.
- Trình duyệt web sẽ tự động mở trang công cụ tại địa chỉ: `http://127.0.0.1:8088`.

### Cách 2: Khởi chạy từ dòng lệnh Terminal
```bash
pip install -r requirements.txt
python main.py
```

---

## 🧩 Hướng dẫn mở rộng thêm định dạng mới sau này

Công cụ được thiết kế theo mô hình **Plugin Registry**. Khi bạn muốn thêm định dạng chuyển đổi mới (ví dụ: `pdf_to_word`, `png_to_pdf`, `excel_to_csv`), chỉ cần thực hiện 2 bước đơn giản:

### Bước 1: Tạo file converter mới trong thư mục `converters/`
Ví dụ tạo file `converters/pdf_to_word.py`:
```python
from pathlib import Path
from converters.base import BaseConverter, ConversionResult
from converters.registry import register_converter

@register_converter
class PdfToWordConverter(BaseConverter):
    converter_id = "pdf_to_word"
    display_name = "PDF sang Word (.docx)"
    description = "Chuyển đổi tài liệu PDF thành file Word có thể chỉnh sửa."
    supported_extensions = [".pdf"]
    output_type = "docx"

    def convert(self, input_path: Path, output_dir: Path, **kwargs) -> ConversionResult:
        # Viết logic xử lý chuyển đổi tại đây
        ...
        return ConversionResult(
            success=True,
            input_file=input_path.name,
            output_files=[str(out_file)],
            message="Chuyển đổi thành công!"
        )
```

### Bước 2: Khai báo import trong `converters/__init__.py`
Thêm dòng sau vào file `converters/__init__.py`:
```python
import converters.pdf_to_word
```

Ngay lập tức, giao diện Web và toàn bộ hệ thống API sẽ tự động nhận diện chế độ mới mà bạn **không cần chỉnh sửa bất kỳ dòng mã HTML hay Javascript nào**!

---

## 📁 Cấu trúc thư mục

```
file_converter/
├── converters/           # Module các bộ chuyển đổi
│   ├── base.py           # Lớp cơ sở trừu tượng
│   ├── registry.py       # Hệ thống đăng ký converter
│   ├── word_to_png.py    # Word sang PNG (1 page = 1 image)
│   ├── webp_to_png.py    # WebP sang PNG (giữ độ trong suốt)
│   ├── txt_to_word.py    # TXT sang Word (.docx)
│   ├── google_docs.py    # Trích xuất & chuyển đổi Google Docs Link
│   ├── pdf_splitter.py   # Tách/cắt file PDF theo nhiều khoảng (hỗ trợ file 1GB)
│   └── pdf_unlocker.py   # Loại bỏ mật khẩu bảo vệ file PDF khi đã biết mật khẩu
├── web/                  # Web server & giao diện
│   ├── app.py            # FastAPI backend
│   ├── static/           # CSS & JS giao diện
│   └── templates/        # HTML giao diện
├── output/               # Thư mục lưu kết quả chuyển đổi
├── uploads/              # Thư mục tạm lưu file upload
├── main.py               # File khởi chạy ứng dụng
├── run.bat               # File chạy nhanh trên Windows
└── requirements.txt      # Thư viện phụ thuộc
```
