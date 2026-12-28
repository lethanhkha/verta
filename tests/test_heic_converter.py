from pathlib import Path

from PIL import Image

from converters.registry import registry


def test_registry_detects_heic_and_heif():
    conv_heic = registry.find_by_extension(".heic")
    conv_heif = registry.find_by_extension(".HEIF")
    assert conv_heic is not None
    assert conv_heif is not None
    assert conv_heic.converter_id == "heic_to_png"
    assert conv_heif.converter_id == "heic_to_png"


def test_heic_to_png_conversion(tmp_path: Path):
    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
    except ImportError:
        return

    src = tmp_path / "sample.heic"
    out_dir = tmp_path / "out"
    img = Image.new("RGB", (32, 24), color=(139, 92, 246))
    img.save(src, format="HEIF")

    converter = registry.get_converter("heic_to_png")
    assert converter is not None
    result = converter.convert(src, out_dir)
    assert result.success is True
    assert len(result.output_files) == 1
    out_path = Path(result.output_files[0])
    assert out_path.is_file()
    assert out_path.suffix.lower() == ".png"
    with Image.open(out_path) as out_img:
        assert out_img.format == "PNG"
        assert out_img.size == (32, 24)
