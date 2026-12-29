"""
Module converters.video_converters:
Chuyển đổi video đa định dạng, nén theo CRF/Target MB, Video -> GIF/Animated WebP,
cắt video (Trim) và trích xuất phụ đề (SRT/VTT/ASS) bằng FFmpeg.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Dict, List, Optional, Set

from converters.audio_engine import find_ffmpeg, probe_media, run_ffmpeg
from converters.base import ConversionResult

SUPPORTED_VIDEO_EXTENSIONS: Set[str] = {
    ".mp4",
    ".mkv",
    ".mov",
    ".avi",
    ".webm",
    ".wmv",
    ".flv",
    ".m4v",
    ".3gp",
    ".ts",
}

SUBTITLE_OUTPUT_FORMATS: Dict[str, str] = {
    "srt": "text/plain; charset=utf-8",
    "vtt": "text/vtt; charset=utf-8",
    "ass": "text/plain; charset=utf-8",
}

VIDEO_OUTPUT_FORMATS: Dict[str, Dict] = {
    "mp4": {
        "mime_type": "video/mp4",
        "ext": ".mp4",
        "default_vcodec": "libx264",
        "default_acodec": "aac",
        "allowed_vcodecs": ["auto", "h264", "h265", "vp9", "av1"],
        "movflags": ["-movflags", "+faststart"],
    },
    "mkv": {
        "mime_type": "video/x-matroska",
        "ext": ".mkv",
        "default_vcodec": "libx264",
        "default_acodec": "aac",
        "allowed_vcodecs": ["auto", "h264", "h265", "vp9", "av1"],
        "movflags": [],
    },
    "mov": {
        "mime_type": "video/quicktime",
        "ext": ".mov",
        "default_vcodec": "libx264",
        "default_acodec": "aac",
        "allowed_vcodecs": ["auto", "h264", "h265"],
        "movflags": ["-movflags", "+faststart"],
    },
    "avi": {
        "mime_type": "video/x-msvideo",
        "ext": ".avi",
        "default_vcodec": "libx264",
        "default_acodec": "libmp3lame",
        "allowed_vcodecs": ["auto", "h264"],
        "movflags": [],
    },
    "webm": {
        "mime_type": "video/webm",
        "ext": ".webm",
        "default_vcodec": "libvpx-vp9",
        "default_acodec": "libopus",
        "allowed_vcodecs": ["auto", "vp9", "av1"],
        "movflags": [],
    },
    "wmv": {
        "mime_type": "video/x-ms-wmv",
        "ext": ".wmv",
        "default_vcodec": "wmv2",
        "default_acodec": "wmav2",
        "allowed_vcodecs": ["auto"],
        "movflags": [],
    },
    "flv": {
        "mime_type": "video/x-flv",
        "ext": ".flv",
        "default_vcodec": "libx264",
        "default_acodec": "aac",
        "allowed_vcodecs": ["auto", "h264"],
        "movflags": [],
    },
    "m4v": {
        "mime_type": "video/mp4",
        "ext": ".m4v",
        "default_vcodec": "libx264",
        "default_acodec": "aac",
        "allowed_vcodecs": ["auto", "h264", "h265"],
        "movflags": ["-movflags", "+faststart"],
    },
    "3gp": {
        "mime_type": "video/3gpp",
        "ext": ".3gp",
        "default_vcodec": "libx264",
        "default_acodec": "aac",
        "allowed_vcodecs": ["auto", "h264"],
        "movflags": [],
    },
    "ts": {
        "mime_type": "video/mp2t",
        "ext": ".ts",
        "default_vcodec": "libx264",
        "default_acodec": "aac",
        "allowed_vcodecs": ["auto", "h264", "h265"],
        "movflags": [],
    },
}

_CODEC_ALIAS_MAP: Dict[str, str] = {
    "h264": "libx264",
    "h265": "libx265",
    "hevc": "libx265",
    "vp9": "libvpx-vp9",
    "av1": "libsvtav1",
}

_EVEN_DIM_CODECS = {"libx264", "libx265", "libvpx-vp9", "libsvtav1"}
_CACHED_ENCODERS: Optional[Set[str]] = None


def list_available_encoders() -> Set[str]:
    """Liệt kê (có cache) các encoder có sẵn trong ffmpeg."""
    global _CACHED_ENCODERS
    if _CACHED_ENCODERS is not None:
        return _CACHED_ENCODERS
    ffmpeg = find_ffmpeg()
    if not ffmpeg:
        _CACHED_ENCODERS = set()
        return _CACHED_ENCODERS
    try:
        out = subprocess.check_output(
            [ffmpeg, "-hide_banner", "-encoders"],
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=15,
        )
        encoders: Set[str] = set()
        for line in out.splitlines():
            parts = line.strip().split()
            if len(parts) >= 2 and len(parts[0]) == 6:
                encoders.add(parts[1])
        _CACHED_ENCODERS = encoders
    except Exception:
        _CACHED_ENCODERS = set()
    return _CACHED_ENCODERS


def _sanitize_stem(filename: str) -> str:
    stem = Path(filename).stem
    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("._-")
    return stem[:60] or "video"


def _build_output_name(original_filename: str, ext: str, batch_prefix: str = "", suffix: str = "") -> str:
    stem = _sanitize_stem(original_filename)
    parts = [p for p in (batch_prefix, stem, suffix) if p]
    return f"{'_'.join(parts)}{ext}"


def normalize_video_params(
    target_format: str,
    vcodec: str = "auto",
    resolution_height: Optional[int] = None,
    fps: Optional[int] = None,
    crf: Optional[int] = 23,
    target_mb: Optional[float] = None,
    mute_audio: bool = False,
    duration: float = 0.0,
    has_audio: bool = True,
) -> dict:
    """Chuẩn hóa tham số chuyển đổi video và đảm bảo tương thích container <-> codec."""
    fmt = (target_format or "mp4").strip().lower().lstrip(".")
    if fmt not in VIDEO_OUTPUT_FORMATS:
        raise ValueError(f"Định dạng video không được hỗ trợ: {target_format}")

    spec = VIDEO_OUTPUT_FORMATS[fmt]
    avail = list_available_encoders()

    req_codec = (vcodec or "auto").strip().lower()
    chosen_vcodec = spec["default_vcodec"]
    chosen_acodec = spec["default_acodec"]

    if fmt == "webm":
        if req_codec == "av1" and "libsvtav1" in avail:
            chosen_vcodec = "libsvtav1"
        else:
            chosen_vcodec = "libvpx-vp9"
        chosen_acodec = "libopus"
    elif fmt == "wmv":
        chosen_vcodec = "wmv2"
        chosen_acodec = "wmav2"
    elif fmt in {"flv", "3gp"}:
        chosen_vcodec = "libx264" if (not avail or "libx264" in avail) else "mpeg4"
        chosen_acodec = "aac"
    elif fmt == "avi":
        chosen_vcodec = "libx264" if (not avail or "libx264" in avail) else "mpeg4"
        chosen_acodec = "libmp3lame"
    else:
        if req_codec != "auto" and req_codec in _CODEC_ALIAS_MAP:
            candidate = _CODEC_ALIAS_MAP[req_codec]
            if not avail or candidate in avail:
                chosen_vcodec = candidate
            else:
                chosen_vcodec = "libx264" if "libx264" in avail else spec["default_vcodec"]

    norm_height: Optional[int] = None
    if resolution_height is not None and int(resolution_height) > 0:
        norm_height = max(144, min(4320, int(resolution_height)))

    norm_fps: Optional[int] = None
    if fps is not None and int(fps) > 0:
        norm_fps = max(5, min(120, int(fps)))

    norm_crf: Optional[int] = 23 if crf is None else max(14, min(40, int(crf)))

    video_bitrate_kbps: Optional[int] = None
    audio_bitrate_kbps: Optional[int] = None
    if target_mb is not None and float(target_mb) > 0:
        if duration <= 0:
            raise ValueError("Không thể nén theo dung lượng mục tiêu vì chưa xác định được thời lượng video.")
        total_kbps = (float(target_mb) * 8192.0) / float(duration)
        if mute_audio or not has_audio:
            a_kbps = 0
        else:
            a_kbps = 64 if total_kbps < 500 else 128
        v_kbps = int(total_kbps - a_kbps)
        if v_kbps < 80:
            raise ValueError("Dung lượng mục tiêu quá nhỏ so với thời lượng video.")
        video_bitrate_kbps = v_kbps
        audio_bitrate_kbps = a_kbps or None
        norm_crf = None
    elif not mute_audio and has_audio:
        audio_bitrate_kbps = 128

    return {
        "format": fmt,
        "ext": spec["ext"],
        "mime_type": spec["mime_type"],
        "vcodec": chosen_vcodec,
        "acodec": chosen_acodec,
        "movflags": list(spec["movflags"]),
        "resolution_height": norm_height,
        "fps": norm_fps,
        "crf": norm_crf,
        "target_mb": float(target_mb) if target_mb else None,
        "video_bitrate_kbps": video_bitrate_kbps,
        "audio_bitrate_kbps": audio_bitrate_kbps,
        "mute_audio": bool(mute_audio),
    }


def _file_extra(out_path: Path, mime_type: str, info: dict) -> dict:
    rel_name = out_path.name
    return {
        "filename": rel_name,
        "relative_path": rel_name,
        "size_bytes": out_path.stat().st_size if out_path.exists() else 0,
        "duration": info.get("duration", 0.0),
        "width": info.get("width", 0),
        "height": info.get("height", 0),
        "mime_type": mime_type,
        "download_url": f"/api/download/{rel_name}",
        "preview_url": f"/api/preview/{rel_name}",
    }


def convert_video(
    input_path: Path,
    output_dir: Path,
    target_format: str = "mp4",
    vcodec: str = "auto",
    resolution_height: Optional[int] = None,
    fps: Optional[int] = None,
    crf: Optional[int] = 23,
    target_mb: Optional[float] = None,
    mute_audio: bool = False,
    original_filename: Optional[str] = None,
    batch_prefix: str = "",
) -> ConversionResult:
    """Chuyển đổi và nén video sang định dạng đích."""
    input_path = Path(input_path)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    display_name = original_filename or input_path.name

    try:
        info = probe_media(input_path)
    except RuntimeError as exc:
        return ConversionResult(success=False, input_file=display_name, error=str(exc))

    if not info.get("has_video"):
        return ConversionResult(
            success=False,
            input_file=display_name,
            error="Tệp không chứa kênh video.",
        )

    try:
        params = normalize_video_params(
            target_format=target_format,
            vcodec=vcodec,
            resolution_height=resolution_height,
            fps=fps,
            crf=crf,
            target_mb=target_mb,
            mute_audio=mute_audio,
            duration=float(info.get("duration") or 0.0),
            has_audio=bool(info.get("has_audio")),
        )
    except ValueError as exc:
        return ConversionResult(success=False, input_file=display_name, error=str(exc))

    out_name = _build_output_name(display_name, params["ext"], batch_prefix=batch_prefix)
    out_path = output_dir / out_name

    vf_parts: List[str] = []
    if params["resolution_height"]:
        vf_parts.append(f"scale=-2:{params['resolution_height']}")
    elif params["vcodec"] in _EVEN_DIM_CODECS:
        vf_parts.append("pad=ceil(iw/2)*2:ceil(ih/2)*2")
    if params["fps"]:
        vf_parts.append(f"fps={params['fps']}")

    args: List[str] = ["-y", "-i", str(input_path)]
    if vf_parts:
        args.extend(["-vf", ",".join(vf_parts)])

    args.extend(["-c:v", params["vcodec"]])
    if params["vcodec"] in {"libx264", "libx265"}:
        args.extend(["-preset", "veryfast", "-pix_fmt", "yuv420p"])
    elif params["vcodec"] == "libvpx-vp9":
        args.extend(["-deadline", "realtime", "-cpu-used", "4"])

    if params["video_bitrate_kbps"]:
        vb = params["video_bitrate_kbps"]
        args.extend(["-b:v", f"{vb}k", "-maxrate", f"{int(vb * 1.2)}k", "-bufsize", f"{vb * 2}k"])
    elif params["crf"] is not None:
        if params["vcodec"] == "libvpx-vp9":
            args.extend(["-crf", str(params["crf"]), "-b:v", "0"])
        elif params["vcodec"] in {"libx264", "libx265", "libsvtav1"}:
            args.extend(["-crf", str(params["crf"])])

    if params["mute_audio"] or not info.get("has_audio"):
        args.append("-an")
    else:
        args.extend(["-c:a", params["acodec"]])
        if params["audio_bitrate_kbps"]:
            args.extend(["-b:a", f"{params['audio_bitrate_kbps']}k"])

    if params["movflags"]:
        args.extend(params["movflags"])

    args.append(str(out_path))

    try:
        run_ffmpeg(args, timeout=600)
        out_info = probe_media(out_path)
    except RuntimeError as exc:
        return ConversionResult(success=False, input_file=display_name, error=str(exc))

    return ConversionResult(
        success=True,
        input_file=display_name,
        output_files=[str(out_path)],
        message=f"Đã chuyển đổi sang {params['format'].upper()} thành công.",
        extra_data=_file_extra(out_path, params["mime_type"], out_info),
    )


def video_to_gif_or_webp(
    input_path: Path,
    output_dir: Path,
    output_format: str = "gif",
    fps: int = 12,
    width: int = 480,
    start_sec: float = 0.0,
    end_sec: Optional[float] = None,
    quality: int = 75,
    original_filename: Optional[str] = None,
    batch_prefix: str = "",
) -> ConversionResult:
    """Chuyển đổi video sang ảnh GIF chất lượng cao (palettegen) hoặc Animated WebP."""
    input_path = Path(input_path)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    display_name = original_filename or input_path.name

    fmt = (output_format or "gif").strip().lower().lstrip(".")
    if fmt not in {"gif", "webp"}:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Định dạng ảnh động không hỗ trợ: {output_format}",
        )

    if start_sec < 0:
        return ConversionResult(success=False, input_file=display_name, error="Thời điểm bắt đầu không hợp lệ.")
    if end_sec is not None and end_sec <= start_sec:
        return ConversionResult(success=False, input_file=display_name, error="Thời điểm kết thúc phải lớn hơn bắt đầu.")

    try:
        info = probe_media(input_path)
    except RuntimeError as exc:
        return ConversionResult(success=False, input_file=display_name, error=str(exc))

    if not info.get("has_video"):
        return ConversionResult(success=False, input_file=display_name, error="Tệp không chứa kênh video.")

    safe_fps = max(1, min(30, int(fps or 12)))
    safe_width = max(120, min(1280, int(width or 480)))
    safe_quality = max(10, min(100, int(quality or 75)))

    out_name = _build_output_name(display_name, f".{fmt}", batch_prefix=batch_prefix)
    out_path = output_dir / out_name

    args: List[str] = ["-y"]
    if start_sec > 0:
        args.extend(["-ss", f"{start_sec:.3f}"])
    if end_sec is not None:
        args.extend(["-to", f"{end_sec:.3f}"])
    args.extend(["-i", str(input_path)])

    if fmt == "gif":
        filter_complex = (
            f"[0:v]fps={safe_fps},scale={safe_width}:-1:flags=lanczos,split[s0][s1];"
            "[s0]palettegen=stats_mode=diff[p];"
            "[s1][p]paletteuse=dither=bayer:bayer_scale=5"
        )
        args.extend(["-filter_complex", filter_complex, "-loop", "0", str(out_path)])
        mime = "image/gif"
    else:
        vf = f"fps={safe_fps},scale={safe_width}:-1:flags=lanczos"
        args.extend([
            "-vf", vf,
            "-c:v", "libwebp",
            "-loop", "0",
            "-q:v", str(safe_quality),
            "-an",
            str(out_path),
        ])
        mime = "image/webp"

    try:
        run_ffmpeg(args, timeout=300)
    except RuntimeError as exc:
        return ConversionResult(success=False, input_file=display_name, error=str(exc))

    duration = float(info.get("duration") or 0.0)
    if end_sec is not None:
        duration = round(max(0.0, end_sec - start_sec), 3)
    elif start_sec > 0:
        duration = round(max(0.0, duration - start_sec), 3)

    extra = _file_extra(out_path, mime, {"duration": duration, "width": safe_width, "height": 0})
    return ConversionResult(
        success=True,
        input_file=display_name,
        output_files=[str(out_path)],
        message=f"Đã xuất {fmt.upper()} thành công.",
        extra_data=extra,
    )


def trim_video(
    input_path: Path,
    output_dir: Path,
    start_sec: float,
    end_sec: float,
    fast_copy: bool = True,
    target_format: Optional[str] = None,
    original_filename: Optional[str] = None,
    batch_prefix: str = "",
) -> ConversionResult:
    """Cắt đoạn video theo thời gian (siêu tốc -c copy hoặc chính xác re-encode)."""
    input_path = Path(input_path)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    display_name = original_filename or input_path.name

    if start_sec < 0:
        return ConversionResult(success=False, input_file=display_name, error="Thời điểm bắt đầu phải >= 0.")
    if end_sec <= start_sec:
        return ConversionResult(success=False, input_file=display_name, error="Thời điểm kết thúc phải lớn hơn thời điểm bắt đầu.")

    try:
        info = probe_media(input_path)
    except RuntimeError as exc:
        return ConversionResult(success=False, input_file=display_name, error=str(exc))

    if not info.get("has_video"):
        return ConversionResult(success=False, input_file=display_name, error="Tệp không chứa kênh video.")

    duration = float(info.get("duration") or 0.0)
    if duration > 0 and start_sec >= duration:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Thời điểm bắt đầu ({start_sec:.2f}s) vượt quá thời lượng video ({duration:.2f}s).",
        )

    fmt = (target_format or Path(display_name).suffix.lstrip(".") or "mp4").strip().lower()
    if fmt not in VIDEO_OUTPUT_FORMATS:
        fmt = "mp4"
    spec = VIDEO_OUTPUT_FORMATS[fmt]

    out_name = _build_output_name(display_name, spec["ext"], batch_prefix=batch_prefix, suffix="trim")
    out_path = output_dir / out_name

    args: List[str] = ["-y", "-ss", f"{start_sec:.3f}", "-to", f"{end_sec:.3f}", "-i", str(input_path)]
    if fast_copy:
        args.extend(["-c", "copy", "-avoid_negative_ts", "make_zero", str(out_path)])
    else:
        args.extend(["-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p"])
        if info.get("has_audio"):
            args.extend(["-c:a", "aac", "-b:a", "128k"])
        else:
            args.append("-an")
        if spec["movflags"]:
            args.extend(spec["movflags"])
        args.append(str(out_path))

    try:
        run_ffmpeg(args, timeout=300)
        out_info = probe_media(out_path)
    except RuntimeError as exc:
        return ConversionResult(success=False, input_file=display_name, error=str(exc))

    return ConversionResult(
        success=True,
        input_file=display_name,
        output_files=[str(out_path)],
        message="Đã cắt video thành công.",
        extra_data=_file_extra(out_path, spec["mime_type"], out_info),
    )


def extract_subtitle(
    input_path: Path,
    output_dir: Path,
    sub_index: int = 0,
    target_format: str = "srt",
    original_filename: Optional[str] = None,
    batch_prefix: str = "",
) -> ConversionResult:
    """Trích xuất track phụ đề văn bản (SRT, VTT, ASS) từ tệp video."""
    input_path = Path(input_path)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    display_name = original_filename or input_path.name

    fmt = (target_format or "srt").strip().lower().lstrip(".")
    if fmt not in SUBTITLE_OUTPUT_FORMATS:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Định dạng phụ đề không được hỗ trợ: {target_format}",
        )

    try:
        info = probe_media(input_path)
    except RuntimeError as exc:
        return ConversionResult(success=False, input_file=display_name, error=str(exc))

    sub_streams = info.get("subtitle_streams") or []
    if not sub_streams:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error="Tệp video không chứa track phụ đề nào.",
        )

    chosen = next((s for s in sub_streams if int(s.get("sub_index", -1)) == int(sub_index)), None)
    if chosen is None:
        return ConversionResult(
            success=False,
            input_file=display_name,
            error=f"Không tìm thấy track phụ đề số {sub_index}.",
        )

    if not chosen.get("is_text", True):
        return ConversionResult(
            success=False,
            input_file=display_name,
            error="Track phụ đề dạng ảnh (bitmap) không thể chuyển sang văn bản.",
        )

    out_name = _build_output_name(display_name, f".{fmt}", batch_prefix=batch_prefix, suffix=f"sub{sub_index}")
    out_path = output_dir / out_name

    try:
        run_ffmpeg(["-y", "-i", str(input_path), "-map", f"0:s:{sub_index}", str(out_path)], timeout=120)
    except RuntimeError as exc:
        return ConversionResult(success=False, input_file=display_name, error=str(exc))

    extra = {
        "filename": out_path.name,
        "relative_path": out_path.name,
        "size_bytes": out_path.stat().st_size if out_path.exists() else 0,
        "mime_type": SUBTITLE_OUTPUT_FORMATS[fmt],
        "language": chosen.get("language", "und"),
        "title": chosen.get("title", ""),
        "download_url": f"/api/download/{out_path.name}",
        "preview_url": f"/api/preview/{out_path.name}",
    }
    return ConversionResult(
        success=True,
        input_file=display_name,
        output_files=[str(out_path)],
        message=f"Đã trích xuất phụ đề {fmt.upper()} thành công.",
        extra_data=extra,
    )
