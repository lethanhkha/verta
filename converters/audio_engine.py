"""
Module converters.audio_engine:
Lớp giao tiếp với FFmpeg/FFprobe cho Audio Studio.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from typing import Optional


def find_ffmpeg() -> Optional[str]:
    """Tìm đường dẫn tới ffmpeg trong PATH."""
    return shutil.which("ffmpeg")


def find_ffprobe() -> Optional[str]:
    """Tìm đường dẫn tới ffprobe trong PATH."""
    return shutil.which("ffprobe")


def _require_tool(path: Optional[str], name: str) -> str:
    if not path:
        raise RuntimeError(
            f"Không tìm thấy {name}. Vui lòng cài đặt FFmpeg và đảm bảo {name} có trong PATH."
        )
    return path


def probe_media(input_path: Path, timeout: int = 30) -> dict:
    """Đọc thông tin media bằng ffprobe."""
    ffprobe = _require_tool(find_ffprobe(), "ffprobe")
    input_path = Path(input_path)

    if not input_path.exists():
        raise RuntimeError(f"Tệp không tồn tại: {input_path}")

    cmd = [
        ffprobe,
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(input_path),
    ]

    try:
        proc = subprocess.run(
            cmd,
            shell=False,
            capture_output=True,
            text=True,
            timeout=timeout,
            encoding="utf-8",
            errors="replace",
        )
    except subprocess.TimeoutExpired:
        raise RuntimeError("Quá thời gian phân tích tệp media bằng ffprobe.")
    except Exception as exc:
        raise RuntimeError(f"Không thể chạy ffprobe: {exc}")

    if proc.returncode != 0:
        stderr_tail = (proc.stderr or "").strip()[-300:]
        raise RuntimeError(
            "Không thể đọc thông tin media"
            + (f": {stderr_tail}" if stderr_tail else ".")
        )

    try:
        data = json.loads(proc.stdout or "{}")
    except Exception as exc:
        raise RuntimeError(f"Không thể phân tích dữ liệu ffprobe: {exc}")

    fmt = data.get("format") or {}
    streams = data.get("streams") or []

    audio_stream = next(
        (s for s in streams if s.get("codec_type") == "audio"), None
    )
    video_stream = next(
        (s for s in streams if s.get("codec_type") == "video"), None
    )

    def _to_float(value, default=0.0):
        try:
            if value is None:
                return default
            return float(value)
        except (TypeError, ValueError):
            return default

    def _to_int(value, default=0):
        try:
            if value is None:
                return default
            return int(float(value))
        except (TypeError, ValueError):
            return default

    duration = _to_float(fmt.get("duration"), 0.0)
    if duration <= 0 and audio_stream:
        duration = _to_float(audio_stream.get("duration"), 0.0)
    if duration <= 0:
        for s in streams:
            d = _to_float(s.get("duration"), 0.0)
            if d > duration:
                duration = d

    size_bytes = _to_int(fmt.get("size"), 0)
    if size_bytes <= 0 and input_path.exists():
        size_bytes = input_path.stat().st_size

    bitrate_kbps = 0
    bit_rate = fmt.get("bit_rate")
    if bit_rate is None and audio_stream:
        bit_rate = audio_stream.get("bit_rate")
    if bit_rate is not None:
        try:
            bitrate_kbps = int(round(float(bit_rate) / 1000))
        except (TypeError, ValueError):
            bitrate_kbps = 0

    sample_rate = None
    channels = None
    audio_codec = None
    if audio_stream:
        audio_codec = audio_stream.get("codec_name")
        sr = audio_stream.get("sample_rate")
        if sr is not None:
            sample_rate = _to_int(sr, 0) or None
        ch = audio_stream.get("channels")
        if ch is not None:
            channels = _to_int(ch, 0) or None

    width = 0
    height = 0
    fps = 0.0
    video_codec = None
    if video_stream:
        video_codec = video_stream.get("codec_name")
        width = _to_int(video_stream.get("width"), 0)
        height = _to_int(video_stream.get("height"), 0)
        rate_raw = video_stream.get("avg_frame_rate") or video_stream.get("r_frame_rate") or ""
        if isinstance(rate_raw, str) and "/" in rate_raw:
            num_s, den_s = rate_raw.split("/", 1)
            num = _to_float(num_s, 0.0)
            den = _to_float(den_s, 0.0)
            if den > 0 and num > 0:
                fps = round(num / den, 3)
        else:
            fps = round(_to_float(rate_raw, 0.0), 3)

    bitmap_subtitle_codecs = {"hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle", "xsub"}
    subtitle_streams = []
    sub_idx = 0
    for s in streams:
        if s.get("codec_type") == "subtitle":
            codec_name = str(s.get("codec_name") or "").lower()
            tags = s.get("tags") or {}
            subtitle_streams.append({
                "stream_index": _to_int(s.get("index"), sub_idx),
                "sub_index": sub_idx,
                "codec": codec_name,
                "language": str(tags.get("language") or "und"),
                "title": str(tags.get("title") or ""),
                "is_text": codec_name not in bitmap_subtitle_codecs,
            })
            sub_idx += 1

    return {
        "duration": round(duration, 3),
        "size_bytes": size_bytes,
        "format_name": fmt.get("format_name", ""),
        "audio_codec": audio_codec,
        "sample_rate": sample_rate,
        "channels": channels,
        "bitrate_kbps": bitrate_kbps,
        "has_audio": audio_stream is not None,
        "has_video": video_stream is not None,
        "width": width,
        "height": height,
        "fps": fps,
        "video_codec": video_codec,
        "subtitle_streams": subtitle_streams,
    }


def run_ffmpeg(args: list[str], timeout: int = 300) -> None:
    """Chạy ffmpeg với danh sách tham số, ném RuntimeError tiếng Việt khi lỗi."""
    ffmpeg = _require_tool(find_ffmpeg(), "ffmpeg")

    cmd = [ffmpeg, *args]
    try:
        proc = subprocess.run(
            cmd,
            shell=False,
            capture_output=True,
            text=True,
            timeout=timeout,
            encoding="utf-8",
            errors="replace",
        )
    except subprocess.TimeoutExpired:
        raise RuntimeError("Quá thời gian xử lý âm thanh bằng ffmpeg.")
    except Exception as exc:
        raise RuntimeError(f"Không thể chạy ffmpeg: {exc}")

    if proc.returncode != 0:
        stderr_tail = (proc.stderr or "").strip()[-500:]
        message = "Xử lý âm thanh bằng ffmpeg thất bại"
        if stderr_tail:
            message += f": {stderr_tail}"
        raise RuntimeError(message)
