use std::fs;
use serde_json::json;
use verta_image_core::{convert_image, ConvertOptions, ImageFormatTarget};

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            ping_local_engine,
            convert_image_native
        ])
        .run(tauri::generate_context!())
        .expect("error while running Verta Desktop");
}
