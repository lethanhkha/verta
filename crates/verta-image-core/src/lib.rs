use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::ImageFormat;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ImageCoreError {
    #[error("Unsupported image format: {0}")]
    UnsupportedFormat(String),
    #[error("Invalid input: {0}")]
    InvalidInput(String),
    #[error("Failed to decode image: {0}")]
    DecodeError(String),
    #[error("Failed to encode image: {0}")]
    EncodeError(String),
    #[error("Serialization error: {0}")]
    SerializationError(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImageFormatTarget {
    Png,
    Jpeg,
    Webp,
    Ico,
    Bmp,
}

impl ImageFormatTarget {
    pub fn from_str_loose(raw: &str) -> Option<Self> {
        let normalized = raw.trim().trim_start_matches('.').to_ascii_lowercase();
        match normalized.as_str() {
            "png" => Some(Self::Png),
            "jpg" | "jpeg" => Some(Self::Jpeg),
            "webp" => Some(Self::Webp),
            "ico" => Some(Self::Ico),
            "bmp" => Some(Self::Bmp),
            _ => None,
        }
    }

    pub fn mime_type(&self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Webp => "image/webp",
            Self::Ico => "image/x-icon",
            Self::Bmp => "image/bmp",
        }
    }

    pub fn to_image_format(&self) -> ImageFormat {
        match self {
            Self::Png => ImageFormat::Png,
            Self::Jpeg => ImageFormat::Jpeg,
            Self::Webp => ImageFormat::WebP,
            Self::Ico => ImageFormat::Ico,
            Self::Bmp => ImageFormat::Bmp,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvertOptions {
    pub target_format: ImageFormatTarget,
    pub quality: u8,
    pub max_width: Option<u32>,
    pub max_height: Option<u32>,
}

#[derive(Debug, Clone)]
pub struct ConvertOutput {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub original_size: usize,
    pub output_size: usize,
    pub mime_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImageInfo {
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub size: usize,
}

pub fn inspect_image(input: &[u8]) -> Result<ImageInfo, ImageCoreError> {
    if input.is_empty() {
        return Err(ImageCoreError::InvalidInput("empty image bytes".to_string()));
    }

    let guessed = image::guess_format(input)
        .map_err(|e| ImageCoreError::UnsupportedFormat(e.to_string()))?;
    let img = image::load_from_memory(input)
        .map_err(|e| ImageCoreError::DecodeError(e.to_string()))?;

    let format = format!("{guessed:?}").to_ascii_lowercase();
    Ok(ImageInfo {
        width: img.width(),
        height: img.height(),
        format,
        size: input.len(),
    })
}

pub fn convert_image(input: &[u8], opts: &ConvertOptions) -> Result<ConvertOutput, ImageCoreError> {
    if input.is_empty() {
        return Err(ImageCoreError::InvalidInput("empty image bytes".to_string()));
    }

    let original_size = input.len();
    let mut img = image::load_from_memory(input)
        .map_err(|e| ImageCoreError::DecodeError(e.to_string()))?;

    let max_w = opts.max_width.filter(|&v| v > 0);
    let max_h = opts.max_height.filter(|&v| v > 0);
    if max_w.is_some() || max_h.is_some() {
        let exceeds_w = max_w.map_or(false, |mw| img.width() > mw);
        let exceeds_h = max_h.map_or(false, |mh| img.height() > mh);
        if exceeds_w || exceeds_h {
            let mw = max_w.unwrap_or(u32::MAX);
            let mh = max_h.unwrap_or(u32::MAX);
            img = img.resize(mw, mh, FilterType::Lanczos3);
        }
    }

    if opts.target_format == ImageFormatTarget::Ico && (img.width() > 256 || img.height() > 256) {
        img = img.resize(256, 256, FilterType::Lanczos3);
    }

    let mut buf: Vec<u8> = Vec::new();
    match opts.target_format {
        ImageFormatTarget::Jpeg => {
            let rgb = img.to_rgb8();
            let quality = opts.quality.clamp(1, 100);
            let mut encoder = JpegEncoder::new_with_quality(&mut buf, quality);
            encoder
                .encode(rgb.as_raw(), rgb.width(), rgb.height(), image::ExtendedColorType::Rgb8)
                .map_err(|e| ImageCoreError::EncodeError(e.to_string()))?;
        }
        other => {
            img.write_to(&mut Cursor::new(&mut buf), other.to_image_format())
                .map_err(|e| ImageCoreError::EncodeError(e.to_string()))?;
        }
    }

    let output_size = buf.len();
    Ok(ConvertOutput {
        bytes: buf,
        width: img.width(),
        height: img.height(),
        original_size,
        output_size,
        mime_type: opts.target_format.mime_type().to_string(),
    })
}

#[cfg(feature = "wasm")]
mod wasm_bindings {
    use super::*;
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    pub fn inspect_image_wasm(input: &[u8]) -> Result<String, JsValue> {
        let info = inspect_image(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
        serde_json::to_string(&info)
            .map_err(|e| JsValue::from_str(&ImageCoreError::SerializationError(e.to_string()).to_string()))
    }

    #[wasm_bindgen]
    pub fn convert_image_wasm(
        input: &[u8],
        target_format: &str,
        quality: u8,
        max_width: u32,
        max_height: u32,
    ) -> Result<Vec<u8>, JsValue> {
        let target = ImageFormatTarget::from_str_loose(target_format)
            .ok_or_else(|| JsValue::from_str(&ImageCoreError::UnsupportedFormat(target_format.to_string()).to_string()))?;
        let opts = ConvertOptions {
            target_format: target,
            quality,
            max_width: if max_width > 0 { Some(max_width) } else { None },
            max_height: if max_height > 0 { Some(max_height) } else { None },
        };
        let output = convert_image(input, &opts).map_err(|e| JsValue::from_str(&e.to_string()))?;
        Ok(output.bytes)
    }
}

#[cfg(feature = "wasm")]
pub use wasm_bindings::*;

#[cfg(test)]
mod tests {
    use super::*;
    use image::{DynamicImage, Rgba, RgbaImage};

    fn make_sample_png(width: u32, height: u32) -> Vec<u8> {
        let mut img = RgbaImage::new(width, height);
        for (x, y, pixel) in img.enumerate_pixels_mut() {
            *pixel = Rgba([(x * 8) as u8, (y * 8) as u8, 200, 255]);
        }
        let dyn_img = DynamicImage::ImageRgba8(img);
        let mut out = Vec::new();
        dyn_img
            .write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
            .expect("encode sample png");
        out
    }

    #[test]
    fn test_inspect_image() {
        let png = make_sample_png(32, 32);
        let info = inspect_image(&png).expect("inspect png");
        assert_eq!(info.width, 32);
        assert_eq!(info.height, 32);
        assert_eq!(info.format, "png");
        assert_eq!(info.size, png.len());
    }

    #[test]
    fn test_convert_png_to_jpeg() {
        let png = make_sample_png(32, 32);
        let out = convert_image(
            &png,
            &ConvertOptions {
                target_format: ImageFormatTarget::Jpeg,
                quality: 85,
                max_width: None,
                max_height: None,
            },
        )
        .expect("png to jpeg");
        assert_eq!(out.mime_type, "image/jpeg");
        assert_eq!(image::guess_format(&out.bytes).unwrap(), ImageFormat::Jpeg);
        assert!(out.output_size > 0);
    }

    #[test]
    fn test_convert_png_to_webp() {
        let png = make_sample_png(32, 32);
        let out = convert_image(
            &png,
            &ConvertOptions {
                target_format: ImageFormatTarget::Webp,
                quality: 85,
                max_width: None,
                max_height: None,
            },
        )
        .expect("png to webp");
        assert_eq!(out.mime_type, "image/webp");
        assert_eq!(image::guess_format(&out.bytes).unwrap(), ImageFormat::WebP);
    }

    #[test]
    fn test_convert_png_to_ico() {
        let png = make_sample_png(32, 32);
        let out = convert_image(
            &png,
            &ConvertOptions {
                target_format: ImageFormatTarget::Ico,
                quality: 90,
                max_width: None,
                max_height: None,
            },
        )
        .expect("png to ico");
        assert_eq!(out.mime_type, "image/x-icon");
        assert_eq!(image::guess_format(&out.bytes).unwrap(), ImageFormat::Ico);
    }

    #[test]
    fn test_resize_max_width() {
        let png = make_sample_png(32, 32);
        let out = convert_image(
            &png,
            &ConvertOptions {
                target_format: ImageFormatTarget::Png,
                quality: 90,
                max_width: Some(16),
                max_height: None,
            },
        )
        .expect("resize png");
        assert_eq!(out.width, 16);
        assert_eq!(out.height, 16);
    }
}
