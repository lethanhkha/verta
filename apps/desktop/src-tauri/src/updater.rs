use serde::Serialize;
use serde_json::json;
use std::path::Path;
use std::sync::Mutex;
use tauri_plugin_updater::UpdaterExt;

pub const RELEASES_PAGE_URL: &str = "https://github.com/lethanhkha/verta/releases/latest";
pub const PORTABLE_ZIP_URL: &str =
    "https://github.com/lethanhkha/verta/releases/latest/download/Verta-windows-x64-portable.zip";

#[derive(Debug, Clone, Serialize)]
pub struct UpdateProgress {
    pub status: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: u8,
    pub error: Option<String>,
}

impl Default for UpdateProgress {
    fn default() -> Self {
        Self {
            status: "idle".to_string(),
            downloaded_bytes: 0,
            total_bytes: None,
            percent: 0,
            error: None,
        }
    }
}

pub struct UpdateState(pub Mutex<UpdateProgress>);

impl Default for UpdateState {
    fn default() -> Self {
        Self(Mutex::new(UpdateProgress::default()))
    }
}

pub fn compute_percent(downloaded: u64, total: Option<u64>) -> u8 {
    match total {
        Some(total) if total > 0 => ((downloaded as f64 / total as f64) * 100.0)
            .round()
            .clamp(0.0, 100.0) as u8,
        _ => 0,
    }
}

pub fn detect_is_portable_in_dir(dir: &Path) -> bool {
    if dir.join("HUONG_DAN.txt").exists() {
        return true;
    }

    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name == "uninstall.exe" || (name.starts_with("unins") && name.ends_with(".exe")) {
                return false;
            }
        }
    }

    let lower = dir.to_string_lossy().to_lowercase();
    if lower.contains("\\program files")
        || lower.contains("\\appdata\\local\\programs")
        || lower.contains("/program files")
        || lower.contains("/appdata/local/programs")
    {
        return false;
    }

    cfg!(windows)
}

pub fn detect_is_portable() -> bool {
    match std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())) {
        Some(dir) => detect_is_portable_in_dir(&dir),
        None => false,
    }
}

#[tauri::command]
pub fn get_desktop_meta() -> serde_json::Value {
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "is_portable": detect_is_portable(),
        "platform": std::env::consts::OS,
        "arch": std::env::consts::ARCH
    })
}

#[tauri::command]
pub fn get_update_progress(state: tauri::State<'_, UpdateState>) -> UpdateProgress {
    state
        .0
        .lock()
        .map(|p| p.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn check_app_update(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let updater = app
        .updater()
        .map_err(|e| format!("Không thể khởi tạo updater: {e}"))?;
    let update = updater
        .check()
        .await
        .map_err(|e| format!("Không thể kiểm tra cập nhật: {e}"))?;

    let is_portable = detect_is_portable();
    if let Some(u) = update {
        Ok(json!({
            "available": true,
            "current_version": env!("CARGO_PKG_VERSION"),
            "latest_version": u.version.to_string(),
            "release_notes": u.body.unwrap_or_default(),
            "pub_date": u.date.map(|d| d.to_string()),
            "is_portable": is_portable,
            "release_url": RELEASES_PAGE_URL,
            "portable_download_url": PORTABLE_ZIP_URL
        }))
    } else {
        Ok(json!({
            "available": false,
            "current_version": env!("CARGO_PKG_VERSION"),
            "latest_version": env!("CARGO_PKG_VERSION"),
            "release_notes": "",
            "pub_date": null,
            "is_portable": is_portable,
            "release_url": RELEASES_PAGE_URL,
            "portable_download_url": PORTABLE_ZIP_URL
        }))
    }
}

#[tauri::command]
pub async fn install_app_update(
    app: tauri::AppHandle,
    state: tauri::State<'_, UpdateState>,
) -> Result<(), String> {
    {
        let mut progress = state
            .0
            .lock()
            .map_err(|_| "Không thể khóa trạng thái cập nhật".to_string())?;
        if progress.status == "downloading" || progress.status == "installing" {
            return Err("Đang tải hoặc cài đặt bản cập nhật, vui lòng chờ.".to_string());
        }
        progress.status = "downloading".to_string();
        progress.downloaded_bytes = 0;
        progress.total_bytes = None;
        progress.percent = 0;
        progress.error = None;
    }

    let updater = match app.updater() {
        Ok(u) => u,
        Err(e) => {
            let msg = format!("Không thể khởi tạo updater: {e}");
            if let Ok(mut progress) = state.0.lock() {
                progress.status = "error".to_string();
                progress.error = Some(msg.clone());
            }
            return Err(msg);
        }
    };

    let update = match updater.check().await {
        Ok(Some(u)) => u,
        Ok(None) => {
            if let Ok(mut progress) = state.0.lock() {
                progress.status = "up_to_date".to_string();
            }
            return Err("Bạn đang dùng phiên bản mới nhất.".to_string());
        }
        Err(e) => {
            let msg = format!("Không thể kiểm tra cập nhật: {e}");
            if let Ok(mut progress) = state.0.lock() {
                progress.status = "error".to_string();
                progress.error = Some(msg.clone());
            }
            return Err(msg);
        }
    };

    let result = update
        .download_and_install(
            |chunk_len, content_len| {
                if let Ok(mut progress) = state.0.lock() {
                    progress.downloaded_bytes =
                        progress.downloaded_bytes.saturating_add(chunk_len as u64);
                    if let Some(total) = content_len {
                        progress.total_bytes = Some(total);
                    }
                    progress.percent =
                        compute_percent(progress.downloaded_bytes, progress.total_bytes);
                }
            },
            || {
                if let Ok(mut progress) = state.0.lock() {
                    progress.status = "installing".to_string();
                    progress.percent = 100;
                }
            },
        )
        .await;

    match result {
        Ok(()) => {
            app.restart();
            #[allow(unreachable_code)]
            Ok(())
        }
        Err(e) => {
            let msg = format!("Không thể tải và cài đặt cập nhật: {e}");
            if let Ok(mut progress) = state.0.lock() {
                progress.status = "error".to_string();
                progress.error = Some(msg.clone());
            }
            Err(msg)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_dir(label: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "verta_updater_test_{label}_{}_{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn portable_dir_with_guide_file_is_portable() {
        let dir = unique_temp_dir("guide");
        fs::write(dir.join("HUONG_DAN.txt"), "guide").unwrap();
        assert!(detect_is_portable_in_dir(&dir));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn dir_with_uninstaller_is_not_portable() {
        let dir = unique_temp_dir("uninstall");
        fs::write(dir.join("uninstall.exe"), "stub").unwrap();
        assert!(!detect_is_portable_in_dir(&dir));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn compute_percent_handles_ranges() {
        assert_eq!(compute_percent(0, None), 0);
        assert_eq!(compute_percent(50, Some(100)), 50);
        assert_eq!(compute_percent(200, Some(100)), 100);
        assert_eq!(compute_percent(10, Some(0)), 0);
    }
}
