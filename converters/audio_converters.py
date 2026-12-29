"""
Module converters.audio_converters:
Chuyển đổi, cắt ghép và chuẩn hóa âm thanh bằng FFmpeg.
"""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path
from typing import List, Optional

from converters.audio_engine import probe_media, run_ffmpeg
from converters.base import ConversionResult


AUDIO_OUTPUT_FORMATS: dict[str, dict] = {
    "mp3": {
        "codec": "libmp3lame",
        "mime_type": "audio/mpeg",
        "ext": ".mp3",
        "lossless": False,
        "default_bitrate": 192,
    },
    "wav": {
        "codec": "pcm_s16le",
        "mime_type": "audio/wav",
        "ext": ".wav",
        "lossless": True,
        "default_bitrate": None,
    },
    "flac": {
        "codec": "flac",
        "mime_type": "audio/flac",
        "ext": ".flac",
        "lossless": True,
        "default_bitrate": None,
    },
    "aac": {
        "codec": "aac",
        "mime_type": "audio/aac",
        "ext": ".aac",
        "lossless": False,
        "default_bitrate": 192,
    },
    "m4a": {
        "codec": "aac",
        "mime_type": "audio/mp4",
        "ext": ".m4a",
        "lossless": False,
        "default_bitrate": 192,
        "movflags": ["-movflags", "+faststart"],
    },
    "ogg": {
        "codec": "libvorbis",
        "mime_type": "audio/ogg",
        "ext": ".ogg",
        "lossless": False,
        "default_bitrate": 192,
    },
    "opus": {
        "codec": "libopus",
        "mime_type": "audio/opus",
        "ext": ".opus",
        "lossless": False,
        "default_bitrate": 128,
    },
    "wma": {
        "codec": "wmav2",
        "mime_type": "audio/x-ms-wma",
        "ext": ".wma",
        "lossless": False,
        "default_bitrate": 192,
    },
    "aiff": {
        "codec": "pcm_s16be",
        "mime_type": "audio/aiff",
        "ext": ".aiff",
        "lossless": True,
        "default_bitrate": None,
    },
    "amr": {
        "codec": "libopencore_amrnb",
        "mime_type": "audio/amr",
        "ext": ".amr",
        "lossless": False,
        "default_bitrate": 12,
    },
}

SUPPORTED_AUDIO_EXTENSIONS = {
    ".mp3", ".wav", ".flac", ".aac", ".m4a", ".ogg",
    ".opus", ".wma", ".aiff", ".aif", ".amr",
}

SUPPORTED_VIDEO_EXTENSIONS = {
    ".mp4", ".mkv", ".mov", ".avi", ".webm", ".wmv", ".flv", ".m4v", ".3gp", ".ts",
}

_AMR_BITRATE_ARGS = {"4.75k", "5.15k", "5.9k", "6.7k", "7.4k", "7.95k", "10.2k", "12.2k"}
_AMR_BITRATE_MAP = {
    4: "4.75k", 5: "5.15k", 6: "5.9k", 7: "6.7k",
    8: "7.4k", 9: "7.95k", 10: "10.2k", 11: "12.2k", 12: "12.2k",
}
_OPUS_SAMPLE_RATES = {8000, 12000, 16000, 24000, 48000}


def normalize_audio_params(
    target_format: str,
    bitrate_kbps: Optional[int],
    sample_rate: Optional[int],
    channels: Optional[int],
) -> dict:
    """Chuẩn hóa tham số đầu ra cho từng định dạng âm thanh."""
    fmt = (target_format or "").strip().lower().lstrip(".")
    if fmt == "aif":
        fmt = "aiff"
    if fmt not in AUDIO_OUTPUT_FORMATS:
        supported = ", ".join(AUDIO_OUTPUT_FORMATS.keys())
        raise ValueError(
            f"Định dạng âm thanh '{target_format}' không được hỗ trợ. Hỗ trợ: {supported}."
        )

    spec = AUDIO_OUTPUT_FORMATS[fmt]
    lossless = bool(spec.get("lossless"))
    out_bitrate_kbps: Optional[int] = None
    bitrate_arg: Optional[str] = None
    out_sample_rate = sample_rate
    out_channels = channels

    if fmt == "amr":
        out_sample_rate = 8000
        out_channels = 1
        if isinstance(bitrate_kbps, str):
            raw = bitrate_kbps.strip().lower()
            if not raw.endswith("k"):
                raw += "k"
            bitrate_arg = raw if raw in _AMR_BITRATE_ARGS else "12.2k"
        elif bitrate_kbps in _AMR_BITRATE_MAP:
            bitrate_arg = _AMR_BITRATE_MAP[bitrate_kbps]
        else:
            bitrate_arg = "12.2k"
        out_bitrate_kbps = 12
    elif lossless:
        out_bitrate_kbps = None
        bitrate_arg = None
    else:
        default_br = spec.get("default_bitrate") or 192
        br = bitrate_kbps if bitrate_kbps is not None else default_br
        try:
            br = int(br)
        except (TypeError, ValueError):
            br = default_br
        br = max(32, min(512, br))
        out_bitrate_kbps = br
        bitrate_arg = f"{br}k"

    if fmt == "opus" and out_sample_rate is not None:
        if out_sample_rate not in _OPUS_SAMPLE_RATES:
            out_sample_rate = 48000

    return {
        "format": fmt,
        "codec": spec["codec"],
        "mime_type": spec["mime_type"],
        "ext": spec["ext"],
        "extension": spec["ext"],
        "lossless": lossless,
        "bitrate_kbps": out_bitrate_kbps,
        "bitrate_arg": bitrate_arg,
        "sample_rate": out_sample_rate,
        "channels": out_channels,
        "movflags": spec.get("movflags"),
    }


def _sanitize_ascii_stem(name: str) -> str:
    """Tạo stem ASCII an toàn cho tên tệp đầu ra."""
    stem = Path(name or "audio").stem
    normalized = unicodedata.normalize("NFKD", stem)
    ascii_text = normalized.encode("ascii", "ignore").decode("ascii")
    ascii_text = re.sub(r"[^A-Za-z0-9._-]+", "_", ascii_text)
    ascii_text = re.sub(r"_+", "_", ascii_text).strip("._- ")
    return ascii_text or "audio"


def _codec_args(params: dict) -> list[str]:
    args: list[str] = ["-c:a", params["codec"]]
    if params["bitrate_arg"]:
        args += ["-b:a", params["bitrate_arg"]]
    if params["sample_rate"] is not None:
        args += ["-ar", str(params["sample_rate"])]
    if params["channels"] is not None:
        args += ["-ac", str(params["channels"])]
    if params["format"] == "m4a":
        args += ["-movflags", "+faststart"]
    return args


def _build_output_path(
    output_dir: Path,
    safe_stem: str,
    ext: str,
    batch_prefix: str = "",
) -> Path:
    if batch_prefix:
        filename = f"{batch_prefix}_{safe_stem}{ext}"
    else:
        filename = f"{safe_stem}{ext}"
    return output_dir / filename


def _success_result(
    input_name: str,
    out_path: Path,
    output_dir: Path,
    mime_type: str,
    message: str,
    fallback_duration: float = 0.0,
    extra: Optional[dict] = None,
) -> ConversionResult:
    try:
        out_info = probe_media(out_path)
        duration = out_info.get("duration") or fallback_duration
    except Exception:
        duration = fallback_duration

    size_bytes = out_path.stat().st_size if out_path.exists() else 0
    rel_path = str(out_path.relative_to(output_dir)).replace("\\", "/")
    extra_data = {
        "filename": out_path.name,
        "relative_path": rel_path,
        "size_bytes": size_bytes,
        "duration": round(float(duration or 0.0), 3),
        "mime_type": mime_type,
        "download_url": f"/api/download/{rel_path}",
        "preview_url": f"/api/preview/{rel_path}",
    }
    if extra:
        extra_data.update(extra)

    return ConversionResult(
        success=True,
        input_file=input_name,
        output_files=[str(out_path)],
        message=message,
        extra_data=extra_data,
    )


def convert_audio(
    input_path: Path,
    output_dir: Path,
    target_format: str = "mp3",
    bitrate_kbps: Optional[int] = 192,
    sample_rate: Optional[int] = None,
    channels: Optional[int] = None,
    normalize_loudness: bool = False,
    strip_metadata: bool = False,
    original_filename: Optional[str] = None,
    batch_prefix: str = "",
) -> ConversionResult:
    """Chuyển đổi tệp âm thanh/video sang định dạng âm thanh khác."""
    input_path = Path(input_path)
    output_dir = Path(output_dir)
    source_name = original_filename or input_path.name

    try:
        info = probe_media(input_path)
    except Exception as exc:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=str(exc),
        )

    if not info.get("has_audio"):
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Tệp không chứa kênh âm thanh.",
        )

    try:
        params = normalize_audio_params(
            target_format, bitrate_kbps, sample_rate, channels
        )
    except ValueError as exc:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=str(exc),
        )

    output_dir.mkdir(parents=True, exist_ok=True)
    safe_stem = _sanitize_ascii_stem(source_name)
    out_path = _build_output_path(
        output_dir, safe_stem, params["ext"], batch_prefix
    )

    args: list[str] = [
        "-y",
        "-i",
        str(input_path),
        "-vn",
    ]
    if normalize_loudness:
        args += ["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"]
    args += _codec_args(params)
    if strip_metadata:
        args += ["-map_metadata", "-1"]
    args.append(str(out_path))

    try:
        run_ffmpeg(args)
    except Exception as exc:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=str(exc),
        )

    if not out_path.exists() or out_path.stat().st_size <= 0:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Không tạo được tệp âm thanh đầu ra.",
        )

    return _success_result(
        input_name=source_name,
        out_path=out_path,
        output_dir=output_dir,
        mime_type=params["mime_type"],
        message=f"Đã chuyển đổi sang {params['format'].upper()} thành công.",
        fallback_duration=info.get("duration", 0.0),
    )


def trim_audio(
    input_path: Path,
    output_dir: Path,
    start_sec: float,
    end_sec: float,
    target_format: Optional[str] = None,
    bitrate_kbps: Optional[int] = 192,
    original_filename: Optional[str] = None,
    batch_prefix: str = "",
) -> ConversionResult:
    """Cắt một đoạn âm thanh từ start_sec đến end_sec."""
    input_path = Path(input_path)
    output_dir = Path(output_dir)
    source_name = original_filename or input_path.name

    try:
        info = probe_media(input_path)
    except Exception as exc:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=str(exc),
        )

    if not info.get("has_audio"):
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Tệp không chứa kênh âm thanh.",
        )

    try:
        start_val = float(start_sec)
        end_val = float(end_sec)
    except (TypeError, ValueError):
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Thời gian cắt không hợp lệ.",
        )

    if start_val < 0:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Thời gian bắt đầu phải lớn hơn hoặc bằng 0.",
        )
    if end_val <= start_val:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Thời gian kết thúc phải lớn hơn thời gian bắt đầu.",
        )

    duration = float(info.get("duration") or 0.0)
    if duration > 0 and start_val >= duration:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Thời gian bắt đầu vượt quá thời lượng của tệp âm thanh.",
        )
    if duration > 0 and end_val > duration:
        end_val = duration
        if end_val <= start_val:
            return ConversionResult(
                success=False,
                input_file=source_name,
                error="Khoảng thời gian cắt không hợp lệ.",
            )

    fmt = target_format
    if not fmt:
        src_ext = input_path.suffix.lower().lstrip(".")
        fmt = src_ext if src_ext in AUDIO_OUTPUT_FORMATS or src_ext == "aif" else "mp3"

    try:
        params = normalize_audio_params(fmt, bitrate_kbps, None, None)
    except ValueError as exc:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=str(exc),
        )

    output_dir.mkdir(parents=True, exist_ok=True)
    safe_stem = _sanitize_ascii_stem(source_name)
    out_path = _build_output_path(
        output_dir, f"{safe_stem}_trimmed", params["ext"], batch_prefix
    )

    args: list[str] = [
        "-y",
        "-ss",
        f"{start_val:.3f}",
        "-i",
        str(input_path),
        "-t",
        f"{(end_val - start_val):.3f}",
        "-vn",
        *_codec_args(params),
        str(out_path),
    ]

    try:
        run_ffmpeg(args)
    except Exception as exc:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=str(exc),
        )

    if not out_path.exists() or out_path.stat().st_size <= 0:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Không tạo được tệp âm thanh sau khi cắt.",
        )

    return _success_result(
        input_name=source_name,
        out_path=out_path,
        output_dir=output_dir,
        mime_type=params["mime_type"],
        message="Đã cắt âm thanh thành công.",
        fallback_duration=end_val - start_val,
    )


def merge_audios(
    input_paths: List[Path],
    output_dir: Path,
    target_format: str = "mp3",
    bitrate_kbps: Optional[int] = 192,
    normalize_loudness: bool = False,
    output_name: str = "merged_audio",
    batch_prefix: str = "",
) -> ConversionResult:
    """Ghép nhiều tệp âm thanh thành một tệp duy nhất."""
    paths = [Path(p) for p in (input_paths or [])]
    output_dir = Path(output_dir)
    source_name = output_name or "merged_audio"

    if len(paths) < 2:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Cần ít nhất 2 tệp âm thanh để ghép.",
        )

    total_duration = 0.0
    for p in paths:
        try:
            info = probe_media(p)
        except Exception as exc:
            return ConversionResult(
                success=False,
                input_file=p.name,
                error=str(exc),
            )
        if not info.get("has_audio"):
            return ConversionResult(
                success=False,
                input_file=p.name,
                error=f"Tệp '{p.name}' không chứa kênh âm thanh.",
            )
        total_duration += float(info.get("duration") or 0.0)

    try:
        params = normalize_audio_params(target_format, bitrate_kbps, None, None)
    except ValueError as exc:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=str(exc),
        )

    output_dir.mkdir(parents=True, exist_ok=True)
    safe_stem = _sanitize_ascii_stem(output_name or "merged_audio")
    out_path = _build_output_path(
        output_dir, safe_stem, params["ext"], batch_prefix
    )

    filter_parts: list[str] = []
    concat_inputs: list[str] = []
    for idx in range(len(paths)):
        filter_parts.append(
            f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo[a{idx}]"
        )
        concat_inputs.append(f"[a{idx}]")

    concat_chain = "".join(concat_inputs) + f"concat=n={len(paths)}:v=0:a=1"
    if normalize_loudness:
        filter_parts.append(concat_chain + "[cat]")
        filter_parts.append(
            "[cat]loudnorm=I=-16:TP=-1.5:LRA=11[outa]"
        )
    else:
        filter_parts.append(concat_chain + "[outa]")

    filter_complex = ";".join(filter_parts)

    args: list[str] = ["-y"]
    for p in paths:
        args += ["-i", str(p)]
    args += [
        "-filter_complex",
        filter_complex,
        "-map",
        "[outa]",
        "-vn",
        *_codec_args(params),
        str(out_path),
    ]

    try:
        run_ffmpeg(args)
    except Exception as exc:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error=str(exc),
        )

    if not out_path.exists() or out_path.stat().st_size <= 0:
        return ConversionResult(
            success=False,
            input_file=source_name,
            error="Không tạo được tệp âm thanh sau khi ghép.",
        )

    return _success_result(
        input_name=source_name,
        out_path=out_path,
        output_dir=output_dir,
        mime_type=params["mime_type"],
        message="Đã ghép âm thanh thành công.",
        fallback_duration=total_duration,
        extra={"input_count": len(paths)},
    )
