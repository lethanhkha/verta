use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde_json::json;
use std::fs;
use verta_image_core::{convert_image, ConvertOptions, ImageFormatTarget};

mod audio;
mod updater;
mod video;
mod watcher;

#[tauri::command]
fn ping_local_engine() -> serde_json::Value {
    json!({
        "status": "ok",
        "engine": "verta-desktop-rust",
        "version": env!("CARGO_PKG_VERSION")
    })
}

#[tauri::command]
fn convert_image_native(
    input_path: String,
    output_path: String,
    target_format: String,
    quality: u8,
    max_width: Option<u32>,
    max_height: Option<u32>,
    rotate_deg: Option<u16>,
    flip_horizontal: Option<bool>,
    flip_vertical: Option<bool>,
) -> Result<serde_json::Value, String> {
    let target = ImageFormatTarget::from_str_loose(&target_format)
        .ok_or_else(|| format!("Unsupported format: {target_format}"))?;

    let input_bytes =
        fs::read(&input_path).map_err(|e| format!("Failed to read input file: {e}"))?;

    let result = convert_image(
        &input_bytes,
        &ConvertOptions {
            target_format: target,
            quality,
            max_width,
            max_height,
            rotate_deg,
            flip_horizontal: flip_horizontal.unwrap_or(false),
            flip_vertical: flip_vertical.unwrap_or(false),
        },
    )
    .map_err(|e| e.to_string())?;

    fs::write(&output_path, &result.bytes)
        .map_err(|e| format!("Failed to write output file: {e}"))?;

    Ok(json!({
        "output_path": output_path,
        "width": result.width,
        "height": result.height,
        "original_size": result.original_size,
        "output_size": result.output_size,
        "mime_type": result.mime_type
    }))
}

#[tauri::command]
fn convert_image_bytes_native(
    input_base64: String,
    target_format: String,
    quality: u8,
    max_width: Option<u32>,
    max_height: Option<u32>,
    rotate_deg: Option<u16>,
    flip_horizontal: Option<bool>,
    flip_vertical: Option<bool>,
) -> Result<serde_json::Value, String> {
    let target = ImageFormatTarget::from_str_loose(&target_format)
        .ok_or_else(|| format!("Unsupported format: {target_format}"))?;

    let input_bytes = BASE64
        .decode(&input_base64)
        .map_err(|e| format!("Failed to decode base64 input: {e}"))?;

    let result = convert_image(
        &input_bytes,
        &ConvertOptions {
            target_format: target,
            quality,
            max_width,
            max_height,
            rotate_deg,
            flip_horizontal: flip_horizontal.unwrap_or(false),
            flip_vertical: flip_vertical.unwrap_or(false),
        },
    )
    .map_err(|e| e.to_string())?;

    let output_base64 = BASE64.encode(&result.bytes);

    Ok(json!({
        "bytes_base64": output_base64,
        "width": result.width,
        "height": result.height,
        "original_size": result.original_size,
        "output_size": result.output_size,
        "mime_type": result.mime_type,
        "engine": "rust-native"
    }))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::UpdateState::default())
        .manage(watcher::WatchManager::default())
        .setup(|app| {
            watcher::init_watcher_manager(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ping_local_engine,
            convert_image_native,
            convert_image_bytes_native,
            audio::get_audio_engine_status,
            audio::probe_audio_bytes_native,
            audio::convert_audio_bytes_native,
            audio::trim_audio_bytes_native,
            audio::merge_audios_bytes_native,
            video::pick_video_file_native,
            video::pick_save_path_native,
            video::probe_video_path_native,
            video::probe_video_bytes_native,
            video::convert_video_path_native,
            video::convert_video_bytes_native,
            video::video_to_gif_path_native,
            video::video_to_gif_bytes_native,
            video::trim_video_path_native,
            video::trim_video_bytes_native,
            video::extract_subtitle_path_native,
            video::extract_subtitle_bytes_native,
            updater::get_desktop_meta,
            updater::check_app_update,
            updater::install_app_update,
            updater::get_update_progress,
            watcher::list_watch_rules,
            watcher::save_watch_rule,
            watcher::delete_watch_rule,
            watcher::toggle_watch_rule,
            watcher::pick_folder_native
        ])
        .run(tauri::generate_context!())
        .expect("error while running Verta Desktop");
}
