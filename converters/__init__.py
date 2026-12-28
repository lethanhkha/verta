"""
Package converters: Hệ thống quản lý và xử lý chuyển đổi định dạng file.
"""
from converters.base import BaseConverter, ConversionResult
from converters.registry import registry, register_converter

# Import các converter để kích hoạt decorator tự động đăng ký
import converters.word_to_png
import converters.webp_to_png
import converters.heic_to_png
import converters.txt_to_word
import converters.google_docs
import converters.pdf_splitter
import converters.pdf_unlocker

__all__ = [
    "BaseConverter",
    "ConversionResult",
    "registry",
    "register_converter",
    "google_docs",
    "pdf_splitter",
    "pdf_unlocker",
]
