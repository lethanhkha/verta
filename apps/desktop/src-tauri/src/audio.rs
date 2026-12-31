use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde::Deserialize;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const EXE_EXT: &str = ".exe";
#[cfg(not(target_os = "windows"))]
const EXE_EXT: &str = "";

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

static TEMP_DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Deserialize)]
pub struct AudioMergeInput {
    pub input_base64: String,
    pub filename: String,
}

pub(crate) struct TempWorkDir(PathBuf);

impl TempWorkDir {
    pub(crate) fn new() -> Result<Self, String> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = TEMP_DIR_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("verta-audio-{nanos}-{seq}"));
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Không thể tạo thư mục tạm: {e}"))?;
        Ok(Self(dir))
    }

    pub(crate) fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempWorkDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub(crate) fn new_command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub(crate) fn resolve_binary(name: &str) -> Option<(PathBuf, &'static str)> {
    let file_name = format!("{name}{EXE_EXT}");

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let bundled = exe_dir.join("bin").join(&file_name);
            if bundled.is_file() {
                return Some((bundled, "bundled"));
            }
            let resources = exe_dir.join("resources").join("bin").join(&file_name);
            if resources.is_file() {
                return Some((resources, "bundled"));
            }
        }
    }

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(&file_name);
            if candidate.is_file() {
                return Some((candidate, "system"));
            }
        }
    }

    None
}

pub(crate) fn resolve_ffmpeg_binary() -> Option<PathBuf> {
    resolve_binary("ffmpeg").map(|(path, _)| path)
}

fn normalize_format(fmt: &str) -> Result<String, String> {
    let normalized = fmt.trim().to_ascii_lowercase();
    match normalized.as_str() {
        "mp3" | "wav" | "flac" | "aac" | "m4a" | "ogg" | "opus" | "wma" | "aiff" | "amr" => {
            Ok(normalized)
        }
        "aif" => Ok("aiff".to_string()),
        _ => Err(format!("Định dạng âm thanh không được hỗ trợ: {fmt}")),
    }
}

fn mime_for_format(fmt: &str) -> &'static str {
    match fmt.trim().to_ascii_lowercase().as_str() {
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        "m4a" => "audio/mp4",
        "ogg" => "audio/ogg",
        "opus" => "audio/opus",
        "wma" => "audio/x-ms-wma",
        "aiff" | "aif" => "audio/aiff",
        "amr" => "audio/amr",
        _ => "application/octet-stream",
    }
}

fn codec_for_format(fmt: &str) -> &'static str {
    match fmt.trim().to_ascii_lowercase().as_str() {
        "mp3" => "libmp3lame",
        "wav" => "pcm_s16le",
        "flac" => "flac",
        "aac" | "m4a" => "aac",
        "ogg" => "libvorbis",
        "opus" => "libopus",
        "wma" => "wmav2",
        "aiff" | "aif" => "pcm_s16be",
        "amr" => "libopencore_amrnb",
        _ => "aac",
    }
}

fn is_lossless(fmt: &str) -> bool {
    matches!(fmt.trim().to_ascii_lowercase().as_str(), "wav" | "flac" | "aiff" | "aif")
}

fn normalize_opus_sample_rate(sr: u32) -> u32 {
    match sr {
        8000 | 12000 | 16000 | 24000 | 48000 => sr,
        _ => 48000,
    }
}

fn normalize_amr_bitrate(kbps: Option<u32>) -> &'static str {
    const VALID: [(f64, &str); 8] = [
        (4.75, "4.75k"),
        (5.15, "5.15k"),
        (5.9, "5.9k"),
        (6.7, "6.7k"),
        (7.4, "7.4k"),
        (7.95, "7.95k"),
        (10.2, "10.2k"),
        (12.2, "12.2k"),
    ];
    let Some(target) = kbps else {
        return "12.2k";
    };
    let target = target as f64;
    let mut best = VALID[0];
    let mut best_diff = (target - best.0).abs();
    for item in VALID.iter().skip(1) {
        let diff = (target - item.0).abs();
        if diff < best_diff {
            best = *item;
            best_diff = diff;
        }
    }
    best.1
}

fn validate_trim_range(start_sec: f64, end_sec: f64, duration: Option<f64>) -> Result<(), String> {
    if !start_sec.is_finite() || !end_sec.is_finite() {
        return Err("Thời gian cắt không hợp lệ.".to_string());
    }
    if start_sec < 0.0 {
        return Err("Thời gian bắt đầu không được nhỏ hơn 0.".to_string());
    }
    if end_sec <= start_sec {
        return Err("Thời gian kết thúc phải lớn hơn thời gian bắt đầu.".to_string());
    }
    if let Some(dur) = duration {
        if !dur.is_finite() || dur <= 0.0 {
            return Err("Không xác định được thời lượng tệp âm thanh.".to_string());
        }
        if end_sec > dur + 0.001 {
            return Err(format!(
                "Thời gian kết thúc ({end_sec:.2}s) vượt quá thời lượng tệp ({dur:.2}s)."
            ));
        }
    }
    Ok(())
}

fn sanitize_stem(filename: &str) -> String {
    let segment = filename
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(filename)
        .trim();
    let stem = match segment.rsplit_once('.') {
        Some((base, _ext)) if !base.is_empty() => base,
        _ => segment,
    };

    let mut out = String::new();
    let mut last_underscore = false;
    for ch in stem.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() || lower == '-' {
            out.push(lower);
            last_underscore = false;
        } else if !last_underscore {
            out.push('_');
            last_underscore = true;
        }
    }
    let trimmed = out.trim_matches(|c| c == '_' || c == '-').to_string();
    if trimmed.is_empty() {
        "audio".to_string()
    } else {
        trimmed
    }
}

fn append_format_options(
    args: &mut Vec<String>,
    target_format: &str,
    bitrate_kbps: Option<u32>,
    sample_rate: Option<u32>,
    channels: Option<u8>,
) {
    match target_format {
        "amr" => {
            args.push("-ar".to_string());
            args.push("8000".to_string());
            args.push("-ac".to_string());
            args.push("1".to_string());
            args.push("-b:a".to_string());
            args.push(normalize_amr_bitrate(bitrate_kbps).to_string());
        }
        "opus" => {
            let sr = normalize_opus_sample_rate(sample_rate.unwrap_or(48000));
            args.push("-ar".to_string());
            args.push(sr.to_string());
            if let Some(ch) = channels {
                args.push("-ac".to_string());
                args.push(ch.to_string());
            }
            if let Some(kbps) = bitrate_kbps {
                args.push("-b:a".to_string());
                args.push(format!("{kbps}k"));
            }
        }
        other => {
            if let Some(sr) = sample_rate {
                args.push("-ar".to_string());
                args.push(sr.to_string());
            }
            if let Some(ch) = channels {
                args.push("-ac".to_string());
                args.push(ch.to_string());
            }
            if !is_lossless(other) {
                if let Some(kbps) = bitrate_kbps {
                    args.push("-b:a".to_string());
                    args.push(format!("{kbps}k"));
                }
            }
        }
    }

    if target_format == "m4a" {
        args.push("-movflags".to_string());
        args.push("+faststart".to_string());
    }
}

fn build_convert_args(
    input: &Path,
    output: &Path,
    target_format: &str,
    bitrate_kbps: Option<u32>,
    sample_rate: Option<u32>,
    channels: Option<u8>,
    normalize_loudness: bool,
    strip_metadata: bool,
) -> Result<Vec<String>, String> {
    let target = normalize_format(target_format)?;
    let codec = codec_for_format(&target);
    let mut args = vec![
        "-y".to_string(),
        "-i".to_string(),
        input.to_string_lossy().into_owned(),
        "-vn".to_string(),
        "-c:a".to_string(),
        codec.to_string(),
    ];

    append_format_options(&mut args, &target, bitrate_kbps, sample_rate, channels);

    if normalize_loudness {
        args.push("-af".to_string());
        args.push("loudnorm=I=-16:TP=-1.5:LRA=11".to_string());
    }
    if strip_metadata {
        args.push("-map_metadata".to_string());
        args.push("-1".to_string());
    }

    args.push(output.to_string_lossy().into_owned());
    Ok(args)
}

fn value_to_f64(v: Option<&Value>) -> Option<f64> {
    match v? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse::<f64>().ok(),
        _ => None,
    }
}

fn value_to_u64(v: Option<&Value>) -> Option<u64> {
    match v? {
        Value::Number(n) => n
            .as_u64()
            .or_else(|| n.as_f64().filter(|f| f.is_finite() && *f >= 0.0).map(|f| f as u64)),
        Value::String(s) => {
            let trimmed = s.trim();
            trimmed
                .parse::<u64>()
                .ok()
                .or_else(|| trimmed.parse::<f64>().ok().filter(|f| f.is_finite() && *f >= 0.0).map(|f| f as u64))
        }
        _ => None,
    }
}

fn stderr_tail(output: &std::process::Output) -> String {
    let raw = String::from_utf8_lossy(&output.stderr);
    let trimmed = raw.trim();
    let count = trimmed.chars().count();
    if count > 1000 {
        trimmed.chars().skip(count - 1000).collect()
    } else {
        trimmed.to_string()
    }
}

fn run_ffprobe(ffprobe: &Path, input: &Path) -> Result<Value, String> {
    let output = new_command(ffprobe)
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(input)
        .output()
        .map_err(|e| format!("Không thể chạy ffprobe: {e}"))?;

    if !output.status.success() {
        let detail = stderr_tail(&output);
        return Err(format!("Không thể phân tích tệp âm thanh: {detail}"));
    }

    let parsed: Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("Không thể đọc kết quả ffprobe: {e}"))?;

    let format = parsed.get("format");
    let streams = parsed.get("streams").and_then(|v| v.as_array());

    let audio_stream = streams.and_then(|items| {
        items
            .iter()
            .find(|s| s.get("codec_type").and_then(Value::as_str) == Some("audio"))
    });
    let has_video = streams
        .map(|items| {
            items
                .iter()
                .any(|s| s.get("codec_type").and_then(Value::as_str) == Some("video"))
        })
        .unwrap_or(false);
    let has_audio = audio_stream.is_some();

    let duration = value_to_f64(format.and_then(|f| f.get("duration")))
        .or_else(|| value_to_f64(audio_stream.and_then(|s| s.get("duration"))))
        .unwrap_or(0.0);

    let size_bytes = value_to_u64(format.and_then(|f| f.get("size")))
        .or_else(|| fs::metadata(input).ok().map(|m| m.len()))
        .unwrap_or(0);

    let format_name = format
        .and_then(|f| f.get("format_name"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let audio_codec = audio_stream
        .and_then(|s| s.get("codec_name"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let sample_rate = value_to_u64(audio_stream.and_then(|s| s.get("sample_rate")))
        .map(|v| v as u32)
        .unwrap_or(0);

    let channels = value_to_u64(audio_stream.and_then(|s| s.get("channels")))
        .map(|v| v as u32)
        .unwrap_or(0);

    let bitrate_kbps = value_to_u64(format.and_then(|f| f.get("bit_rate")))
        .or_else(|| value_to_u64(audio_stream.and_then(|s| s.get("bit_rate"))))
        .map(|bps| (bps / 1000) as u32)
        .unwrap_or(0);

    Ok(json!({
        "duration": duration,
        "size_bytes": size_bytes,
        "format_name": format_name,
        "audio_codec": audio_codec,
        "sample_rate": sample_rate,
        "channels": channels,
        "bitrate_kbps": bitrate_kbps,
        "has_audio": has_audio,
        "has_video": has_video
    }))
}

fn require_binaries() -> Result<(PathBuf, PathBuf), String> {
    let (ffmpeg, _) = resolve_binary("ffmpeg")
        .ok_or_else(|| "Không tìm thấy FFmpeg. Vui lòng cài đặt FFmpeg hoặc đặt bản bundled vào thư mục bin.".to_string())?;
    let (ffprobe, _) = resolve_binary("ffprobe")
        .ok_or_else(|| "Không tìm thấy ffprobe. Vui lòng cài đặt FFmpeg hoặc đặt bản bundled vào thư mục bin.".to_string())?;
    Ok((ffmpeg, ffprobe))
}

fn decode_input_base64(input_base64: &str) -> Result<Vec<u8>, String> {
    BASE64
        .decode(input_base64)
        .map_err(|e| format!("Không thể giải mã dữ liệu base64: {e}"))
}

fn safe_extension(filename: &str) -> String {
    let segment = filename.rsplit(['/', '\\']).next().unwrap_or(filename);
    let ext = segment
        .rsplit_once('.')
        .map(|(_, e)| e.trim())
        .unwrap_or("");
    let clean: String = ext
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(10)
        .collect::<String>()
        .to_ascii_lowercase();
    if clean.is_empty() {
        "bin".to_string()
    } else {
        clean
    }
}

fn run_ffmpeg(ffmpeg: &Path, args: &[String]) -> Result<(), String> {
    let output = new_command(ffmpeg)
        .args(args)
        .output()
        .map_err(|e| format!("Không thể chạy FFmpeg: {e}"))?;
    if !output.status.success() {
        let detail = stderr_tail(&output);
        return Err(format!("Xử lý âm thanh thất bại: {detail}"));
    }
    Ok(())
}

fn probe_duration(ffprobe: &Path, path: &Path) -> f64 {
    run_ffprobe(ffprobe, path)
        .ok()
        .and_then(|v| value_to_f64(v.get("duration")))
        .unwrap_or(0.0)
}

fn probe_has_audio(ffprobe: &Path, path: &Path) -> Result<Value, String> {
    let probe = run_ffprobe(ffprobe, path)?;
    if probe.get("has_audio").and_then(Value::as_bool) != Some(true) {
        return Err("Tệp đầu vào không chứa luồng âm thanh.".to_string());
    }
    Ok(probe)
}

fn read_and_encode_output(output_path: &Path, filename: String, format: &str) -> Result<Value, String> {
    let bytes = fs::read(output_path)
        .map_err(|e| format!("Không thể đọc tệp âm thanh đầu ra: {e}"))?;
    Ok(json!({
        "bytes_base64": BASE64.encode(&bytes),
        "filename": filename,
        "mime_type": mime_for_format(format),
        "output_size": bytes.len()
    }))
}

#[tauri::command]
pub fn get_audio_engine_status() -> Value {
    let ffmpeg = resolve_binary("ffmpeg");
    let ffprobe = resolve_binary("ffprobe");
    let available = ffmpeg.is_some() && ffprobe.is_some();
    let source = if available {
        ffmpeg.as_ref().map(|(_, src)| *src).unwrap_or("unavailable")
    } else {
        "unavailable"
    };

    let version = if let Some((ffmpeg_path, _)) = ffmpeg.as_ref() {
        new_command(ffmpeg_path)
            .arg("-version")
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| {
                String::from_utf8_lossy(&o.stdout)
                    .lines()
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_string()
            })
            .filter(|s| !s.is_empty())
    } else {
        None
    };

    json!({
        "available": available,
        "ffmpeg_path": ffmpeg.as_ref().map(|(p, _)| p.to_string_lossy().into_owned()),
        "ffprobe_path": ffprobe.as_ref().map(|(p, _)| p.to_string_lossy().into_owned()),
        "version": version,
        "source": source
    })
}

#[tauri::command]
pub fn probe_audio_bytes_native(input_base64: String, filename: String) -> Result<Value, String> {
    let bytes = decode_input_base64(&input_base64)?;
    let (_, ffprobe) = require_binaries()?;
    let workdir = TempWorkDir::new()?;
    let input_path = workdir
        .path()
        .join(format!("input.{}", safe_extension(&filename)));
    fs::write(&input_path, &bytes)
        .map_err(|e| format!("Không thể ghi tệp tạm: {e}"))?;
    run_ffprobe(&ffprobe, &input_path)
}

#[tauri::command]
pub fn convert_audio_bytes_native(
    input_base64: String,
    filename: String,
    target_format: String,
    bitrate_kbps: Option<u32>,
    sample_rate: Option<u32>,
    channels: Option<u8>,
    normalize_loudness: Option<bool>,
    strip_metadata: Option<bool>,
) -> Result<Value, String> {
    let bytes = decode_input_base64(&input_base64)?;
    let (ffmpeg, ffprobe) = require_binaries()?;
    let target = normalize_format(&target_format)?;
    let workdir = TempWorkDir::new()?;

    let input_path = workdir
        .path()
        .join(format!("input.{}", safe_extension(&filename)));
    fs::write(&input_path, &bytes)
        .map_err(|e| format!("Không thể ghi tệp tạm: {e}"))?;

    probe_has_audio(&ffprobe, &input_path)?;

    let output_path = workdir.path().join(format!("output.{target}"));
    let args = build_convert_args(
        &input_path,
        &output_path,
        &target,
        bitrate_kbps,
        sample_rate,
        channels,
        normalize_loudness.unwrap_or(false),
        strip_metadata.unwrap_or(false),
    )?;
    run_ffmpeg(&ffmpeg, &args)?;

    let duration = probe_duration(&ffprobe, &output_path);
    let out_name = format!("{}.{target}", sanitize_stem(&filename));
    let mut result = read_and_encode_output(&output_path, out_name, &target)?;
    if let Value::Object(ref mut map) = result {
        map.insert("duration".to_string(), json!(duration));
        map.insert("engine".to_string(), json!("ffmpeg-native"));
    }
    Ok(result)
}

#[tauri::command]
pub fn trim_audio_bytes_native(
    input_base64: String,
    filename: String,
    start_sec: f64,
    end_sec: f64,
    target_format: Option<String>,
    bitrate_kbps: Option<u32>,
) -> Result<Value, String> {
    let bytes = decode_input_base64(&input_base64)?;
    let (ffmpeg, ffprobe) = require_binaries()?;
    let workdir = TempWorkDir::new()?;

    let input_path = workdir
        .path()
        .join(format!("input.{}", safe_extension(&filename)));
    fs::write(&input_path, &bytes)
        .map_err(|e| format!("Không thể ghi tệp tạm: {e}"))?;

    let probe = probe_has_audio(&ffprobe, &input_path)?;
    let source_duration = value_to_f64(probe.get("duration")).filter(|d| *d > 0.0);
    validate_trim_range(start_sec, end_sec, source_duration)?;

    let target = match target_format.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(fmt) => normalize_format(fmt)?,
        None => {
            let ext = safe_extension(&filename);
            normalize_format(&ext).unwrap_or_else(|_| "mp3".to_string())
        }
    };

    let output_path = workdir.path().join(format!("output.{target}"));
    let mut args = build_convert_args(
        &input_path,
        &output_path,
        &target,
        bitrate_kbps,
        None,
        None,
        false,
        false,
    )?;
    let output_arg = args
        .pop()
        .ok_or_else(|| "Không thể tạo tham số FFmpeg.".to_string())?;
    let trim_duration = end_sec - start_sec;
    args.push("-ss".to_string());
    args.push(format!("{start_sec:.6}"));
    args.push("-t".to_string());
    args.push(format!("{trim_duration:.6}"));
    args.push(output_arg);

    run_ffmpeg(&ffmpeg, &args)?;

    let duration = probe_duration(&ffprobe, &output_path);
    let out_name = format!("{}.{target}", sanitize_stem(&filename));
    let mut result = read_and_encode_output(&output_path, out_name, &target)?;
    if let Value::Object(ref mut map) = result {
        map.insert("duration".to_string(), json!(duration));
        map.insert("engine".to_string(), json!("ffmpeg-native"));
    }
    Ok(result)
}

#[tauri::command]
pub fn merge_audios_bytes_native(
    inputs: Vec<AudioMergeInput>,
    target_format: String,
    bitrate_kbps: Option<u32>,
    normalize_loudness: Option<bool>,
    output_name: Option<String>,
) -> Result<Value, String> {
    if inputs.len() < 2 {
        return Err("Cần ít nhất 2 tệp âm thanh để ghép.".to_string());
    }

    let (ffmpeg, ffprobe) = require_binaries()?;
    let target = normalize_format(&target_format)?;
    let workdir = TempWorkDir::new()?;

    let mut input_paths = Vec::with_capacity(inputs.len());
    for (idx, item) in inputs.iter().enumerate() {
        let bytes = decode_input_base64(&item.input_base64)?;
        let input_path = workdir
            .path()
            .join(format!("input-{idx}.{}", safe_extension(&item.filename)));
        fs::write(&input_path, &bytes)
            .map_err(|e| format!("Không thể ghi tệp tạm: {e}"))?;
        let probe = run_ffprobe(&ffprobe, &input_path)?;
        if probe.get("has_audio").and_then(Value::as_bool) != Some(true) {
            return Err(format!(
                "Tệp '{}' không chứa luồng âm thanh.",
                item.filename
            ));
        }
        input_paths.push(input_path);
    }

    let count = input_paths.len();
    let mut filters = String::new();
    for idx in 0..count {
        if idx > 0 {
            filters.push(';');
        }
        filters.push_str(&format!(
            "[{idx}:a]aresample=48000,aformat=channel_layouts=stereo[a{idx}]"
        ));
    }
    filters.push(';');
    for idx in 0..count {
        filters.push_str(&format!("[a{idx}]"));
    }
    filters.push_str(&format!("concat=n={count}:v=0:a=1"));
    if normalize_loudness.unwrap_or(false) {
        filters.push_str(",loudnorm=I=-16:TP=-1.5:LRA=11");
    }
    filters.push_str("[outa]");

    let output_path = workdir.path().join(format!("output.{target}"));
    let mut args = vec!["-y".to_string()];
    for path in &input_paths {
        args.push("-i".to_string());
        args.push(path.to_string_lossy().into_owned());
    }
    args.push("-filter_complex".to_string());
    args.push(filters);
    args.push("-map".to_string());
    args.push("[outa]".to_string());
    args.push("-vn".to_string());
    args.push("-c:a".to_string());
    args.push(codec_for_format(&target).to_string());
    append_format_options(&mut args, &target, bitrate_kbps, None, None);
    args.push(output_path.to_string_lossy().into_owned());

    run_ffmpeg(&ffmpeg, &args)?;

    let duration = probe_duration(&ffprobe, &output_path);
    let stem_source = output_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("merged_audio");
    let out_name = format!("{}.{target}", sanitize_stem(stem_source));
    let mut result = read_and_encode_output(&output_path, out_name, &target)?;
    if let Value::Object(ref mut map) = result {
        map.insert("duration".to_string(), json!(duration));
        map.insert("engine".to_string(), json!("ffmpeg-native"));
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args_strings(args: &[String]) -> Vec<&str> {
        args.iter().map(String::as_str).collect()
    }

    fn contains_pair(args: &[String], flag: &str, value: &str) -> bool {
        args.windows(2).any(|pair| pair[0] == flag && pair[1] == value)
    }

    #[test]
    fn amr_args_force_mono_8k_and_valid_bitrate() {
        let input = Path::new("/tmp/in.mp3");
        let output = Path::new("/tmp/out.amr");
        let args = build_convert_args(input, output, "amr", Some(13), Some(44100), Some(2), false, false)
            .expect("amr should be supported");
        let s = args_strings(&args);
        assert!(contains_pair(&args, "-c:a", "libopencore_amrnb"));
        assert!(contains_pair(&args, "-ar", "8000"));
        assert!(contains_pair(&args, "-ac", "1"));
        assert!(contains_pair(&args, "-b:a", "12.2k"));
        assert_eq!(s.last().copied(), Some("/tmp/out.amr"));
    }

    #[test]
    fn opus_args_coerce_sample_rate() {
        let input = Path::new("/tmp/in.wav");
        let output = Path::new("/tmp/out.opus");
        let args = build_convert_args(input, output, "opus", Some(96), Some(44100), Some(2), false, false)
            .expect("opus should be supported");
        assert!(contains_pair(&args, "-c:a", "libopus"));
        assert!(contains_pair(&args, "-ar", "48000"));
        assert!(contains_pair(&args, "-ac", "2"));
        assert!(contains_pair(&args, "-b:a", "96k"));
    }

    #[test]
    fn lossless_args_omit_bitrate() {
        let input = Path::new("/tmp/in.mp3");
        let output = Path::new("/tmp/out.wav");
        let args = build_convert_args(input, output, "wav", Some(320), Some(48000), Some(2), false, false)
            .expect("wav should be supported");
        assert!(contains_pair(&args, "-c:a", "pcm_s16le"));
        assert!(contains_pair(&args, "-ar", "48000"));
        assert!(!args.iter().any(|a| a == "-b:a"));
    }

    #[test]
    fn flac_and_aiff_are_lossless() {
        assert!(is_lossless("flac"));
        assert!(is_lossless("aiff"));
        assert!(is_lossless("aif"));
        assert!(!is_lossless("mp3"));
        let args = build_convert_args(
            Path::new("/tmp/in.wav"),
            Path::new("/tmp/out.flac"),
            "flac",
            Some(128),
            None,
            None,
            false,
            false,
        )
        .unwrap();
        assert!(!args.iter().any(|a| a == "-b:a"));
    }

    #[test]
    fn m4a_args_include_faststart() {
        let args = build_convert_args(
            Path::new("/tmp/in.wav"),
            Path::new("/tmp/out.m4a"),
            "m4a",
            Some(192),
            None,
            None,
            false,
            false,
        )
        .unwrap();
        assert!(contains_pair(&args, "-c:a", "aac"));
        assert!(contains_pair(&args, "-movflags", "+faststart"));
        assert!(contains_pair(&args, "-b:a", "192k"));
    }

    #[test]
    fn loudnorm_and_strip_metadata_flags() {
        let args = build_convert_args(
            Path::new("/tmp/in.wav"),
            Path::new("/tmp/out.mp3"),
            "mp3",
            Some(192),
            None,
            None,
            true,
            true,
        )
        .unwrap();
        assert!(contains_pair(&args, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11"));
        assert!(contains_pair(&args, "-map_metadata", "-1"));
    }

    #[test]
    fn validate_trim_range_checks_bounds() {
        assert!(validate_trim_range(0.0, 5.0, Some(10.0)).is_ok());
        assert!(validate_trim_range(2.0, 10.0, Some(10.0)).is_ok());
        assert!(validate_trim_range(-1.0, 5.0, Some(10.0)).is_err());
        assert!(validate_trim_range(5.0, 5.0, Some(10.0)).is_err());
        assert!(validate_trim_range(6.0, 4.0, Some(10.0)).is_err());
        assert!(validate_trim_range(0.0, 11.0, Some(10.0)).is_err());
        assert!(validate_trim_range(f64::NAN, 5.0, None).is_err());
        assert!(validate_trim_range(0.0, 5.0, None).is_ok());
    }

    #[test]
    fn opus_sample_rate_normalization() {
        assert_eq!(normalize_opus_sample_rate(8000), 8000);
        assert_eq!(normalize_opus_sample_rate(12000), 12000);
        assert_eq!(normalize_opus_sample_rate(16000), 16000);
        assert_eq!(normalize_opus_sample_rate(24000), 24000);
        assert_eq!(normalize_opus_sample_rate(48000), 48000);
        assert_eq!(normalize_opus_sample_rate(44100), 48000);
        assert_eq!(normalize_opus_sample_rate(11025), 48000);
        assert_eq!(normalize_opus_sample_rate(96000), 48000);
    }

    #[test]
    fn sanitize_stem_produces_ascii_safe_stem() {
        assert_eq!(sanitize_stem("My Song (1).mp3"), "my_song_1");
        assert_eq!(sanitize_stem("../../etc/passwd"), "passwd");
        assert_eq!(sanitize_stem("C:\\Music\\Track 02.wav"), "track_02");
        assert_eq!(sanitize_stem(""), "audio");
        assert_eq!(sanitize_stem("   "), "audio");
        assert_eq!(sanitize_stem("..."), "audio");
        assert_eq!(sanitize_stem("bài hát hay.flac"), "b_i_h_t_hay");
    }

    #[test]
    fn format_helpers_cover_aliases_and_amr_bitrates() {
        assert_eq!(normalize_format("AIF").unwrap(), "aiff");
        assert_eq!(normalize_format("mp3").unwrap(), "mp3");
        assert!(normalize_format("xyz").is_err());
        assert_eq!(mime_for_format("aiff"), "audio/aiff");
        assert_eq!(codec_for_format("aac"), "aac");
        assert_eq!(normalize_amr_bitrate(None), "12.2k");
        assert_eq!(normalize_amr_bitrate(Some(4)), "4.75k");
        assert_eq!(normalize_amr_bitrate(Some(8)), "7.95k");
        assert_eq!(normalize_amr_bitrate(Some(11)), "10.2k");
    }
}
