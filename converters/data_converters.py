"""Chuyển đổi qua lại giữa các định dạng dữ liệu phổ biến.

Hỗ trợ: JSON, YAML, XML, TOML, CSV và XLSX (Excel).
"""

from __future__ import annotations

import csv
import io
import json
import re
from datetime import date, datetime, time
from pathlib import Path
from typing import Any

import tomli_w
import tomllib
import yaml
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font
from xml.etree import ElementTree as ET


DATA_FORMATS: dict[str, dict[str, str]] = {
    "json": {
        "id": "json",
        "label": "JSON",
        "ext": ".json",
        "mime": "application/json",
    },
    "yaml": {
        "id": "yaml",
        "label": "YAML",
        "ext": ".yaml",
        "mime": "application/x-yaml",
    },
    "xml": {
        "id": "xml",
        "label": "XML",
        "ext": ".xml",
        "mime": "application/xml",
    },
    "toml": {
        "id": "toml",
        "label": "TOML",
        "ext": ".toml",
        "mime": "application/toml",
    },
    "csv": {
        "id": "csv",
        "label": "CSV",
        "ext": ".csv",
        "mime": "text/csv",
    },
    "xlsx": {
        "id": "xlsx",
        "label": "Excel (XLSX)",
        "ext": ".xlsx",
        "mime": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
}

_FORMAT_ALIASES: dict[str, str] = {
    "yml": "yaml",
    "text/yaml": "yaml",
    "application/yaml": "yaml",
    "text/x-yaml": "yaml",
    "application/x-yaml": "yaml",
    "text/xml": "xml",
    "application/xml": "xml",
    "application/toml": "toml",
    "text/toml": "toml",
    "text/csv": "csv",
    "application/csv": "csv",
    "application/vnd.ms-excel": "xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/json": "json",
}

_JSON_NUMBER_RE = re.compile(
    r"^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$"
)


def normalize_data_format(fmt: str) -> str:
    """Chuẩn hóa tên định dạng dữ liệu (kể cả phần mở rộng hoặc MIME type)."""
    if not isinstance(fmt, str) or not fmt.strip():
        raise ValueError("Định dạng dữ liệu không được để trống.")
    raw = fmt.strip().lower()
    if raw in DATA_FORMATS:
        return raw
    bare = raw.lstrip(".")
    if bare in DATA_FORMATS:
        return bare
    if bare in _FORMAT_ALIASES:
        return _FORMAT_ALIASES[bare]
    if raw in _FORMAT_ALIASES:
        return _FORMAT_ALIASES[raw]
    supported = ", ".join(DATA_FORMATS.keys())
    raise ValueError(
        f"Định dạng dữ liệu không được hỗ trợ: {fmt!r}. "
        f"Các định dạng hợp lệ: {supported}."
    )


def _decode_text(raw: bytes) -> str:
    # UTF-8 (kèm BOM) là mặc định; thử thêm UTF-16 nếu có BOM hoặc nội dung UTF-16.
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return raw.decode("utf-16")
        except UnicodeDecodeError:
            pass
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            return raw.decode("utf-16")
        except UnicodeDecodeError:
            return raw.decode("utf-8", errors="replace")


def _validate_delimiter(delimiter: str) -> str:
    if not isinstance(delimiter, str) or len(delimiter) != 1:
        raise ValueError("Ký tự phân cách CSV phải là một ký tự duy nhất.")
    if delimiter in ('"', "\r", "\n"):
        raise ValueError("Ký tự phân cách CSV không hợp lệ.")
    return delimiter


def _json_default(value: Any) -> Any:
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    if isinstance(value, (set, frozenset)):
        return list(value)
    return str(value)


def _json_safe(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(k): _json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [_json_safe(v) for v in value]
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return str(value)


# ---------------------------------------------------------------------------
# Đọc / ghi từng định dạng
# ---------------------------------------------------------------------------

def _parse_csv_text(text: str, delimiter: str) -> list[dict[str, Any]]:
    _validate_delimiter(delimiter)
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)
    rows = [list(row) for row in reader if any(str(cell).strip() for cell in row)]
    if not rows:
        return []

    headers_raw = rows[0]
    headers: list[str] = []
    seen: dict[str, int] = {}
    for idx, cell in enumerate(headers_raw):
        name = str(cell).strip() or f"column_{idx + 1}"
        if name in seen:
            seen[name] += 1
            name = f"{name}_{seen[name]}"
        else:
            seen[name] = 1
        headers.append(name)

    records: list[dict[str, Any]] = []
    for row in rows[1:]:
        if not any(str(cell).strip() for cell in row):
            continue
        record: dict[str, Any] = {}
        for idx, header in enumerate(headers):
            record[header] = row[idx] if idx < len(row) else ""
        records.append(record)
    return records


def _xlsx_read_value(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    return value


def _parse_xlsx_bytes(raw: bytes) -> list[dict[str, Any]]:
    wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    try:
        if not wb.worksheets:
            return []
        ws = wb.worksheets[0]
        rows_iter = ws.iter_rows(values_only=True)
        headers_raw = next(rows_iter, None)
        if headers_raw is None:
            return []

        headers: list[str] = []
        seen: dict[str, int] = {}
        for idx, cell in enumerate(headers_raw):
            text = "" if cell is None else str(_xlsx_read_value(cell)).strip()
            name = text or f"column_{idx + 1}"
            if name in seen:
                seen[name] += 1
                name = f"{name}_{seen[name]}"
            else:
                seen[name] = 1
            headers.append(name)

        records: list[dict[str, Any]] = []
        for row in rows_iter:
            values = list(row)
            if not any(
                v is not None and str(_xlsx_read_value(v)).strip() != ""
                for v in values
            ):
                continue
            record: dict[str, Any] = {}
            for idx, header in enumerate(headers):
                value = values[idx] if idx < len(values) else None
                record[header] = _xlsx_read_value(value)
            records.append(record)
        return records
    finally:
        wb.close()


def _flatten_record(record: dict[str, Any], flatten_nested: bool) -> dict[str, Any]:
    flat: dict[str, Any] = {}

    def walk(prefix: str, value: Any) -> None:
        if isinstance(value, dict):
            if flatten_nested:
                if not value:
                    flat[prefix] = ""
                else:
                    for k, v in value.items():
                        key = f"{prefix}.{k}" if prefix else str(k)
                        walk(key, v)
            else:
                flat[prefix] = json.dumps(
                    _json_safe(value), ensure_ascii=False, default=_json_default
                )
        elif isinstance(value, (list, tuple, set, frozenset)):
            flat[prefix] = json.dumps(
                _json_safe(value), ensure_ascii=False, default=_json_default
            )
        else:
            flat[prefix] = value

    for key, value in record.items():
        walk(str(key), value)
    return flat


def _tabular_records(
    data: Any, flatten_nested: bool
) -> tuple[list[str], list[dict[str, Any]]]:
    if data is None:
        items: list[Any] = []
    elif isinstance(data, dict):
        items = [data]
    elif isinstance(data, (list, tuple)):
        items = list(data)
    else:
        items = [{"value": data}]

    records: list[dict[str, Any]] = []
    for item in items:
        if isinstance(item, dict):
            raw_record = item
        elif isinstance(item, (list, tuple)):
            raw_record = {f"column_{idx + 1}": v for idx, v in enumerate(item)}
        else:
            raw_record = {"value": item}
        records.append(_flatten_record(raw_record, flatten_nested))

    headers: list[str] = []
    seen: set[str] = set()
    for record in records:
        for key in record.keys():
            if key not in seen:
                seen.add(key)
                headers.append(key)
    return headers, records


def _cell_to_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float)):
        return str(value)
    return json.dumps(_json_safe(value), ensure_ascii=False, default=_json_default)


def _serialize_csv(data: Any, delimiter: str, flatten_nested: bool) -> str:
    _validate_delimiter(delimiter)
    headers, records = _tabular_records(data, flatten_nested)
    if not headers:
        return ""
    buf = io.StringIO(newline="")
    writer = csv.writer(buf, delimiter=delimiter, lineterminator="\n")
    writer.writerow(headers)
    for record in records:
        writer.writerow([_cell_to_text(record.get(h)) for h in headers])
    return buf.getvalue()


def _xlsx_cell(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (str, int, float, bool, datetime, date, time)):
        return value
    return json.dumps(_json_safe(value), ensure_ascii=False, default=_json_default)


def _serialize_xlsx(data: Any, flatten_nested: bool) -> bytes:
    headers, records = _tabular_records(data, flatten_nested)
    wb = Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    if headers:
        ws.append(headers)
        for cell in ws[1]:
            cell.font = Font(bold=True)
        for record in records:
            ws.append([_xlsx_cell(record.get(h)) for h in headers])
    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


# ------------------------------- XML ---------------------------------------

def _sanitize_xml_name(name: Any, fallback: str = "item") -> str:
    raw = str(name if name is not None else "").strip()
    if not raw:
        return fallback
    chars: list[str] = []
    for idx, ch in enumerate(raw):
        allowed = ch.isalpha() or ch == "_" or (
            idx > 0 and (ch.isdigit() or ch in "-." or _is_combining(ch))
        )
        chars.append(ch if allowed else "_")
    result = "".join(chars)
    if not result or not (result[0].isalpha() or result[0] == "_"):
        result = "_" + result
    if not result.strip("_"):
        return fallback
    return result


def _is_combining(ch: str) -> bool:
    import unicodedata

    return unicodedata.category(ch).startswith("M")


def _xml_scalar_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, (dict, list, tuple, set, frozenset)):
        return json.dumps(_json_safe(value), ensure_ascii=False, default=_json_default)
    return str(value)


def _fill_xml_element(elem: ET.Element, value: Any) -> None:
    if isinstance(value, dict):
        for key, nested in value.items():
            key_str = str(key)
            if key_str.startswith("@") and len(key_str) > 1:
                elem.set(_sanitize_xml_name(key_str[1:], fallback="attr"), _xml_scalar_text(nested))
            elif key_str == "#text":
                elem.text = _xml_scalar_text(nested)
            else:
                tag = _sanitize_xml_name(key_str)
                if isinstance(nested, (list, tuple)):
                    if not nested:
                        elem.append(ET.Element(tag))
                    else:
                        for item in nested:
                            elem.append(_build_xml_element(tag, item))
                else:
                    elem.append(_build_xml_element(tag, nested))
    elif isinstance(value, (list, tuple)):
        for item in value:
            elem.append(_build_xml_element("item", item))
    elif value is not None:
        elem.text = _xml_scalar_text(value)


def _build_xml_element(tag: str, value: Any) -> ET.Element:
    elem = ET.Element(tag)
    _fill_xml_element(elem, value)
    return elem


def _serialize_xml(data: Any, pretty: bool) -> bytes:
    if isinstance(data, (list, tuple)):
        root = ET.Element("items")
        for item in data:
            root.append(_build_xml_element("item", item))
    else:
        root = ET.Element("root")
        if isinstance(data, dict):
            _fill_xml_element(root, data)
        elif data is not None:
            root.text = _xml_scalar_text(data)

    if pretty:
        try:
            ET.indent(root, space="  ")
        except AttributeError:  # pragma: no cover - Python < 3.9
            pass
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def _parse_xml_scalar(text: str | None) -> Any:
    if text is None:
        return ""
    s = text.strip()
    if s == "":
        return ""
    lowered = s.lower()
    if lowered == "true":
        return True
    if lowered == "false":
        return False
    if _JSON_NUMBER_RE.fullmatch(s):
        try:
            if any(ch in s for ch in ".eE"):
                return float(s)
            return int(s)
        except ValueError:
            pass
    return s


def _parse_xml_element(elem: ET.Element) -> Any:
    children = list(elem)
    text = (elem.text or "").strip()
    if children:
        result: dict[str, Any] = {f"@{k}": v for k, v in elem.attrib.items()}
        grouped: dict[str, list[Any]] = {}
        for child in children:
            grouped.setdefault(child.tag, []).append(_parse_xml_element(child))
        for tag, values in grouped.items():
            result[tag] = values[0] if len(values) == 1 else values
        if text:
            result["#text"] = _parse_xml_scalar(text)
        return result

    if elem.attrib:
        result = {f"@{k}": v for k, v in elem.attrib.items()}
        if text:
            result["#text"] = _parse_xml_scalar(text)
        return result
    return _parse_xml_scalar(elem.text)


def _parse_xml_bytes(raw: bytes) -> Any:
    root = ET.fromstring(raw)
    if root.tag == "items" and not root.attrib and not (root.text or "").strip():
        return [_parse_xml_element(child) for child in list(root)]
    parsed = _parse_xml_element(root)
    if root.tag == "root":
        return parsed
    return {root.tag: parsed}


# ------------------------------- Parse / serialize -------------------------

def _parse_data(raw: bytes, source_fmt: str, delimiter: str) -> Any:
    if source_fmt == "json":
        text = _decode_text(raw)
        return json.loads(text) if text.strip() else None
    if source_fmt == "yaml":
        return yaml.safe_load(_decode_text(raw))
    if source_fmt == "xml":
        if not raw.strip():
            raise ValueError("Nội dung XML trống.")
        return _parse_xml_bytes(raw)
    if source_fmt == "toml":
        text = _decode_text(raw)
        return tomllib.loads(text) if text.strip() else {}
    if source_fmt == "csv":
        return _parse_csv_text(_decode_text(raw), delimiter)
    if source_fmt == "xlsx":
        return _parse_xlsx_bytes(raw)
    # normalize_data_format đã chặn trường hợp này
    raise ValueError(f"Định dạng nguồn không được hỗ trợ: {source_fmt}")


def _toml_safe(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, dict):
        return {str(k): _toml_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_toml_safe(v) for v in value]
    if isinstance(value, (str, int, float, bool, datetime, date, time)):
        return value
    if isinstance(value, (set, frozenset)):
        return [_toml_safe(v) for v in value]
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return str(value)


def _toml_payload(data: Any) -> dict[str, Any]:
    safe = _toml_safe(data)
    if isinstance(safe, list):
        return {"items": safe}
    if isinstance(safe, dict):
        return safe
    return {"value": safe}


def _serialize_data(
    data: Any,
    target_fmt: str,
    pretty: bool,
    delimiter: str,
    flatten_nested: bool,
) -> bytes:
    if target_fmt == "json":
        text = json.dumps(
            _json_safe(data),
            ensure_ascii=False,
            indent=2 if pretty else None,
            default=_json_default,
        )
        return (text + "\n").encode("utf-8")

    if target_fmt == "yaml":
        text = yaml.safe_dump(
            data,
            allow_unicode=True,
            sort_keys=False,
            default_flow_style=not pretty,
            indent=2 if pretty else None,
        )
        return text.encode("utf-8")

    if target_fmt == "xml":
        return _serialize_xml(data, pretty)

    if target_fmt == "toml":
        payload = _toml_payload(data)
        try:
            text = tomli_w.dumps(payload)
        except Exception as exc:
            raise ValueError(f"Không thể ghi dữ liệu TOML: {exc}") from exc
        return text.encode("utf-8")

    if target_fmt == "csv":
        return _serialize_csv(data, delimiter, flatten_nested).encode("utf-8")

    if target_fmt == "xlsx":
        return _serialize_xlsx(data, flatten_nested)

    raise ValueError(f"Định dạng đích không được hỗ trợ: {target_fmt}")


def convert_data_text(
    content: str,
    source_format: str,
    target_format: str,
    pretty: bool = True,
    delimiter: str = ",",
    flatten_nested: bool = True,
) -> tuple[bytes, str, str]:
    """Chuyển đổi nội dung dữ liệu trong bộ nhớ.

    Trả về bộ ba ``(output_bytes, extension, mime_type)``.
    """
    source_fmt = normalize_data_format(source_format)
    target_fmt = normalize_data_format(target_format)

    if isinstance(content, (bytes, bytearray)):
        raw = bytes(content)
    elif source_fmt == "xlsx":
        # Cho phép truyền dữ liệu xlsx nhị phân đã được giải mã latin-1 dưới dạng str.
        try:
            raw = content.encode("latin-1")
        except UnicodeEncodeError:
            raw = content.encode("utf-8")
    else:
        raw = content.encode("utf-8")

    try:
        data = _parse_data(raw, source_fmt, delimiter)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(
            f"Không thể đọc dữ liệu {source_fmt.upper()}: {exc}"
        ) from exc

    try:
        output = _serialize_data(data, target_fmt, pretty, delimiter, flatten_nested)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(
            f"Không thể ghi dữ liệu {target_fmt.upper()}: {exc}"
        ) from exc

    meta = DATA_FORMATS[target_fmt]
    return output, meta["ext"], meta["mime"]


def convert_data_file(
    input_path: str,
    output_path: str,
    target_format: str,
    source_format: str | None = None,
    pretty: bool = True,
    delimiter: str = ",",
    flatten_nested: bool = True,
) -> dict:
    """Chuyển đổi một tệp dữ liệu sang định dạng đích."""
    in_path = Path(input_path)
    if not in_path.is_file():
        raise FileNotFoundError(f"Không tìm thấy tệp đầu vào: {input_path}")

    target_fmt = normalize_data_format(target_format)
    if source_format:
        source_fmt = normalize_data_format(source_format)
    else:
        suffix = in_path.suffix.lstrip(".")
        if not suffix:
            raise ValueError(
                f"Không thể xác định định dạng nguồn cho tệp '{in_path.name}' vì thiếu phần mở rộng."
            )
        source_fmt = normalize_data_format(suffix)

    raw = in_path.read_bytes()
    try:
        data = _parse_data(raw, source_fmt, delimiter)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(
            f"Không thể đọc dữ liệu {source_fmt.upper()}: {exc}"
        ) from exc

    try:
        output = _serialize_data(data, target_fmt, pretty, delimiter, flatten_nested)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(
            f"Không thể ghi dữ liệu {target_fmt.upper()}: {exc}"
        ) from exc

    out_path = Path(output_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(output)
    meta = DATA_FORMATS[target_fmt]
    return {
        "input_path": str(in_path),
        "output_path": str(out_path),
        "source_format": source_fmt,
        "target_format": target_fmt,
        "output_size": len(output),
        "size_bytes": len(output),
        "ext": meta["ext"],
        "mime": meta["mime"],
    }
