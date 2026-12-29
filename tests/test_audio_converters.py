import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import pytest
from fastapi.testclient import TestClient

from converters import audio_converters, audio_engine
from web.app import app


@pytest.fixture
def work_dir(tmp_path: Path) -> Path:
    out = tmp_path / "out"
    out.mkdir(parents=True, exist_ok=True)
    return tmp_path


def _make_sine(
    path: Path,
    duration: float = 1.0,
    frequency: int = 440,
    sample_rate: int = 44100,
    channels: int = 2,
) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    audio_engine.run_ffmpeg([
        "-y",
        "-f", "lavfi",
        "-i", f"sine=frequency={frequency}:sample_rate={sample_rate}:duration={duration}",
        "-ac", str(channels),
        "-c:a", "pcm_s16le",
        str(path),
    ])
    return path


def test_normalize_audio_params():
    amr = audio_converters.normalize_audio_params("amr", 192, 44100, 2)
    assert amr["sample_rate"] == 8000
    assert amr["channels"] == 1
    assert amr["bitrate_arg"] == "12.2k"

    amr_custom = audio_converters.normalize_audio_params("AMR", 10, None, None)
    assert amr_custom["bitrate_arg"] == "10.2k"

    opus = audio_converters.normalize_audio_params("opus", 128, 44100, 2)
    assert opus["sample_rate"] == 48000
    assert opus["bitrate_arg"] == "128k"

    opus_valid = audio_converters.normalize_audio_params("opus", None, 24000, 1)
    assert opus_valid["sample_rate"] == 24000
    assert opus_valid["bitrate_arg"] == "128k"

    for fmt in ("wav", "flac", "aiff"):
        p = audio_converters.normalize_audio_params(fmt, 320, 44100, 2)
        assert p["lossless"] is True
        assert p["bitrate_kbps"] is None
        assert p["bitrate_arg"] is None

    aif = audio_converters.normalize_audio_params("aif", None, None, None)
    assert aif["format"] == "aiff"

    with pytest.raises(ValueError):
        audio_converters.normalize_audio_params("xyz", 192, None, None)


def test_convert_formats(work_dir: Path):
    src = _make_sine(work_dir / "sine.wav")
    out_dir = work_dir / "out"

    import subprocess
    ffmpeg = audio_engine.find_ffmpeg()
    encoders_out = subprocess.check_output([ffmpeg, "-hide_banner", "-encoders"], text=True, stderr=subprocess.DEVNULL)
    formats = ["mp3", "flac", "m4a", "ogg", "opus", "wav", "aiff"]
    if "libopencore_amrnb" in encoders_out:
        formats.append("amr")

    for fmt in formats:
        res = audio_converters.convert_audio(
            src, out_dir, target_format=fmt, batch_prefix="b"
        )
        assert res.success, f"{fmt} failed: {res.error}"
        out_path = Path(res.output_files[0])
        assert out_path.exists()
        assert out_path.stat().st_size > 0
        info = audio_engine.probe_media(out_path)
        assert info["has_audio"] is True
        assert res.extra_data["filename"] == out_path.name
        assert res.extra_data["size_bytes"] > 0
        assert res.extra_data["duration"] > 0
        assert res.extra_data["download_url"].startswith("/api/download/")
        assert res.extra_data["preview_url"].startswith("/api/preview/")


def test_convert_video_with_audio_and_silent_video(work_dir: Path):
    with_audio = work_dir / "with_audio.mp4"
    audio_engine.run_ffmpeg([
        "-y",
        "-f", "lavfi", "-i", "testsrc=size=160x120:rate=10:duration=1",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=1",
        "-c:v", "mpeg4", "-c:a", "aac", "-shortest",
        str(with_audio),
    ])

    res = audio_converters.convert_audio(with_audio, work_dir / "out", target_format="mp3")
    assert res.success, res.error
    assert Path(res.output_files[0]).exists()

    silent = work_dir / "silent.mp4"
    audio_engine.run_ffmpeg([
        "-y",
        "-f", "lavfi", "-i", "testsrc=size=160x120:rate=10:duration=1",
        "-c:v", "mpeg4",
        str(silent),
    ])

    res_silent = audio_converters.convert_audio(silent, work_dir / "out", target_format="mp3")
    assert res_silent.success is False
    assert "kênh âm thanh" in (res_silent.error or "")


def test_trim_audio(work_dir: Path):
    src = _make_sine(work_dir / "sine.wav")
    out_dir = work_dir / "out"

    res = audio_converters.trim_audio(src, out_dir, 0.2, 0.7, target_format="mp3", batch_prefix="t")
    assert res.success, res.error
    out_path = Path(res.output_files[0])
    assert out_path.exists()
    info = audio_engine.probe_media(out_path)
    assert info["has_audio"] is True
    assert 0.35 <= info["duration"] <= 0.75

    bad1 = audio_converters.trim_audio(src, out_dir, 0.7, 0.7)
    assert bad1.success is False
    assert bad1.error

    bad2 = audio_converters.trim_audio(src, out_dir, 1.5, 2.0)
    assert bad2.success is False
    assert bad2.error

    bad3 = audio_converters.trim_audio(src, out_dir, -0.5, 0.5)
    assert bad3.success is False


def test_merge_audios_mixed_formats(work_dir: Path):
    wav = _make_sine(work_dir / "a_16k_mono.wav", duration=1.0, sample_rate=16000, channels=1)
    mp3_src = _make_sine(work_dir / "b.wav", duration=1.0, sample_rate=44100, channels=2)
    mp3 = work_dir / "b_44k_stereo.mp3"
    audio_engine.run_ffmpeg(["-y", "-i", str(mp3_src), "-c:a", "libmp3lame", "-b:a", "192k", str(mp3)])

    res = audio_converters.merge_audios(
        [wav, mp3], work_dir / "out", target_format="mp3", batch_prefix="m"
    )
    assert res.success, res.error
    info = audio_engine.probe_media(Path(res.output_files[0]))
    assert info["has_audio"] is True
    assert 1.7 <= info["duration"] <= 2.4

    single = audio_converters.merge_audios([wav], work_dir / "out")
    assert single.success is False


def test_audio_api_endpoints(work_dir: Path):
    src = _make_sine(work_dir / "api_sine.wav")
    with TestClient(app) as client:
        r_formats = client.get("/api/audio/formats")
        assert r_formats.status_code == 200
        data = r_formats.json()
        assert data["success"] is True
        assert "mp3" in data["formats"]
        assert ".mp3" in data["audio_extensions"]
        assert ".mp4" in data["video_extensions"]
        assert data["ffmpeg_available"] is True

        with open(src, "rb") as f:
            r_probe = client.post("/api/audio/probe", files={"file": ("api_sine.wav", f, "audio/wav")})
        assert r_probe.status_code == 200
        probe_data = r_probe.json()
        assert probe_data["success"] is True
        assert probe_data["info"]["has_audio"] is True
        assert probe_data["info"]["duration"] > 0.5

        with open(src, "rb") as f:
            r_convert = client.post(
                "/api/audio/convert",
                data={"target_format": "mp3", "bitrate_kbps": "192"},
                files={"files": ("api_sine.wav", f, "audio/wav")},
            )
        assert r_convert.status_code == 200
        conv_data = r_convert.json()
        assert conv_data["success"] is True
        assert conv_data["success_count"] == 1
        assert conv_data["error_count"] == 0
        assert conv_data["has_outputs"] is True
        assert len(conv_data["results"]) == 1
        assert conv_data["results"][0]["download_url"].startswith("/api/download/")

        preview = client.get(conv_data["results"][0]["preview_url"])
        assert preview.status_code == 200
        assert "audio" in preview.headers.get("content-type", "")

        with open(src, "rb") as f:
            r_trim = client.post(
                "/api/audio/trim",
                data={"start_sec": "0.2", "end_sec": "0.7", "target_format": "mp3"},
                files={"file": ("api_sine.wav", f, "audio/wav")},
            )
        assert r_trim.status_code == 200
        trim_data = r_trim.json()
        assert trim_data["success"] is True
        assert trim_data["size_bytes"] > 0
        assert trim_data["download_url"].startswith("/api/download/")
        assert 0.3 <= trim_data["duration"] <= 0.75

        with open(src, "rb") as f1:
            with open(src, "rb") as f2:
                r_merge = client.post(
                    "/api/audio/merge",
                    data={"target_format": "mp3", "output_name": "merged_test"},
                    files=[
                        ("files", ("one.wav", f1, "audio/wav")),
                        ("files", ("two.wav", f2, "audio/wav")),
                    ],
                )
        assert r_merge.status_code == 200
        merge_data = r_merge.json()
        assert merge_data["success"] is True
        assert merge_data["input_count"] == 2
        assert merge_data["size_bytes"] > 0
        assert 1.7 <= merge_data["duration"] <= 2.4
