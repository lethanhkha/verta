import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import json

import pytest
from fontTools.ttLib import TTFont
from openpyxl import load_workbook

from converters import data_converters, font_converters
from converters.data_converters import (
    DATA_FORMATS,
    convert_data_file,
    convert_data_text,
    normalize_data_format,
)
from converters.font_converters import (
    FONT_FORMATS,
    VIETNAMESE_TEST_CHARS,
    convert_font,
    inspect_font,
)


def test_data_formats_metadata_and_normalize():
    expected = {"json", "yaml", "xml", "toml", "csv", "xlsx"}
    assert set(DATA_FORMATS) == expected
    for fmt_id, meta in DATA_FORMATS.items():
        assert meta["id"] == fmt_id
        assert meta["label"]
        assert meta["ext"].startswith(".")
        assert "/" in meta["mime"]

    assert normalize_data_format("JSON") == "json"
    assert normalize_data_format(".yml") == "yaml"
    assert normalize_data_format("YAML") == "yaml"
    assert normalize_data_format(".csv") == "csv"
    assert normalize_data_format("application/json") == "json"
    assert normalize_data_format("text/csv") == "csv"
    with pytest.raises(ValueError):
        normalize_data_format("parquet")
    with pytest.raises(ValueError):
        normalize_data_format("")


def test_json_yaml_xml_toml_roundtrip_vietnamese():
    payload = {
        "ten": "Nguyễn Văn Ánh",
        "thanh_pho": "Hà Nội",
        "diem": 9.5,
        "hoat_dong": True,
        "cong_cu": ["json", "yaml", "xml"],
        "dia_chi": {"duong": "Phố Huế", "quan": "Hai Bà Trưng"},
    }
    source = json.dumps(payload, ensure_ascii=False)

    # JSON <-> YAML
    yaml_bytes, ext, mime = convert_data_text(source, "json", "yaml")
    assert ext == ".yaml"
    assert mime == DATA_FORMATS["yaml"]["mime"]
    yaml_text = yaml_bytes.decode("utf-8")
    assert "Nguyễn Văn Ánh" in yaml_text
    json_bytes, ext, mime = convert_data_text(yaml_text, "yml", "json")
    assert ext == ".json"
    assert json.loads(json_bytes.decode("utf-8")) == payload

    # JSON <-> XML
    xml_bytes, ext, mime = convert_data_text(source, "json", "xml")
    assert ext == ".xml"
    assert mime == DATA_FORMATS["xml"]["mime"]
    assert xml_bytes.startswith(b"<?xml")
    xml_text = xml_bytes.decode("utf-8")
    assert "Nguyễn Văn Ánh" in xml_text
    json_bytes, _, _ = convert_data_text(xml_text, "xml", "json")
    assert json.loads(json_bytes.decode("utf-8")) == payload

    # JSON <-> TOML
    toml_bytes, ext, mime = convert_data_text(source, "json", "toml")
    assert ext == ".toml"
    assert mime == DATA_FORMATS["toml"]["mime"]
    toml_text = toml_bytes.decode("utf-8")
    assert "Nguyễn Văn Ánh" in toml_text
    assert "diem = 9.5" in toml_text
    json_bytes, _, _ = convert_data_text(toml_text, "toml", "json")
    assert json.loads(json_bytes.decode("utf-8")) == payload


def test_toml_root_list_and_none_wrapping():
    data = [{"ten": "An", "ghi_chu": None, "con": [None, {"x": None}]}]
    toml_bytes, _, _ = convert_data_text(json.dumps(data), "json", "toml")
    toml_text = toml_bytes.decode("utf-8")
    assert "[[items]]" in toml_text
    assert "ghi_chu" in toml_text
    assert "null" not in toml_text.lower()

    json_bytes, _, _ = convert_data_text(toml_text, "toml", "json")
    parsed = json.loads(json_bytes.decode("utf-8"))
    assert parsed == {
        "items": [{"ten": "An", "ghi_chu": "", "con": ["", {"x": ""}]}]
    }


def test_csv_xlsx_flatten_nested_and_roundtrip(tmp_path: Path):
    data = [
        {
            "Họ tên": "Nguyễn Văn Ánh",
            "địa chỉ": {"thành phố": "Hà Nội", "quận": "Hai Bà Trưng"},
            "điểm": 9.5,
        },
        {
            "Họ tên": "Trần Thị Bích",
            "địa chỉ": {"thành phố": "Đà Nẵng", "quận": "Hải Châu"},
            "điểm": 8,
        },
    ]
    source = json.dumps(data, ensure_ascii=False)

    csv_bytes, ext, mime = convert_data_text(source, "json", "csv")
    assert ext == ".csv"
    assert mime == "text/csv"
    csv_text = csv_bytes.decode("utf-8")
    assert "Họ tên,địa chỉ.thành phố,địa chỉ.quận,điểm" in csv_text
    assert "Nguyễn Văn Ánh,Hà Nội,Hai Bà Trưng,9.5" in csv_text

    parsed_csv = json.loads(
        convert_data_text(csv_text, "csv", "json")[0].decode("utf-8")
    )
    assert parsed_csv[0]["địa chỉ.thành phố"] == "Hà Nội"
    assert parsed_csv[1]["Họ tên"] == "Trần Thị Bích"

    # flatten_nested=False keeps nested values as JSON strings in one column.
    flat_off_csv, _, _ = convert_data_text(
        source, "json", "csv", flatten_nested=False
    )
    parsed_off = json.loads(
        convert_data_text(flat_off_csv, "csv", "json")[0].decode("utf-8")
    )
    assert "địa chỉ" in parsed_off[0]
    assert "địa chỉ.thành phố" not in parsed_off[0]
    assert json.loads(parsed_off[0]["địa chỉ"])["thành phố"] == "Hà Nội"

    # CSV <-> XLSX with Vietnamese UTF-8.
    xlsx_bytes, ext, mime = convert_data_text(csv_text, "csv", "xlsx")
    assert ext == ".xlsx"
    assert mime == DATA_FORMATS["xlsx"]["mime"]
    assert xlsx_bytes[:2] == b"PK"

    xlsx_path = tmp_path / "danhba.xlsx"
    xlsx_path.write_bytes(xlsx_bytes)
    wb = load_workbook(xlsx_path, read_only=True, data_only=True)
    try:
        ws = wb.worksheets[0]
        rows = list(ws.iter_rows(values_only=True))
    finally:
        wb.close()
    assert rows[0][0] == "Họ tên"
    assert "địa chỉ.thành phố" in rows[0]
    assert rows[1][0] == "Nguyễn Văn Ánh"
    assert rows[1][1] == "Hà Nội"

    json_from_xlsx = tmp_path / "tu_xlsx.json"
    convert_data_file(str(xlsx_path), str(json_from_xlsx), "json")
    loaded = json.loads(json_from_xlsx.read_text(encoding="utf-8"))
    assert loaded[1] == {
        "Họ tên": "Trần Thị Bích",
        "địa chỉ.thành phố": "Đà Nẵng",
        "địa chỉ.quận": "Hải Châu",
        "điểm": "8",
    }

    # Nested JSON -> XLSX directly from file.
    nested_json = tmp_path / "nested.json"
    nested_json.write_text(source, encoding="utf-8")
    nested_xlsx = tmp_path / "nested.xlsx"
    res = convert_data_file(str(nested_json), str(nested_xlsx), "xlsx")
    assert res["target_format"] == "xlsx"
    assert res["output_size"] == nested_xlsx.stat().st_size > 0
    assert res["output_path"] == str(nested_xlsx)


def test_data_file_conversion_all_pairs(tmp_path: Path):
    base_data = [
        {"ten": "Nguyễn Văn Ánh", "tuoi": 30, "thanh_pho": "Hà Nội"},
        {"ten": "Trần Thị Bích", "tuoi": 25, "thanh_pho": "Đà Nẵng"},
    ]
    base_json = tmp_path / "base.json"
    base_json.write_text(json.dumps(base_data, ensure_ascii=False), encoding="utf-8")

    source_files = {"json": base_json}
    for fmt in ("yaml", "xml", "toml", "csv", "xlsx"):
        out = tmp_path / f"base{DATA_FORMATS[fmt]['ext']}"
        res = convert_data_file(str(base_json), str(out), fmt)
        assert out.exists() and out.stat().st_size > 0
        assert res["target_format"] == fmt
        assert res["output_size"] == out.stat().st_size
        source_files[fmt] = out

    # Every supported format converts to every other supported format.
    for src_fmt, src_path in source_files.items():
        for dst_fmt in DATA_FORMATS:
            out_path = tmp_path / f"{src_fmt}_to_{dst_fmt}{DATA_FORMATS[dst_fmt]['ext']}"
            res = convert_data_file(str(src_path), str(out_path), dst_fmt)
            assert res["source_format"] == src_fmt
            assert res["target_format"] == dst_fmt
            assert res["mime"] == DATA_FORMATS[dst_fmt]["mime"]
            assert out_path.exists() and out_path.stat().st_size > 0
            if dst_fmt == "json":
                parsed = json.loads(out_path.read_text(encoding="utf-8"))
                assert parsed is not None

    # Explicit source_format overrides the file extension when needed.
    temp_txt = tmp_path / "data_without_ext"
    temp_txt.write_text(base_json.read_text(encoding="utf-8"), encoding="utf-8")
    out_yaml = tmp_path / "from_txt.yaml"
    res = convert_data_file(
        str(temp_txt), str(out_yaml), "yaml", source_format="json"
    )
    assert res["source_format"] == "json"
    assert "Nguyễn Văn Ánh" in out_yaml.read_text(encoding="utf-8")


def test_vietnamese_utf8_paste_and_convert():
    csv_paste = (
        "Họ tên,Thành phố,Ghi chú\n"
        "Nguyễn Văn Ánh,Hà Nội,Ăn sáng phở bò\n"
        "Lê Thị Ơn,Đà Nẵng,Đi biển Cửa Đại\n"
    )
    for target in ("json", "yaml", "xml", "toml", "csv", "xlsx"):
        out_bytes, ext, mime = convert_data_text(csv_paste, "csv", target)
        assert ext == DATA_FORMATS[target]["ext"]
        assert mime == DATA_FORMATS[target]["mime"]
        assert out_bytes
        if target != "xlsx":
            text = out_bytes.decode("utf-8")
            assert "Nguyễn Văn Ánh" in text or "Lê Thị Ơn" in text
        else:
            assert out_bytes[:2] == b"PK"

    json_bytes, _, _ = convert_data_text(csv_paste, "csv", "json", pretty=True)
    json_text = json_bytes.decode("utf-8")
    assert "\\u" not in json_text  # ensure_ascii=False
    rows = json.loads(json_text)
    assert rows[0]["Họ tên"] == "Nguyễn Văn Ánh"
    assert rows[1]["Ghi chú"] == "Đi biển Cửa Đại"

    # JSON with Vietnamese -> text formats stay UTF-8 readable.
    source = json.dumps(rows, ensure_ascii=False)
    for target in ("yaml", "xml", "toml", "csv"):
        text = convert_data_text(source, "json", target)[0].decode("utf-8")
        assert "Nguyễn Văn Ánh" in text
        assert "Lê Thị Ơn" in text

    # CSV with semicolon delimiter.
    semi_csv = "ten;thanh_pho\nNguyễn Văn Ánh;Hà Nội\n"
    parsed = json.loads(
        convert_data_text(semi_csv, "csv", "json", delimiter=";")[0].decode("utf-8")
    )
    assert parsed == [{"ten": "Nguyễn Văn Ánh", "thanh_pho": "Hà Nội"}]


def test_data_converters_errors(tmp_path: Path):
    with pytest.raises(ValueError):
        convert_data_text("{}", "json", "parquet")
    with pytest.raises(ValueError):
        convert_data_text("a,b\n1,2\n", "csv", "json", delimiter=";;")
    with pytest.raises(ValueError):
        convert_data_text("a,b\n1,2\n", "csv", "json", delimiter='"')
    with pytest.raises(ValueError):
        convert_data_text("{khong phai json", "json", "yaml")
    with pytest.raises(FileNotFoundError):
        convert_data_file(
            str(tmp_path / "missing.json"), str(tmp_path / "out.yaml"), "yaml"
        )


# ---------------------------------------------------------------------------
# Font tests
# ---------------------------------------------------------------------------

def _build_minimal_ttf(path: Path, chars: str) -> Path:
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.ttGlyphPen import TTGlyphPen

    ordered_chars = "".join(dict.fromkeys(chars))
    glyph_order = [".notdef"]
    cmap = {}
    for ch in ordered_chars:
        glyph_name = f"uni{ord(ch):04X}"
        if glyph_name not in glyph_order:
            glyph_order.append(glyph_name)
        cmap[ord(ch)] = glyph_name

    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(glyph_order)
    fb.setupCharacterMap(cmap)

    glyphs = {}
    metrics = {}
    for glyph_name in glyph_order:
        pen = TTGlyphPen(None)
        if glyph_name == ".notdef":
            glyphs[glyph_name] = pen.glyph()
            metrics[glyph_name] = (500, 0)
            continue
        pen.moveTo((100, 0))
        pen.lineTo((100, 700))
        pen.lineTo((600, 700))
        pen.lineTo((600, 0))
        pen.closePath()
        glyphs[glyph_name] = pen.glyph()
        metrics[glyph_name] = (650, 100)

    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable(
        {
            "familyName": "Verta Test",
            "styleName": "Regular",
            "fullName": "Verta Test Regular",
            "psName": "VertaTest-Regular",
            "version": "Version 1.000",
        }
    )
    fb.setupOS2(
        sTypoAscender=800,
        sTypoDescender=-200,
        usWinAscent=800,
        usWinDescent=200,
    )
    fb.setupPost()
    fb.save(str(path))
    return path


def test_font_formats_metadata():
    assert set(FONT_FORMATS) == {"ttf", "otf", "woff", "woff2"}
    for fmt_id, meta in FONT_FORMATS.items():
        assert meta["id"] == fmt_id
        assert meta["label"]
        assert meta["ext"].startswith(".")
        assert meta["mime"].startswith("font/")


def test_inspect_font_and_validate_metadata(tmp_path: Path):
    ascii_font_path = _build_minimal_ttf(tmp_path / "ascii.ttf", "ABCabc")
    ascii_info = inspect_font(str(ascii_font_path))
    assert ascii_info["family"] == "Verta Test"
    assert ascii_info["subfamily"] == "Regular"
    assert ascii_info["full_name"] == "Verta Test Regular"
    assert "1.000" in ascii_info["version"]
    assert ascii_info["glyph_count"] == 7
    assert ascii_info["units_per_em"] == 1000
    assert ascii_info["has_vietnamese"] is False

    vi_font_path = _build_minimal_ttf(
        tmp_path / "vietnamese.ttf",
        "ABCabc " + VIETNAMESE_TEST_CHARS,
    )
    vi_info = inspect_font(str(vi_font_path))
    assert vi_info["has_vietnamese"] is True
    assert vi_info["glyph_count"] == 1 + len(set("ABCabc " + VIETNAMESE_TEST_CHARS))


def test_font_conversions_ttf_woff_woff2(tmp_path: Path):
    src = _build_minimal_ttf(
        tmp_path / "VertaTest-Regular.ttf",
        "ABCabc " + VIETNAMESE_TEST_CHARS,
    )
    src_info = inspect_font(str(src))
    assert src_info["has_vietnamese"] is True
    assert src_info["family"] == "Verta Test"

    # TTF -> WOFF2
    woff2_path = tmp_path / "VertaTest.woff2"
    res_woff2 = convert_font(str(src), str(woff2_path), "WOFF2")
    assert woff2_path.exists() and woff2_path.stat().st_size > 0
    assert res_woff2["target_format"] == "woff2"
    assert res_woff2["output_size"] == woff2_path.stat().st_size
    assert res_woff2["family"] == "Verta Test"
    assert res_woff2["metadata"]["has_vietnamese"] is True
    assert res_woff2["metadata"]["units_per_em"] == 1000

    css = res_woff2["css_snippet"]
    assert "@font-face" in css
    assert 'font-family: "Verta Test"' in css
    assert 'url("VertaTest.woff2")' in css
    assert 'format("woff2")' in css
    assert "font-display: swap" in css

    with TTFont(str(woff2_path)) as wf:
        assert wf.flavor == "woff2"
        assert "glyf" in wf

    # WOFF2 -> TTF
    roundtrip_ttf = tmp_path / "roundtrip.ttf"
    res_ttf = convert_font(str(woff2_path), str(roundtrip_ttf), "ttf")
    assert roundtrip_ttf.exists() and roundtrip_ttf.stat().st_size > 0
    assert res_ttf["source_format"] == "woff2"
    assert res_ttf["target_format"] == "ttf"
    assert res_ttf["family"] == "Verta Test"
    assert res_ttf["has_vietnamese"] is True
    assert res_ttf["metadata"] == inspect_font(str(roundtrip_ttf))
    assert 'format("truetype")' in res_ttf["css_snippet"]
    with TTFont(str(roundtrip_ttf)) as tf:
        assert getattr(tf, "flavor", None) is None
        assert tf["head"].unitsPerEm == 1000
        assert tf["maxp"].numGlyphs == src_info["glyph_count"]

    # TTF -> WOFF -> WOFF2 -> TTF
    woff_path = tmp_path / "VertaTest.woff"
    res_woff = convert_font(str(src), str(woff_path), ".woff")
    assert res_woff["target_format"] == "woff"
    assert 'format("woff")' in res_woff["css_snippet"]
    with TTFont(str(woff_path)) as wf:
        assert wf.flavor == "woff"

    woff2_from_woff = tmp_path / "from_woff.woff2"
    res_woff_to_woff2 = convert_font(str(woff_path), str(woff2_from_woff), "woff2")
    assert res_woff_to_woff2["source_format"] == "woff"
    assert woff2_from_woff.stat().st_size > 0

    ttf_from_woff = tmp_path / "from_woff.ttf"
    res_woff_to_ttf = convert_font(str(woff_path), str(ttf_from_woff), "ttf")
    assert res_woff_to_ttf["target_format"] == "ttf"
    assert inspect_font(str(ttf_from_woff))["family"] == "Verta Test"


def test_font_mismatch_and_errors(tmp_path: Path):
    src_ttf = _build_minimal_ttf(tmp_path / "glyf.ttf", "ABC")

    with pytest.raises(ValueError) as exc_info:
        convert_font(str(src_ttf), str(tmp_path / "out.otf"), "otf")
    message = str(exc_info.value)
    assert "glyf" in message
    assert "CFF" in message
    assert "Không thể" in message
    assert not (tmp_path / "out.otf").exists()

    with pytest.raises(ValueError):
        convert_font(str(src_ttf), str(tmp_path / "out.bad"), "eot")
    with pytest.raises(FileNotFoundError):
        inspect_font(str(tmp_path / "missing.ttf"))
    with pytest.raises(FileNotFoundError):
        convert_font(
            str(tmp_path / "missing.ttf"), str(tmp_path / "out.woff"), "woff"
        )


def test_data_and_fonts_api_endpoints(tmp_path: Path):
    from fastapi.testclient import TestClient
    from web.app import app

    from converters.font_converters import VIETNAMESE_TEST_CHARS

    font_path = _build_minimal_ttf(tmp_path / "api_font.ttf", chars="ABCabc" + VIETNAMESE_TEST_CHARS)
    with TestClient(app) as client:
        # Data formats
        r = client.get("/api/data/formats")
        assert r.status_code == 200
        ids = {item["id"] for item in r.json()["formats"]}
        assert {"json", "yaml", "xml", "toml", "csv", "xlsx"}.issubset(ids)

        # Data paste & convert
        r = client.post(
            "/api/data/convert",
            data={
                "text_content": '{"ten": "Verta", "ghi_chu": "Xin chào"}',
                "source_format": "json",
                "target_format": "yaml",
                "pretty": "true",
            },
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["success"] is True
        assert "Xin chào" in (body["preview_text"] or "")
        assert body["download_url"].startswith("/api/download/")

        # Data file upload JSON -> CSV
        r = client.post(
            "/api/data/convert",
            files={"file": ("sample.json", b'[{"a":1,"b":{"c":2}}]', "application/json")},
            data={"target_format": "csv", "flatten_nested": "true"},
        )
        assert r.status_code == 200, r.text
        assert "b.c" in (r.json()["preview_text"] or "")

        # Font formats
        r = client.get("/api/fonts/formats")
        assert r.status_code == 200
        font_ids = {item["id"] for item in r.json()["formats"]}
        assert font_ids == {"ttf", "otf", "woff", "woff2"}

        # Font inspect
        font_bytes = font_path.read_bytes()
        r = client.post(
            "/api/fonts/inspect",
            files={"file": ("api_font.ttf", font_bytes, "font/ttf")},
        )
        assert r.status_code == 200, r.text
        info = r.json()
        assert info["success"] is True
        assert info["has_vietnamese"] is True

        # Font convert TTF -> WOFF2
        r = client.post(
            "/api/fonts/convert",
            files={"file": ("api_font.ttf", font_bytes, "font/ttf")},
            data={"target_format": "woff2"},
        )
        assert r.status_code == 200, r.text
        conv = r.json()
        assert conv["success"] is True
        assert "@font-face" in conv["css_snippet"]
        assert conv["filename"].endswith(".woff2")
