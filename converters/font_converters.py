"""Chuyển đổi và kiểm tra font chữ: TTF, OTF, WOFF, WOFF2."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fontTools.ttLib import TTFont


FONT_FORMATS: dict[str, dict[str, str]] = {
    "ttf": {
        "id": "ttf",
        "label": "TrueType Font (TTF)",
        "ext": ".ttf",
        "mime": "font/ttf",
        "css_format": "truetype",
    },
    "otf": {
        "id": "otf",
        "label": "OpenType Font (OTF)",
        "ext": ".otf",
        "mime": "font/otf",
        "css_format": "opentype",
    },
    "woff": {
        "id": "woff",
        "label": "Web Open Font Format (WOFF)",
        "ext": ".woff",
        "mime": "font/woff",
        "css_format": "woff",
    },
    "woff2": {
        "id": "woff2",
        "label": "Web Open Font Format 2 (WOFF2)",
        "ext": ".woff2",
        "mime": "font/woff2",
        "css_format": "woff2",
    },
}

_FONT_ALIASES: dict[str, str] = {
    "truetype": "ttf",
    "font/ttf": "ttf",
    "application/x-font-ttf": "ttf",
    "opentype": "otf",
    "font/otf": "otf",
    "application/x-font-opentype": "otf",
    "font/woff": "woff",
    "application/font-woff": "woff",
    "application/x-font-woff": "woff",
    "font/woff2": "woff2",
    "application/font-woff2": "woff2",
}

VIETNAMESE_TEST_CHARS = "ăâđêôơưĂÂĐÊÔƠƯệử"

_OUTLINE_MISMATCH_MESSAGE = (
    "Không thể chuyển đổi trực tiếp giữa font TrueType (glyf) và OpenType CFF (otf): "
    "TrueType dùng đường viền glyf còn OTF dùng CFF, hai định dạng không tương thích trực tiếp. "
    "Hãy chuyển qua WOFF/WOFF2 hoặc dùng công cụ chuyển đổi outline chuyên dụng."
)


def normalize_font_format(fmt: str) -> str:
    """Chuẩn hóa tên định dạng font (kể cả phần mở rộng hoặc MIME type)."""
    if not isinstance(fmt, str) or not fmt.strip():
        raise ValueError("Định dạng font không được để trống.")
    raw = fmt.strip().lower()
    if raw in FONT_FORMATS:
        return raw
    bare = raw.lstrip(".")
    if bare in FONT_FORMATS:
        return bare
    if bare in _FONT_ALIASES:
        return _FONT_ALIASES[bare]
    if raw in _FONT_ALIASES:
        return _FONT_ALIASES[raw]
    supported = ", ".join(FONT_FORMATS.keys())
    raise ValueError(
        f"Định dạng font không được hỗ trợ: {fmt!r}. Các định dạng hợp lệ: {supported}."
    )


def _get_name(name_table: Any, name_id: int, fallback: str = "") -> str:
    if name_table is None:
        return fallback
    value: str | None = None
    try:
        value = name_table.getDebugName(name_id)
    except Exception:
        value = None
    if not value:
        try:
            for record in name_table.names:
                if record.nameID != name_id:
                    continue
                try:
                    value = record.toUnicode()
                    break
                except Exception:
                    continue
        except Exception:
            value = None
    value = (value or "").strip()
    return value or fallback


def _font_metadata(font: TTFont) -> dict[str, Any]:
    name_table = font["name"] if "name" in font else None
    family = _get_name(name_table, 1, "Unknown")
    subfamily = _get_name(name_table, 2, "Regular")
    full_name = _get_name(name_table, 4, f"{family} {subfamily}".strip())
    version = _get_name(name_table, 5, "")

    if "maxp" in font:
        glyph_count = int(font["maxp"].numGlyphs)
    else:
        glyph_count = len(font.getGlyphOrder())

    units_per_em = int(font["head"].unitsPerEm) if "head" in font else 0

    codepoints: set[int] = set()
    if "cmap" in font:
        try:
            for table in font["cmap"].tables:
                try:
                    codepoints.update(table.cmap.keys())
                except Exception:
                    continue
        except Exception:
            pass
    has_vietnamese = all(ord(ch) in codepoints for ch in VIETNAMESE_TEST_CHARS)

    return {
        "family": family,
        "subfamily": subfamily,
        "full_name": full_name,
        "version": version,
        "glyph_count": glyph_count,
        "units_per_em": units_per_em,
        "has_vietnamese": has_vietnamese,
    }


def inspect_font(font_path: str) -> dict:
    """Đọc thông tin cơ bản của tệp font."""
    path = Path(font_path)
    if not path.is_file():
        raise FileNotFoundError(f"Không tìm thấy tệp font: {font_path}")
    try:
        font = TTFont(str(path), lazy=False)
    except Exception as exc:
        raise ValueError(f"Không thể đọc tệp font '{path.name}': {exc}") from exc
    try:
        return _font_metadata(font)
    finally:
        font.close()


def _css_escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ").replace("\r", " ")


def _build_css_snippet(family: str, filename: str, target_fmt: str) -> str:
    css_format = FONT_FORMATS[target_fmt]["css_format"]
    safe_family = _css_escape(family)
    safe_url = filename.replace("\\", "/").replace('"', "%22").replace("'", "%27")
    return (
        "@font-face {\n"
        f'  font-family: "{safe_family}";\n'
        f'  src: url("{safe_url}") format("{css_format}");\n'
        "  font-display: swap;\n"
        "}\n"
    )


def _detect_outline(font: TTFont) -> str:
    tables = set(font.keys())
    if "CFF " in tables or "CFF2" in tables:
        return "cff"
    if "glyf" in tables:
        return "glyf"
    return "unknown"


def convert_font(input_path: str, output_path: str, target_format: str) -> dict:
    """Chuyển đổi font giữa TTF, OTF, WOFF và WOFF2."""
    in_path = Path(input_path)
    if not in_path.is_file():
        raise FileNotFoundError(f"Không tìm thấy tệp font: {input_path}")

    target_fmt = normalize_font_format(target_format)
    out_path = Path(output_path)

    if target_fmt == "woff2":
        try:
            import brotli  # noqa: F401
        except ImportError as exc:  # pragma: no cover - brotli có trong requirements
            raise ValueError(
                "Cần cài đặt thư viện 'brotli' để chuyển đổi sang WOFF2."
            ) from exc

    try:
        font = TTFont(str(in_path), lazy=False)
    except Exception as exc:
        raise ValueError(f"Không thể đọc tệp font '{in_path.name}': {exc}") from exc

    source_fmt = "unknown"
    try:
        suffix = in_path.suffix.lstrip(".")
        if suffix:
            try:
                source_fmt = normalize_font_format(suffix)
            except ValueError:
                source_fmt = "unknown"
        if source_fmt == "unknown":
            flavor = getattr(font, "flavor", None)
            source_fmt = normalize_font_format(flavor or "ttf")

        outline = _detect_outline(font)
        if (outline == "glyf" and target_fmt == "otf") or (
            outline == "cff" and target_fmt == "ttf"
        ):
            raise ValueError(_OUTLINE_MISMATCH_MESSAGE)

        if target_fmt in ("ttf", "otf"):
            font.flavor = None
        elif target_fmt in ("woff", "woff2"):
            font.flavor = target_fmt
        else:  # pragma: no cover - normalize_font_format đã kiểm tra
            raise ValueError(f"Định dạng font đích không được hỗ trợ: {target_fmt}")

        out_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            font.save(str(out_path))
        except Exception as exc:
            raise ValueError(
                f"Không thể ghi tệp font {target_fmt.upper()}: {exc}"
            ) from exc
    finally:
        font.close()

    metadata = inspect_font(str(out_path))
    css_snippet = _build_css_snippet(metadata["family"], out_path.name, target_fmt)
    output_size = out_path.stat().st_size
    return {
        "input_path": str(in_path),
        "output_path": str(out_path),
        "source_format": source_fmt,
        "target_format": target_fmt,
        "output_size": output_size,
        "size_bytes": output_size,
        "css_snippet": css_snippet,
        **metadata,
        "metadata": metadata,
    }
