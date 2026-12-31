use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use verta_image_core::{convert_image, ConvertOptions, ImageFormatTarget};

const DEBOUNCE_WINDOW: Duration = Duration::from_secs(3);
const STABILITY_DELAY: Duration = Duration::from_millis(400);

static RULE_ID_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct WatchRule {
    pub id: String,
    pub name: String,
    pub input_dir: String,
    pub output_dir: String,
    pub category: String,
    pub target_format: String,
    #[serde(default = "default_options_json")]
    pub options_json: Value,
    #[serde(default)]
    pub enabled: bool,
}

fn default_options_json() -> Value {
    json!({})
}

pub struct WatchState {
    pub rules: Vec<WatchRule>,
    pub watchers: HashMap<String, RecommendedWatcher>,
    pub rules_path: Option<PathBuf>,
}

impl Default for WatchState {
    fn default() -> Self {
        Self {
            rules: Vec::new(),
            watchers: HashMap::new(),
            rules_path: None,
        }
    }
}

pub struct WatchManager {
    inner: Arc<Mutex<WatchState>>,
}

impl Default for WatchManager {
    fn default() -> Self {
        Self {
            inner: Arc::new(Mutex::new(WatchState::default())),
        }
    }
}

impl WatchManager {
    fn with_state(&self) -> MutexGuard<'_, WatchState> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
}

fn new_rule_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = RULE_ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("rule-{nanos}-{seq}")
}

fn normalize_target_format(raw: &str) -> String {
    raw.trim().trim_start_matches('.').to_ascii_lowercase()
}

fn extension_lower(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.trim().trim_start_matches('.').to_ascii_lowercase())
        .filter(|ext| !ext.is_empty())
}

fn category_extensions(category: &str) -> &'static [&'static str] {
    match category {
        "image" => &["png", "jpg", "jpeg", "webp", "ico", "bmp", "tif", "tiff"],
        "audio" => &[
            "mp3", "wav", "flac", "aac", "m4a", "ogg", "oga", "opus", "wma", "aiff", "aif",
            "amr",
        ],
        "video" => &[
            "mp4", "mkv", "mov", "avi", "webm", "wmv", "flv", "m4v", "3gp", "ts", "mpeg", "mpg",
        ],
        _ => &[],
    }
}

fn build_output_path(
    input: &Path,
    output_dir: &Path,
    target_format: &str,
    same_dir: bool,
) -> PathBuf {
    let stem = input
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("output");
    let source_ext = extension_lower(input).unwrap_or_default();
    let output_stem = if same_dir && source_ext == target_format {
        format!("{stem}_verta")
    } else {
        stem.to_string()
    };
    output_dir.join(format!("{output_stem}.{target_format}"))
}

fn ensure_rules_path(app: &AppHandle, state: &mut WatchState) -> Result<(), String> {
    if state.rules_path.is_none() {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Không thể xác định thư mục dữ liệu ứng dụng: {e}"))?;
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Không thể tạo thư mục dữ liệu ứng dụng: {e}"))?;
        state.rules_path = Some(dir.join("watch_rules.json"));
    }
    Ok(())
}

fn persist_rules(app: &AppHandle, state: &mut WatchState) -> Result<(), String> {
    ensure_rules_path(app, state)?;
    let Some(path) = state.rules_path.as_ref() else {
        return Ok(());
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không thể tạo thư mục lưu quy tắc: {e}"))?;
    }
    let data = serde_json::to_string_pretty(&state.rules)
        .map_err(|e| format!("Không thể mã hóa quy tắc watch: {e}"))?;
    fs::write(path, data).map_err(|e| format!("Không thể ghi tệp quy tắc watch: {e}"))?;
    Ok(())
}

fn emit_watch_event(
    app: &AppHandle,
    rule: &WatchRule,
    filename: &str,
    status: &str,
    output_path: Option<&str>,
    error: Option<&str>,
) {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let payload = json!({
        "rule_id": rule.id,
        "rule_name": rule.name,
        "filename": filename,
        "status": status,
        "output_path": output_path,
        "error": error,
        "timestamp": timestamp,
    });
    let _ = app.emit("watch-job-event", payload);
}

fn wait_for_stable_file(path: &Path) -> bool {
    for _ in 0..6 {
        let first = match fs::metadata(path) {
            Ok(meta) => meta.len(),
            Err(_) => return false,
        };
        std::thread::sleep(STABILITY_DELAY);
        let second = match fs::metadata(path) {
            Ok(meta) => meta.len(),
            Err(_) => return false,
        };
        if first > 0 && first == second {
            return true;
        }
    }
    false
}

fn convert_image_file(
    rule: &WatchRule,
    input: &Path,
    output: &Path,
    target_format: &str,
) -> Result<(), String> {
    let target = ImageFormatTarget::from_str_loose(target_format)
        .ok_or_else(|| format!("Định dạng ảnh không được hỗ trợ: {target_format}"))?;
    let input_bytes = fs::read(input).map_err(|e| format!("Không thể đọc tệp ảnh: {e}"))?;
    let opts = &rule.options_json;
    let quality = opts
        .get("quality")
        .and_then(Value::as_u64)
        .unwrap_or(85)
        .clamp(1, 100) as u8;
    let max_width = opts
        .get("max_width")
        .and_then(Value::as_u64)
        .filter(|v| *v > 0)
        .map(|v| v.min(u32::MAX as u64) as u32);
    let max_height = opts
        .get("max_height")
        .and_then(Value::as_u64)
        .filter(|v| *v > 0)
        .map(|v| v.min(u32::MAX as u64) as u32);
    let rotate_deg = opts
        .get("rotate_deg")
        .and_then(Value::as_u64)
        .map(|v| v.min(u16::MAX as u64) as u16);
    let flip_horizontal = opts
        .get("flip_horizontal")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let flip_vertical = opts
        .get("flip_vertical")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let result = convert_image(
        &input_bytes,
        &ConvertOptions {
            target_format: target,
            quality,
            max_width,
            max_height,
            rotate_deg,
            flip_horizontal,
            flip_vertical,
        },
    )
    .map_err(|e| e.to_string())?;

    fs::write(output, &result.bytes).map_err(|e| format!("Không thể ghi tệp ảnh đầu ra: {e}"))?;
    Ok(())
}

fn convert_with_ffmpeg(input: &Path, output: &Path) -> Result<(), String> {
    let ffmpeg = crate::audio::resolve_ffmpeg_binary().ok_or_else(|| {
        "Không tìm thấy FFmpeg. Vui lòng cài đặt FFmpeg hoặc dùng bản Verta Desktop có nhúng FFmpeg."
            .to_string()
    })?;
    let result = crate::audio::new_command(&ffmpeg)
        .arg("-y")
        .arg("-i")
        .arg(input)
        .arg(output)
        .output()
        .map_err(|e| format!("Không thể chạy FFmpeg: {e}"))?;
    if !result.status.success() {
        let stderr = String::from_utf8_lossy(&result.stderr);
        let tail: String = stderr
            .chars()
            .rev()
            .take(800)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        return Err(format!("FFmpeg xử lý thất bại: {}", tail.trim()));
    }
    Ok(())
}

fn convert_file(
    rule: &WatchRule,
    input: &Path,
    output_dir: &Path,
    same_dir: bool,
) -> Result<String, String> {
    fs::create_dir_all(output_dir)
        .map_err(|e| format!("Không thể tạo thư mục đầu ra: {e}"))?;
    let target_format = normalize_target_format(&rule.target_format);
    let output = build_output_path(input, output_dir, &target_format, same_dir);
    match rule.category.as_str() {
        "image" => convert_image_file(rule, input, &output, &target_format)?,
        "audio" | "video" => convert_with_ffmpeg(input, &output)?,
        other => return Err(format!("Danh mục không được hỗ trợ: {other}")),
    }
    Ok(output.to_string_lossy().into_owned())
}

fn handle_candidate(
    app: AppHandle,
    rule: WatchRule,
    path: PathBuf,
    output_dir: PathBuf,
    same_dir: bool,
) {
    let filename = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown")
        .to_string();
    if !wait_for_stable_file(&path) {
        return;
    }
    match convert_file(&rule, &path, &output_dir, same_dir) {
        Ok(output_path) => {
            emit_watch_event(&app, &rule, &filename, "ok", Some(&output_path), None)
        }
        Err(error) => emit_watch_event(&app, &rule, &filename, "error", None, Some(&error)),
    }
}

fn build_watcher(app: AppHandle, rule: &WatchRule) -> Result<RecommendedWatcher, String> {
    let input_dir = PathBuf::from(&rule.input_dir);
    if !input_dir.is_dir() {
        return Err(format!(
            "Thư mục đầu vào không tồn tại hoặc không phải thư mục: {}",
            rule.input_dir
        ));
    }
    let output_dir = PathBuf::from(&rule.output_dir);
    fs::create_dir_all(&output_dir)
        .map_err(|e| format!("Không thể tạo thư mục đầu ra: {e}"))?;

    let input_canon = fs::canonicalize(&input_dir).unwrap_or_else(|_| input_dir.clone());
    let output_canon = fs::canonicalize(&output_dir).unwrap_or_else(|_| output_dir.clone());
    let same_dir = input_canon == output_canon;

    let rule_owned = rule.clone();
    let app_handle = app.clone();
    let debounce: Arc<Mutex<HashMap<PathBuf, Instant>>> =
        Arc::new(Mutex::new(HashMap::new()));

    let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
        let event = match res {
            Ok(ev) => ev,
            Err(_) => return,
        };
        if !matches!(&event.kind, EventKind::Create(_) | EventKind::Modify(_)) {
            return;
        }
        for path in event.paths {
            if !path.is_file() {
                continue;
            }
            let Some(ext) = extension_lower(&path) else {
                continue;
            };
            if !category_extensions(&rule_owned.category)
                .iter()
                .any(|item| *item == ext)
            {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if stem.ends_with("_verta") {
                continue;
            }
            let target = normalize_target_format(&rule_owned.target_format);
            if same_dir && ext == target {
                continue;
            }

            let now = Instant::now();
            {
                let mut seen = debounce.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(last) = seen.get(&path) {
                    if now.duration_since(*last) < DEBOUNCE_WINDOW {
                        continue;
                    }
                }
                seen.insert(path.clone(), now);
                if seen.len() > 512 {
                    seen.retain(|_, ts| now.duration_since(*ts) < Duration::from_secs(60));
                }
            }

            let app_clone = app_handle.clone();
            let rule_clone = rule_owned.clone();
            let output_clone = output_dir.clone();
            std::thread::spawn(move || {
                handle_candidate(app_clone, rule_clone, path, output_clone, same_dir);
            });
        }
    })
    .map_err(|e| format!("Không thể khởi tạo watcher: {e}"))?;

    watcher
        .watch(&input_dir, RecursiveMode::NonRecursive)
        .map_err(|e| format!("Không thể theo dõi thư mục {}: {e}", rule.input_dir))?;

    Ok(watcher)
}

pub fn init_watcher_manager(app: &AppHandle) {
    let manager = app.state::<WatchManager>();
    let rules_path = app
        .path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("watch_rules.json"));

    if let Some(path) = &rules_path {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
    }

    let rules: Vec<WatchRule> = rules_path
        .as_ref()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str::<Vec<WatchRule>>(&raw).ok())
        .unwrap_or_default();

    let to_start = {
        let mut state = manager.with_state();
        state.rules_path = rules_path;
        state.rules = rules;
        state.watchers.clear();
        state
            .rules
            .iter()
            .filter(|rule| rule.enabled)
            .cloned()
            .collect::<Vec<_>>()
    };

    for rule in to_start {
        match build_watcher(app.clone(), &rule) {
            Ok(watcher) => {
                manager
                    .with_state()
                    .watchers
                    .insert(rule.id.clone(), watcher);
            }
            Err(err) => {
                eprintln!("[watcher] Không thể khởi động quy tắc {}: {err}", rule.id);
            }
        }
    }
}

#[tauri::command]
pub fn list_watch_rules(
    state: tauri::State<'_, WatchManager>,
) -> Result<Vec<WatchRule>, String> {
    Ok(state.with_state().rules.clone())
}

#[tauri::command]
pub fn save_watch_rule(
    app: tauri::AppHandle,
    state: tauri::State<'_, WatchManager>,
    mut rule: WatchRule,
) -> Result<Vec<WatchRule>, String> {
    rule.id = rule.id.trim().to_string();
    if rule.id.is_empty() {
        rule.id = new_rule_id();
    }
    rule.name = rule.name.trim().to_string();
    if rule.name.is_empty() {
        rule.name = "Watch Rule".to_string();
    }
    rule.input_dir = rule.input_dir.trim().to_string();
    rule.output_dir = rule.output_dir.trim().to_string();
    if rule.output_dir.is_empty() {
        rule.output_dir = rule.input_dir.clone();
    }
    rule.category = rule.category.trim().to_ascii_lowercase();
    if !matches!(rule.category.as_str(), "image" | "audio" | "video") {
        return Err(format!("Danh mục không hợp lệ: {}", rule.category));
    }
    rule.target_format = normalize_target_format(&rule.target_format);
    if rule.target_format.is_empty() {
        return Err("Định dạng đích không được để trống.".to_string());
    }
    if rule.category == "image"
        && ImageFormatTarget::from_str_loose(&rule.target_format).is_none()
    {
        return Err(format!(
            "Định dạng ảnh không được hỗ trợ: {}",
            rule.target_format
        ));
    }
    let input_path = PathBuf::from(&rule.input_dir);
    if !input_path.is_dir() {
        return Err(format!(
            "Thư mục đầu vào không tồn tại hoặc không phải thư mục: {}",
            rule.input_dir
        ));
    }
    let output_path = PathBuf::from(&rule.output_dir);
    fs::create_dir_all(&output_path)
        .map_err(|e| format!("Không thể tạo thư mục đầu ra: {e}"))?;
    if !rule.options_json.is_object() {
        rule.options_json = default_options_json();
    }

    let mut guard = state.with_state();
    ensure_rules_path(&app, &mut guard)?;
    guard.watchers.remove(&rule.id);
    if let Some(existing) = guard.rules.iter_mut().find(|item| item.id == rule.id) {
        *existing = rule.clone();
    } else {
        guard.rules.push(rule.clone());
    }

    if rule.enabled {
        match build_watcher(app.clone(), &rule) {
            Ok(watcher) => {
                guard.watchers.insert(rule.id.clone(), watcher);
            }
            Err(err) => {
                let _ = persist_rules(&app, &mut guard);
                return Err(err);
            }
        }
    }

    persist_rules(&app, &mut guard)?;
    Ok(guard.rules.clone())
}

#[tauri::command]
pub fn delete_watch_rule(
    app: tauri::AppHandle,
    state: tauri::State<'_, WatchManager>,
    id: String,
) -> Result<Vec<WatchRule>, String> {
    let mut guard = state.with_state();
    ensure_rules_path(&app, &mut guard)?;
    guard.watchers.remove(&id);
    guard.rules.retain(|rule| rule.id != id);
    persist_rules(&app, &mut guard)?;
    Ok(guard.rules.clone())
}

#[tauri::command]
pub fn toggle_watch_rule(
    app: tauri::AppHandle,
    state: tauri::State<'_, WatchManager>,
    id: String,
    enabled: bool,
) -> Result<Vec<WatchRule>, String> {
    let mut guard = state.with_state();
    ensure_rules_path(&app, &mut guard)?;
    let idx = guard
        .rules
        .iter()
        .position(|rule| rule.id == id)
        .ok_or_else(|| format!("Không tìm thấy quy tắc: {id}"))?;
    let mut rule = guard.rules[idx].clone();

    if enabled {
        let input = Path::new(&rule.input_dir);
        if !input.is_dir() {
            return Err(format!(
                "Thư mục đầu vào không tồn tại hoặc không phải thư mục: {}",
                rule.input_dir
            ));
        }
        let watcher = build_watcher(app.clone(), &rule)?;
        guard.watchers.insert(id.clone(), watcher);
    } else {
        guard.watchers.remove(&id);
    }

    rule.enabled = enabled;
    guard.rules[idx] = rule;
    persist_rules(&app, &mut guard)?;
    Ok(guard.rules.clone())
}

#[tauri::command]
pub fn pick_folder_native(
    app: tauri::AppHandle,
    title: Option<String>,
) -> Result<Option<String>, String> {
    let mut dialog = app.dialog().file();
    if let Some(title) = title
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        dialog = dialog.set_title(title);
    }
    let picked = dialog.blocking_pick_folder();
    Ok(picked.map(|path| path.to_string()))
}
