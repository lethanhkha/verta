import io
import sys
import zipfile
from pathlib import Path

import pytest
from PIL import Image
from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from converters import registry
from converters.webp_to_png import WebpToPngConverter
import web.app as web_app


@pytest.mark.parametrize("mode,color", [("RGB", (30, 80, 160)), ("RGBA", (30, 80, 160, 90))])
def test_conversion_preserves_pixels_and_dimensions(tmp_path, mode, color):
    source = tmp_path / "ảnh.WEBP"
    Image.new(mode, (17, 11), color).save(source, format="WEBP", lossless=True)

    result = WebpToPngConverter().convert(source, tmp_path / "output")

    assert result.success, result.error
    assert len(result.output_files) == 1
    with Image.open(source) as original, Image.open(result.output_files[0]) as output:
        assert output.format == "PNG"
        assert output.size == original.size
        assert output.mode == original.mode
        assert output.tobytes() == original.tobytes()


@pytest.mark.parametrize("kind", ["missing", "corrupt", "disguised_png", "wrong_extension"])
def test_invalid_input_returns_failure(tmp_path, kind):
    source = tmp_path / "input.webp"
    if kind == "corrupt":
        source.write_bytes(b"invalid image")
    elif kind == "disguised_png":
        Image.new("RGB", (4, 4)).save(source, format="PNG")
    elif kind == "wrong_extension":
        source = source.with_suffix(".png")
        Image.new("RGB", (4, 4)).save(source)

    result = WebpToPngConverter().convert(source, tmp_path / "output")

    assert not result.success
    assert result.error
    assert result.output_files == []
    assert not list((tmp_path / "output").glob("*.png"))


def test_animated_webp_exports_first_frame(tmp_path):
    source = tmp_path / "animated.webp"
    first = Image.new("RGBA", (8, 8), (255, 0, 0, 128))
    second = Image.new("RGBA", (8, 8), (0, 0, 255, 255))
    first.save(source, save_all=True, append_images=[second], duration=100, lossless=True)

    result = WebpToPngConverter().convert(source, tmp_path / "output")

    assert result.success, result.error
    assert "khung hình đầu tiên" in result.message
    with Image.open(source) as original, Image.open(result.output_files[0]) as output:
        assert output.n_frames == 1
        assert output.tobytes() == original.tobytes()


@pytest.mark.parametrize("mode", ["auto", "webp_to_png"])
def test_api_batch_preview_download_and_zip(tmp_path, monkeypatch, mode):
    uploads = tmp_path / "uploads"
    uploads.mkdir()
    output = tmp_path / "output"
    output.mkdir()
    monkeypatch.setattr(web_app, "UPLOADS_DIR", uploads)
    monkeypatch.setattr(web_app, "OUTPUT_DIR", output)
    monkeypatch.setattr(web_app, "batch_store", {})
    client = TestClient(web_app.app)

    assert registry.find_by_extension(".WEBP").converter_id == "webp_to_png"
    converters = client.get("/api/converters").json()["converters"]
    assert any(item["id"] == "webp_to_png" for item in converters)

    image_data = io.BytesIO()
    Image.new("RGBA", (12, 9), (0, 100, 200, 64)).save(image_data, format="WEBP", lossless=True)
    response = client.post(
        "/api/convert",
        data={"mode": mode},
        files=[("files", (name, image_data.getvalue(), "image/webp"))
               for name in ["sample.webp", "sample.WEBP"]]
        + [("files", ("broken.webp", b"invalid", "image/webp"))],
    )

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 3
    assert data["success_count"] == 2
    assert data["error_count"] == 1
    filenames = []
    for result in data["results"][:2]:
        item = result["output_files"][0]
        filenames.append(item["filename"])
        assert item["is_image"]
        preview = client.get(item["preview_url"])
        assert preview.status_code == 200
        assert preview.headers["content-type"] == "image/png"
        with Image.open(io.BytesIO(preview.content)) as image:
            assert image.format == "PNG"
            assert image.size == (12, 9)
            assert image.getpixel((0, 0)) == (0, 100, 200, 64)
        assert client.get(item["download_url"]).content == preview.content
    assert len(set(filenames)) == 2
    archive = client.get(f"/api/download-batch-zip/{data['batch_id']}")
    assert archive.status_code == 200
    with zipfile.ZipFile(io.BytesIO(archive.content)) as zipped:
        assert sorted(zipped.namelist()) == sorted(filenames)
    assert not list(uploads.iterdir())
