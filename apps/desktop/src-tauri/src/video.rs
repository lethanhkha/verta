use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use tauri_plugin_dialog::DialogExt;

use crate::audio::{new_command, resolve_binary, TempWorkDir};

fn require_binary(name: &str) -> Result<PathBuf, String> {
    resolve_binary(name)
        .map(|(p, _)| p)
        .ok_or_else(|| format!("Không tìm thấy {name}. Vui lòng cài đặt hoặc dùng bản Verta Desktop có nhúng FFmpeg."))
}

fn sanitize_stem(filename: &str) -> String {
    let raw = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("video");
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c| c == '_' || c == '-' || c == '.');
    if trimmed.is_empty() {
        "video".to_string()
    } else {
        trimmed.chars().take(60).collect()
    }
}

fn safe_ext(filename: &str, fallback: &str) -> String {
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.trim().to_ascii_lowercase())
        .unwrap_or_default();
    if ext.is_empty() || !ext.chars().all(|c| c.is_ascii_alphanumeric()) {
        fallback.to_string()
    } else {
        ext
    }
}

fn normalize_video_format(fmt: &str) -> Result<String, String> {
    let n = fmt.trim().trim_start_matches('.').to_ascii_lowercase();
    match n.as_str() {
        "mp4" | "mkv" | "mov" | "avi" | "webm" | "wmv" | "flv" | "m4v" | "3gp" | "ts" => Ok(n),
        _ => Err(format!("Định dạng video không được hỗ trợ: {fmt}")),
    }
}

fn mime_for_video(fmt: &str) -> &'static str {
    match fmt {
        "mp4" | "m4v" => "video/mp4",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "avi" => "video/x-msvideo",
        "webm" => "video/webm",
        "wmv" => "video/x-ms-wmv",
        "flv" => "video/x-flv",
        "3gp" => "video/3gpp",
        "ts" => "video/mp2t",
        _ => "application/octet-stream",
    }
}

fn resolve_video_codecs(target_fmt: &str, vcodec: &str) -> (&'static str, &'static str) {
    let req = vcodec.trim().to_ascii_lowercase();
    match target_fmt {
        "webm" => ("libvpx-vp9", "libopus"),
        "wmv" => ("wmv2", "wmav2"),
        "flv" | "3gp" => ("libx264", "aac"),
        "avi" => ("libx264", "libmp3lame"),
        _ => {
            let vc = match req.as_str() {
                "h265" | "hevc" => "libx265",
                "vp9" => "libvpx-vp9",
                "av1" => "libsvtav1",
                _ => "libx264",
            };
            (vc, "aac")
        }
    }
}

fn compute_target_video_bitrate_kbps(
    target_mb: f64,
    duration: f64,
    has_audio: bool,
    mute_audio: bool,
) -> Result<(u32, u32), String> {
    if duration <= 0.0 {
        return Err("Không thể nén theo dung lượng mục tiêu vì chưa xác định được thời lượng video.".to_string());
    }
    let total_kbps = (target_mb * 8192.0) / duration;
    let audio_kbps: f64 = if mute_audio || !has_audio {
        0.0
    } else if total_kbps < 500.0 {
        64.0
    } else {
        128.0
    };
    let video_kbps = (total_kbps - audio_kbps).floor();
    if video_kbps < 80.0 {
        return Err("Dung lượng mục tiêu quá nhỏ so với thời lượng video.".to_string());
    }
    Ok((video_kbps as u32, audio_kbps as u32))
}

fn build_gif_filter(fps: u32, width: u32) -> String {
    let safe_fps = fps.clamp(1, 30);
    let safe_width = width.clamp(120, 1280);
    format!(
        "[0:v]fps={safe_fps},scale={safe_width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5"
    )
}

fn parse_fps_str(raw: &str) -> f64 {
    if let Some((num_s, den_s)) = raw.split_once('/') {
        let num = num_s.parse::<f64>().unwrap_or(0.0);
        let den = den_s.parse::<f64>().unwrap_or(0.0);
        if den > 0.0 && num > 0.0 {
            return (num / den * 1000.0).round() / 1000.0;
        }
    }
    (raw.parse::<f64>().unwrap_or(0.0) * 1000.0).round() / 1000.0
}

fn run_ffmpeg(args: &[String]) -> Result<(), String> {
    let ffmpeg = require_binary("ffmpeg")?;
    let output = new_command(&ffmpeg)
        .args(args)
        .output()
        .map_err(|e| format!("Không thể chạy ffmpeg: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let tail: String = stderr
            .chars()
            .rev()
            .take(400)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        return Err(format!("Xử lý video bằng ffmpeg thất bại: {}", tail.trim()));
    }
    Ok(())
}

fn run_ffprobe_video(input: &Path) -> Result<Value, String> {
    let ffprobe = require_binary("ffprobe")?;
    let output = new_command(&ffprobe)
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            &input.to_string_lossy(),
        ])
        .output()
        .map_err(|e| format!("Không thể chạy ffprobe: {e}"))?;
    if !output.status.success() {
        return Err("Không thể đọc thông tin tệp video bằng ffprobe.".to_string());
    }
    let data: Value =
        serde_json::from_slice(&output.stdout).map_err(|e| format!("Lỗi phân tích dữ liệu ffprobe: {e}"))?;

    let fmt = data.get("format").cloned().unwrap_or(Value::Null);
    let streams = data
        .get("streams")
        .and_then(|s| s.as_array())
        .cloned()
        .unwrap_or_default();

    let video_stream = streams.iter().find(|s| s.get("codec_type").and_then(|v| v.as_str()) == Some("video"));
    let audio_stream = streams.iter().find(|s| s.get("codec_type").and_then(|v| v.as_str()) == Some("audio"));

    let duration = fmt
        .get("duration")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .or_else(|| {
            video_stream
                .and_then(|s| s.get("duration"))
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<f64>().ok())
        })
        .unwrap_or(0.0);

    let size_bytes = fmt
        .get("size")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or_else(|| fs::metadata(input).map(|m| m.len()).unwrap_or(0));

    let width = video_stream.and_then(|s| s.get("width")).and_then(|v| v.as_u64()).unwrap_or(0);
    let height = video_stream.and_then(|s| s.get("height")).and_then(|v| v.as_u64()).unwrap_or(0);
    let video_codec = video_stream
        .and_then(|s| s.get("codec_name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let audio_codec = audio_stream
        .and_then(|s| s.get("codec_name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let fps_str = video_stream
        .and_then(|s| s.get("avg_frame_rate").or_else(|| s.get("r_frame_rate")))
        .and_then(|v| v.as_str())
        .unwrap_or("0");
    let fps = parse_fps_str(fps_str);

    let bitmap_codecs = ["hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle", "xsub"];
    let mut subtitle_streams: Vec<Value> = Vec::new();
    let mut sub_idx: u64 = 0;
    for s in &streams {
        if s.get("codec_type").and_then(|v| v.as_str()) == Some("subtitle") {
            let codec = s
                .get("codec_name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let tags = s.get("tags");
            let language = tags
                .and_then(|t| t.get("language"))
                .and_then(|v| v.as_str())
                .unwrap_or("und");
            let title = tags
                .and_then(|t| t.get("title"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let is_text = !bitmap_codecs.contains(&codec.as_str());
            subtitle_streams.push(json!({
                "stream_index": s.get("index").and_then(|v| v.as_u64()).unwrap_or(sub_idx),
                "sub_index": sub_idx,
                "codec": codec,
                "language": language,
                "title": title,
                "is_text": is_text,
            }));
            sub_idx += 1;
        }
    }

    Ok(json!({
        "duration": (duration * 1000.0).round() / 1000.0,
        "size_bytes": size_bytes,
        "format_name": fmt.get("format_name").and_then(|v| v.as_str()).unwrap_or(""),
        "has_video": video_stream.is_some(),
        "has_audio": audio_stream.is_some(),
        "video_codec": video_codec,
        "audio_codec": audio_codec,
        "width": width,
        "height": height,
        "fps": fps,
        "subtitle_streams": subtitle_streams,
    }))
}

#[tauri::command]
pub async fn pick_video_file_native(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter(
                "Video files",
                &["mp4", "mkv", "mov", "avi", "webm", "wmv", "flv", "m4v", "3gp", "ts"],
            )
            .blocking_pick_file();
        Ok(picked.map(|p| p.to_string()))
    })
    .await
    .map_err(|e| format!("Lỗi mở hộp thoại chọn tệp: {e}"))?
}

#[tauri::command]
pub async fn pick_save_path_native(
    app: tauri::AppHandle,
    default_name: String,
    extension: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ext_clean = extension.trim().trim_start_matches('.').to_ascii_lowercase();
        let mut builder = app.dialog().file().set_file_name(&default_name);
        if !ext_clean.is_empty() {
            builder = builder.add_filter(&ext_clean.to_ascii_uppercase(), &[ext_clean.as_str()]);
        }
        let picked = builder.blocking_save_file();
        Ok(picked.map(|p| p.to_string()))
    })
    .await
    .map_err(|e| format!("Lỗi mở hộp thoại lưu tệp: {e}"))?
}

#[tauri::command]
pub fn probe_video_path_native(input_path: String) -> Result<Value, String> {
    let p = PathBuf::from(&input_path);
    if !p.is_file() {
        return Err("Tệp video không tồn tại.".to_string());
    }
    run_ffprobe_video(&p)
}

#[tauri::command]
pub fn probe_video_bytes_native(input_base64: String, filename: String) -> Result<Value, String> {
    let work = TempWorkDir::new()?;
    let ext = safe_ext(&filename, "mp4");
    let input = work.path().join(format!("input.{ext}"));
    let bytes = BASE64
        .decode(input_base64.trim())
        .map_err(|e| format!("Dữ liệu tệp không hợp lệ: {e}"))?;
    fs::write(&input, bytes).map_err(|e| format!("Không thể ghi tệp tạm: {e}"))?;
    run_ffprobe_video(&input)
}

#[allow(clippy::too_many_arguments)]
fn do_convert_video(
    input: &Path,
    output: &Path,
    target_format: &str,
    vcodec: &str,
    resolution_height: Option<u32>,
    fps: Option<u32>,
    crf: Option<u32>,
    target_mb: Option<f64>,
    mute_audio: bool,
) -> Result<Value, String> {
    let info = run_ffprobe_video(input)?;
    if !info.get("has_video").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Err("Tệp không chứa kênh video.".to_string());
    }
    let has_audio = info.get("has_audio").and_then(|v| v.as_bool()).unwrap_or(false);
    let duration = info.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);

    let fmt = normalize_video_format(target_format)?;
    let (vc, ac) = resolve_video_codecs(&fmt, vcodec);

    let mut vf_parts: Vec<String> = Vec::new();
    if let Some(h) = resolution_height.filter(|&v| v > 0) {
        let clamped = h.clamp(144, 4320);
        vf_parts.push(format!("scale=-2:{clamped}"));
    } else if matches!(vc, "libx264" | "libx265" | "libvpx-vp9" | "libsvtav1") {
        vf_parts.push("pad=ceil(iw/2)*2:ceil(ih/2)*2".to_string());
    }
    if let Some(f) = fps.filter(|&v| v > 0) {
        vf_parts.push(format!("fps={}", f.clamp(5, 120)));
    }

    let mut args: Vec<String> = vec!["-y".into(), "-i".into(), input.to_string_lossy().into_owned()];
    if !vf_parts.is_empty() {
        args.push("-vf".into());
        args.push(vf_parts.join(","));
    }
    args.push("-c:v".into());
    args.push(vc.into());
    if matches!(vc, "libx264" | "libx265") {
        args.extend(["-preset".into(), "veryfast".into(), "-pix_fmt".into(), "yuv420p".into()]);
    } else if vc == "libvpx-vp9" {
        args.extend(["-deadline".into(), "realtime".into(), "-cpu-used".into(), "4".into()]);
    }

    let mut audio_kbps: u32 = 128;
    if let Some(mb) = target_mb.filter(|&v| v > 0.0) {
        let (v_kbps, a_kbps) = compute_target_video_bitrate_kbps(mb, duration, has_audio, mute_audio)?;
        audio_kbps = a_kbps;
        args.extend([
            "-b:v".into(),
            format!("{v_kbps}k"),
            "-maxrate".into(),
            format!("{}k", (v_kbps as f64 * 1.2) as u32),
            "-bufsize".into(),
            format!("{}k", v_kbps * 2),
        ]);
    } else {
        let crf_val = crf.unwrap_or(23).clamp(14, 40);
        if vc == "libvpx-vp9" {
            args.extend(["-crf".into(), crf_val.to_string(), "-b:v".into(), "0".into()]);
        } else if matches!(vc, "libx264" | "libx265" | "libsvtav1") {
            args.extend(["-crf".into(), crf_val.to_string()]);
        }
    }

    if mute_audio || !has_audio {
        args.push("-an".into());
    } else {
        args.extend(["-c:a".into(), ac.into(), "-b:a".into(), format!("{audio_kbps}k")]);
    }

    if matches!(fmt.as_str(), "mp4" | "mov" | "m4v") {
        args.extend(["-movflags".into(), "+faststart".into()]);
    }
    args.push(output.to_string_lossy().into_owned());

    run_ffmpeg(&args)?;
    let out_size = fs::metadata(output).map(|m| m.len()).unwrap_or(0);
    let out_info = run_ffprobe_video(output).unwrap_or_else(|_| json!({"duration": duration}));

    Ok(json!({
        "output_path": output.to_string_lossy(),
        "filename": output.file_name().and_then(|s| s.to_str()).unwrap_or("output"),
        "mime_type": mime_for_video(&fmt),
        "output_size": out_size,
        "duration": out_info.get("duration").and_then(|v| v.as_f64()).unwrap_or(duration),
        "engine": "ffmpeg-native"
    }))
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn convert_video_path_native(
    input_path: String,
    output_path: String,
    target_format: String,
    vcodec: Option<String>,
    resolution_height: Option<u32>,
    fps: Option<u32>,
    crf: Option<u32>,
    target_mb: Option<f64>,
    mute_audio: Option<bool>,
) -> Result<Value, String> {
    do_convert_video(
        Path::new(&input_path),
        Path::new(&output_path),
        &target_format,
        vcodec.as_deref().unwrap_or("auto"),
        resolution_height,
        fps,
        crf,
        target_mb,
        mute_audio.unwrap_or(false),
    )
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn convert_video_bytes_native(
    input_base64: String,
    filename: String,
    target_format: String,
    vcodec: Option<String>,
    resolution_height: Option<u32>,
    fps: Option<u32>,
    crf: Option<u32>,
    target_mb: Option<f64>,
    mute_audio: Option<bool>,
) -> Result<Value, String> {
    let work = TempWorkDir::new()?;
    let in_ext = safe_ext(&filename, "mp4");
    let fmt = normalize_video_format(&target_format)?;
    let input = work.path().join(format!("input.{in_ext}"));
    let out_name = format!("{}.{fmt}", sanitize_stem(&filename));
    let output = work.path().join(&out_name);
    let bytes = BASE64
        .decode(input_base64.trim())
        .map_err(|e| format!("Dữ liệu tệp không hợp lệ: {e}"))?;
    fs::write(&input, bytes).map_err(|e| format!("Không thể ghi tệp tạm: {e}"))?;

    let mut meta = do_convert_video(
        &input,
        &output,
        &fmt,
        vcodec.as_deref().unwrap_or("auto"),
        resolution_height,
        fps,
        crf,
        target_mb,
        mute_audio.unwrap_or(false),
    )?;
    let out_bytes = fs::read(&output).map_err(|e| format!("Không thể đọc tệp kết quả: {e}"))?;
    meta["bytes_base64"] = Value::String(BASE64.encode(out_bytes));
    Ok(meta)
}

#[allow(clippy::too_many_arguments)]
fn do_video_to_gif(
    input: &Path,
    output: &Path,
    output_format: &str,
    fps: u32,
    width: u32,
    start_sec: f64,
    end_sec: Option<f64>,
    quality: u32,
) -> Result<Value, String> {
    let fmt = output_format.trim().trim_start_matches('.').to_ascii_lowercase();
    if fmt != "gif" && fmt != "webp" {
        return Err(format!("Định dạng ảnh động không hỗ trợ: {output_format}"));
    }
    if start_sec < 0.0 {
        return Err("Thời điểm bắt đầu phải >= 0.".to_string());
    }
    if let Some(end) = end_sec {
        if end <= start_sec {
            return Err("Thời điểm kết thúc phải lớn hơn thời điểm bắt đầu.".to_string());
        }
    }
    let mut args: Vec<String> = vec!["-y".into()];
    if start_sec > 0.0 {
        args.extend(["-ss".into(), format!("{start_sec:.3}")]);
    }
    if let Some(end) = end_sec {
        args.extend(["-to".into(), format!("{end:.3}")]);
    }
    args.extend(["-i".into(), input.to_string_lossy().into_owned()]);

    let mime = if fmt == "gif" {
        args.extend([
            "-filter_complex".into(),
            build_gif_filter(fps, width),
            "-loop".into(),
            "0".into(),
            output.to_string_lossy().into_owned(),
        ]);
        "image/gif"
    } else {
        let vf = format!("fps={},scale={}:-1:flags=lanczos", fps.clamp(1, 30), width.clamp(120, 1280));
        args.extend([
            "-vf".into(),
            vf,
            "-c:v".into(),
            "libwebp".into(),
            "-loop".into(),
            "0".into(),
            "-q:v".into(),
            quality.clamp(10, 100).to_string(),
            "-an".into(),
            output.to_string_lossy().into_owned(),
        ]);
        "image/webp"
    };

    run_ffmpeg(&args)?;
    let out_size = fs::metadata(output).map(|m| m.len()).unwrap_or(0);
    Ok(json!({
        "output_path": output.to_string_lossy(),
        "filename": output.file_name().and_then(|s| s.to_str()).unwrap_or("output"),
        "mime_type": mime,
        "output_size": out_size,
        "engine": "ffmpeg-native"
    }))
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn video_to_gif_path_native(
    input_path: String,
    output_path: String,
    output_format: String,
    fps: Option<u32>,
    width: Option<u32>,
    start_sec: Option<f64>,
    end_sec: Option<f64>,
    quality: Option<u32>,
) -> Result<Value, String> {
    do_video_to_gif(
        Path::new(&input_path),
        Path::new(&output_path),
        &output_format,
        fps.unwrap_or(12),
        width.unwrap_or(480),
        start_sec.unwrap_or(0.0),
        end_sec,
        quality.unwrap_or(75),
    )
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn video_to_gif_bytes_native(
    input_base64: String,
    filename: String,
    output_format: String,
    fps: Option<u32>,
    width: Option<u32>,
    start_sec: Option<f64>,
    end_sec: Option<f64>,
    quality: Option<u32>,
) -> Result<Value, String> {
    let work = TempWorkDir::new()?;
    let in_ext = safe_ext(&filename, "mp4");
    let fmt = output_format.trim().trim_start_matches('.').to_ascii_lowercase();
    let input = work.path().join(format!("input.{in_ext}"));
    let out_name = format!("{}.{fmt}", sanitize_stem(&filename));
    let output = work.path().join(&out_name);
    let bytes = BASE64
        .decode(input_base64.trim())
        .map_err(|e| format!("Dữ liệu tệp không hợp lệ: {e}"))?;
    fs::write(&input, bytes).map_err(|e| format!("Không thể ghi tệp tạm: {e}"))?;

    let mut meta = do_video_to_gif(
        &input,
        &output,
        &fmt,
        fps.unwrap_or(12),
        width.unwrap_or(480),
        start_sec.unwrap_or(0.0),
        end_sec,
        quality.unwrap_or(75),
    )?;
    let out_bytes = fs::read(&output).map_err(|e| format!("Không thể đọc tệp kết quả: {e}"))?;
    meta["bytes_base64"] = Value::String(BASE64.encode(out_bytes));
    Ok(meta)
}

fn do_trim_video(
    input: &Path,
    output: &Path,
    start_sec: f64,
    end_sec: f64,
    fast_copy: bool,
    target_format: &str,
) -> Result<Value, String> {
    if start_sec < 0.0 {
        return Err("Thời điểm bắt đầu phải >= 0.".to_string());
    }
    if end_sec <= start_sec {
        return Err("Thời điểm kết thúc phải lớn hơn thời điểm bắt đầu.".to_string());
    }
    let info = run_ffprobe_video(input)?;
    let has_audio = info.get("has_audio").and_then(|v| v.as_bool()).unwrap_or(false);
    let duration = info.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);
    if duration > 0.0 && start_sec >= duration {
        return Err(format!("Thời điểm bắt đầu ({start_sec:.2}s) vượt quá thời lượng video ({duration:.2}s)."));
    }

    let fmt = normalize_video_format(target_format)?;
    let mut args: Vec<String> = vec![
        "-y".into(),
        "-ss".into(),
        format!("{start_sec:.3}"),
        "-to".into(),
        format!("{end_sec:.3}"),
        "-i".into(),
        input.to_string_lossy().into_owned(),
    ];
    if fast_copy {
        args.extend(["-c".into(), "copy".into(), "-avoid_negative_ts".into(), "make_zero".into()]);
    } else {
        args.extend([
            "-vf".into(),
            "pad=ceil(iw/2)*2:ceil(ih/2)*2".into(),
            "-c:v".into(),
            "libx264".into(),
            "-preset".into(),
            "veryfast".into(),
            "-crf".into(),
            "22".into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
        ]);
        if has_audio {
            args.extend(["-c:a".into(), "aac".into(), "-b:a".into(), "128k".into()]);
        } else {
            args.push("-an".into());
        }
        if matches!(fmt.as_str(), "mp4" | "mov" | "m4v") {
            args.extend(["-movflags".into(), "+faststart".into()]);
        }
    }
    args.push(output.to_string_lossy().into_owned());

    run_ffmpeg(&args)?;
    let out_size = fs::metadata(output).map(|m| m.len()).unwrap_or(0);
    let out_info = run_ffprobe_video(output).unwrap_or_else(|_| json!({"duration": (end_sec - start_sec).max(0.0)}));
    Ok(json!({
        "output_path": output.to_string_lossy(),
        "filename": output.file_name().and_then(|s| s.to_str()).unwrap_or("trim"),
        "mime_type": mime_for_video(&fmt),
        "output_size": out_size,
        "duration": out_info.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0),
        "engine": "ffmpeg-native"
    }))
}

#[tauri::command]
pub fn trim_video_path_native(
    input_path: String,
    output_path: String,
    start_sec: f64,
    end_sec: f64,
    fast_copy: Option<bool>,
    target_format: Option<String>,
) -> Result<Value, String> {
    let fallback_fmt = safe_ext(&output_path, "mp4");
    do_trim_video(
        Path::new(&input_path),
        Path::new(&output_path),
        start_sec,
        end_sec,
        fast_copy.unwrap_or(true),
        target_format.as_deref().unwrap_or(&fallback_fmt),
    )
}

#[tauri::command]
pub fn trim_video_bytes_native(
    input_base64: String,
    filename: String,
    start_sec: f64,
    end_sec: f64,
    fast_copy: Option<bool>,
    target_format: Option<String>,
) -> Result<Value, String> {
    let work = TempWorkDir::new()?;
    let in_ext = safe_ext(&filename, "mp4");
    let fmt = normalize_video_format(target_format.as_deref().unwrap_or(&in_ext))
        .unwrap_or_else(|_| "mp4".to_string());
    let input = work.path().join(format!("input.{in_ext}"));
    let out_name = format!("{}_trim.{fmt}", sanitize_stem(&filename));
    let output = work.path().join(&out_name);
    let bytes = BASE64
        .decode(input_base64.trim())
        .map_err(|e| format!("Dữ liệu tệp không hợp lệ: {e}"))?;
    fs::write(&input, bytes).map_err(|e| format!("Không thể ghi tệp tạm: {e}"))?;

    let mut meta = do_trim_video(&input, &output, start_sec, end_sec, fast_copy.unwrap_or(true), &fmt)?;
    let out_bytes = fs::read(&output).map_err(|e| format!("Không thể đọc tệp kết quả: {e}"))?;
    meta["bytes_base64"] = Value::String(BASE64.encode(out_bytes));
    Ok(meta)
}

fn do_extract_subtitle(
    input: &Path,
    output: &Path,
    sub_index: u32,
    target_format: &str,
) -> Result<Value, String> {
    let fmt = target_format.trim().trim_start_matches('.').to_ascii_lowercase();
    let mime = match fmt.as_str() {
        "srt" | "ass" => "text/plain; charset=utf-8",
        "vtt" => "text/vtt; charset=utf-8",
        _ => return Err(format!("Định dạng phụ đề không được hỗ trợ: {target_format}")),
    };
    let info = run_ffprobe_video(input)?;
    let subs = info
        .get("subtitle_streams")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    if subs.is_empty() {
        return Err("Tệp video không chứa track phụ đề nào.".to_string());
    }
    let chosen = subs
        .iter()
        .find(|s| s.get("sub_index").and_then(|v| v.as_u64()) == Some(sub_index as u64))
        .ok_or_else(|| format!("Không tìm thấy track phụ đề số {sub_index}."))?;
    if !chosen.get("is_text").and_then(|v| v.as_bool()).unwrap_or(true) {
        return Err("Track phụ đề dạng ảnh (bitmap) không thể chuyển sang văn bản.".to_string());
    }

    let args = vec![
        "-y".into(),
        "-i".into(),
        input.to_string_lossy().into_owned(),
        "-map".into(),
        format!("0:s:{sub_index}"),
        output.to_string_lossy().into_owned(),
    ];
    run_ffmpeg(&args)?;
    let out_size = fs::metadata(output).map(|m| m.len()).unwrap_or(0);
    Ok(json!({
        "output_path": output.to_string_lossy(),
        "filename": output.file_name().and_then(|s| s.to_str()).unwrap_or("subtitle"),
        "mime_type": mime,
        "output_size": out_size,
        "engine": "ffmpeg-native"
    }))
}

#[tauri::command]
pub fn extract_subtitle_path_native(
    input_path: String,
    output_path: String,
    sub_index: Option<u32>,
    target_format: Option<String>,
) -> Result<Value, String> {
    let fallback = safe_ext(&output_path, "srt");
    do_extract_subtitle(
        Path::new(&input_path),
        Path::new(&output_path),
        sub_index.unwrap_or(0),
        target_format.as_deref().unwrap_or(&fallback),
    )
}

#[tauri::command]
pub fn extract_subtitle_bytes_native(
    input_base64: String,
    filename: String,
    sub_index: Option<u32>,
    target_format: Option<String>,
) -> Result<Value, String> {
    let work = TempWorkDir::new()?;
    let in_ext = safe_ext(&filename, "mkv");
    let fmt = target_format.unwrap_or_else(|| "srt".to_string());
    let sub_i = sub_index.unwrap_or(0);
    let input = work.path().join(format!("input.{in_ext}"));
    let out_name = format!("{}_sub{sub_i}.{fmt}", sanitize_stem(&filename));
    let output = work.path().join(&out_name);
    let bytes = BASE64
        .decode(input_base64.trim())
        .map_err(|e| format!("Dữ liệu tệp không hợp lệ: {e}"))?;
    fs::write(&input, bytes).map_err(|e| format!("Không thể ghi tệp tạm: {e}"))?;

    let mut meta = do_extract_subtitle(&input, &output, sub_i, &fmt)?;
    let out_bytes = fs::read(&output).map_err(|e| format!("Không thể đọc tệp phụ đề: {e}"))?;
    meta["bytes_base64"] = Value::String(BASE64.encode(out_bytes));
    Ok(meta)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_video_format() {
        assert_eq!(normalize_video_format("MP4").unwrap(), "mp4");
        assert_eq!(normalize_video_format(".webm").unwrap(), "webm");
        assert!(normalize_video_format("exe").is_err());
    }

    #[test]
    fn test_build_gif_filter() {
        let f = build_gif_filter(12, 480);
        assert!(f.contains("fps=12"));
        assert!(f.contains("scale=480:-1"));
        assert!(f.contains("palettegen"));
        assert!(f.contains("paletteuse"));
    }

    #[test]
    fn test_compute_target_video_bitrate_kbps() {
        let (vb, ab) = compute_target_video_bitrate_kbps(8.0, 60.0, true, false).unwrap();
        assert!(vb > 800);
        assert_eq!(ab, 128);
        assert!(compute_target_video_bitrate_kbps(0.05, 60.0, true, false).is_err());
    }
}
