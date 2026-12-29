import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import pytest
from fastapi.testclient import TestClient

from converters import audio_engine, video_converters
from web.app import app


def _make_sample_video(path: Path, duration: float = 2.0, size: str = "320x240") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    audio_engine.run_ffmpeg([
        "-y",
        "-f", "lavfi", "-i", f"testsrc=size={size}:rate=15:duration={duration}",
        "-f", "lavfi", "-i", f"sine=frequency=440:sample_rate=44100:duration={duration}",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-shortest",
        str(path),
    ])
    return path


def _make_video_with_subtitle(work_dir: Path) -> Path:
    base = _make_sample_video(work_dir / "base.mp4", duration=2.0)
    srt = work_dir / "sample.srt"
    srt.write_text(
        "1\n00:00:00,000 --> 00:00:01,500\nXin chao Verta\n",
        encoding="utf-8",
    )
    out = work_dir / "with_sub.mkv"
    audio_engine.run_ffmpeg([
        "-y",
        "-i", str(base),
        "-i", str(srt),
        "-map", "0:v", "-map", "0:a", "-map", "1:s",
        "-c:v", "copy", "-c:a", "copy", "-c:s", "srt",
        "-metadata:s:s:0", "language=vie",
        "-metadata:s:s:0", "title=Vietnamese",
        str(out),
    ])
    return out


def test_normalize_video_params():
    webm = video_converters.normalize_video_params("webm", vcodec="h264", duration=10.0)
    assert webm["vcodec"] == "libvpx-vp9"
    assert webm["acodec"] == "libopus"

    target = video_converters.normalize_video_params("mp4", target_mb=2.0, duration=10.0, has_audio=True)
    assert target["video_bitrate_kbps"] is not None
    assert target["video_bitrate_kbps"] > 80
    assert target["crf"] is None

    with pytest.raises(ValueError):
        video_converters.normalize_video_params("mp4", target_mb=0.05, duration=60.0, has_audio=True)

    with pytest.raises(ValueError):
        video_converters.normalize_video_params("unknown_fmt")


def test_probe_and_convert_video(tmp_path: Path):
    src = _make_sample_video(tmp_path / "sample.mp4", duration=2.0, size="320x240")
    out_dir = tmp_path / "out"

    info = audio_engine.probe_media(src)
    assert info["has_video"] is True
    assert info["has_audio"] is True
    assert info["width"] == 320
    assert info["height"] == 240
    assert info["fps"] > 0

    for fmt in ("mp4", "mkv"):
        res = video_converters.convert_video(src, out_dir, target_format=fmt, resolution_height=180, batch_prefix="t")
        assert res.success, f"{fmt} failed: {res.error}"
        out_path = Path(res.output_files[0])
        assert out_path.exists() and out_path.stat().st_size > 0
        out_info = audio_engine.probe_media(out_path)
        assert out_info["has_video"] is True
        assert out_info["height"] == 180

    res_target = video_converters.convert_video(src, out_dir, target_format="mp4", target_mb=0.5, batch_prefix="mb")
    assert res_target.success, res_target.error
    assert Path(res_target.output_files[0]).exists()


def test_video_to_gif_and_webp(tmp_path: Path):
    src = _make_sample_video(tmp_path / "sample.mp4", duration=1.5)
    out_dir = tmp_path / "out"

    gif_res = video_converters.video_to_gif_or_webp(src, out_dir, output_format="gif", fps=10, width=240, end_sec=1.0)
    assert gif_res.success, gif_res.error
    assert Path(gif_res.output_files[0]).stat().st_size > 0

    webp_res = video_converters.video_to_gif_or_webp(src, out_dir, output_format="webp", fps=10, width=240, end_sec=1.0)
    assert webp_res.success, webp_res.error
    assert Path(webp_res.output_files[0]).stat().st_size > 0


def test_trim_video(tmp_path: Path):
    src = _make_sample_video(tmp_path / "sample.mp4", duration=2.0)
    out_dir = tmp_path / "out"

    r_fast = video_converters.trim_video(src, out_dir, 0.2, 1.2, fast_copy=True, batch_prefix="f")
    assert r_fast.success, r_fast.error
    assert Path(r_fast.output_files[0]).exists()

    r_re = video_converters.trim_video(src, out_dir, 0.2, 1.2, fast_copy=False, batch_prefix="r")
    assert r_re.success, r_re.error
    assert Path(r_re.output_files[0]).exists()

    assert video_converters.trim_video(src, out_dir, 1.5, 1.0).success is False
    assert video_converters.trim_video(src, out_dir, 5.0, 6.0).success is False


def test_extract_subtitle(tmp_path: Path):
    with_sub = _make_video_with_subtitle(tmp_path)
    out_dir = tmp_path / "out"

    info = audio_engine.probe_media(with_sub)
    assert len(info["subtitle_streams"]) == 1
    assert info["subtitle_streams"][0]["is_text"] is True
    assert info["subtitle_streams"][0]["language"] == "vie"

    r_srt = video_converters.extract_subtitle(with_sub, out_dir, sub_index=0, target_format="srt", batch_prefix="s")
    assert r_srt.success, r_srt.error
    assert "Xin chao Verta" in Path(r_srt.output_files[0]).read_text(encoding="utf-8")

    r_vtt = video_converters.extract_subtitle(with_sub, out_dir, sub_index=0, target_format="vtt", batch_prefix="v")
    assert r_vtt.success, r_vtt.error
    assert "WEBVTT" in Path(r_vtt.output_files[0]).read_text(encoding="utf-8")

    no_sub = _make_sample_video(tmp_path / "no_sub.mp4", duration=1.0)
    r_none = video_converters.extract_subtitle(no_sub, out_dir)
    assert r_none.success is False
    assert "phụ đề" in (r_none.error or "")


def test_video_api_endpoints(tmp_path: Path):
    with_sub = _make_video_with_subtitle(tmp_path)

    with TestClient(app) as client:
        r_fmt = client.get("/api/video/formats")
        assert r_fmt.status_code == 200
        d_fmt = r_fmt.json()
        assert d_fmt["success"] is True
        assert d_fmt["ffmpeg_available"] is True
        assert len(d_fmt["formats"]) == 10

        with open(with_sub, "rb") as f:
            r_probe = client.post("/api/video/probe", files={"file": ("with_sub.mkv", f, "video/x-matroska")})
        assert r_probe.status_code == 200
        assert r_probe.json()["info"]["has_video"] is True

        with open(with_sub, "rb") as f:
            r_conv = client.post(
                "/api/video/convert",
                data={"target_format": "mp4", "resolution_height": "180"},
                files={"file": ("with_sub.mkv", f, "video/x-matroska")},
            )
        assert r_conv.status_code == 200
        assert r_conv.json()["success"] is True

        with open(with_sub, "rb") as f:
            r_gif = client.post(
                "/api/video/to-gif",
                data={"output_format": "gif", "fps": "10", "width": "240", "end_sec": "1.0"},
                files={"file": ("with_sub.mkv", f, "video/x-matroska")},
            )
        assert r_gif.status_code == 200
        assert r_gif.json()["success"] is True

        with open(with_sub, "rb") as f:
            r_trim = client.post(
                "/api/video/trim",
                data={"start_sec": "0.1", "end_sec": "1.0", "fast_copy": "true"},
                files={"file": ("with_sub.mkv", f, "video/x-matroska")},
            )
        assert r_trim.status_code == 200
        assert r_trim.json()["success"] is True

        with open(with_sub, "rb") as f:
            r_sub = client.post(
                "/api/video/extract-subtitles",
                data={"sub_index": "0", "target_format": "srt"},
                files={"file": ("with_sub.mkv", f, "video/x-matroska")},
            )
        assert r_sub.status_code == 200
        assert r_sub.json()["success"] is True
