use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, RgbaImage};
use resvg::tiny_skia::{Pixmap, Transform};
use resvg::usvg::{Options as UsvgOptions, Tree};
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
    Tiff,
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
            "tif" | "tiff" => Some(Self::Tiff),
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
            Self::Tiff => "image/tiff",
        }
    }

    pub fn to_image_format(&self) -> ImageFormat {
        match self {
            Self::Png => ImageFormat::Png,
            Self::Jpeg => ImageFormat::Jpeg,
            Self::Webp => ImageFormat::WebP,
            Self::Ico => ImageFormat::Ico,
            Self::Bmp => ImageFormat::Bmp,
            Self::Tiff => ImageFormat::Tiff,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvertOptions {
    pub target_format: ImageFormatTarget,
    pub quality: u8,
    pub max_width: Option<u32>,
    pub max_height: Option<u32>,
    #[serde(default)]
    pub rotate_deg: Option<u16>,
    #[serde(default)]
    pub flip_horizontal: bool,
    #[serde(default)]
    pub flip_vertical: bool,
}

fn is_svg_bytes(input: &[u8]) -> bool {
    let trimmed = input.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(input);
    let prefix_len = trimmed.len().min(1024);
    let Ok(text) = std::str::from_utf8(&trimmed[..prefix_len]) else {
        return false;
    };
    let lower = text.trim_start().to_ascii_lowercase();
    lower.starts_with("<svg") || (lower.starts_with("<?xml") && lower.contains("<svg"))
}

fn decode_svg_to_image(
    input: &[u8],
    max_width: Option<u32>,
    max_height: Option<u32>,
) -> Result<DynamicImage, ImageCoreError> {
    let opts = UsvgOptions::default();
    let tree = Tree::from_data(input, &opts)
        .map_err(|e| ImageCoreError::DecodeError(format!("Failed to parse SVG: {e}")))?;

    let svg_size = tree.size();
    let src_w = svg_size.width();
    let src_h = svg_size.height();
    if src_w <= 0.0 || src_h <= 0.0 {
        return Err(ImageCoreError::InvalidInput("SVG has invalid dimensions".to_string()));
    }

    let mut scale = 1.0_f32;
    if let Some(mw) = max_width.filter(|&v| v > 0) {
        scale = (mw as f32) / src_w;
    }
    if let Some(mh) = max_height.filter(|&v| v > 0) {
        let scale_h = (mh as f32) / src_h;
        scale = if max_width.filter(|&v| v > 0).is_some() {
            scale.min(scale_h)
        } else {
            scale_h
        };
    }

    let mut target_w = (src_w * scale).round().max(1.0);
    let mut target_h = (src_h * scale).round().max(1.0);

    // Cap extreme SVG render sizes to protect RAM
    let max_dim = 4096.0_f32;
    if target_w > max_dim || target_h > max_dim {
        let cap = (max_dim / target_w).min(max_dim / target_h);
        scale *= cap;
        target_w = (src_w * scale).round().max(1.0);
        target_h = (src_h * scale).round().max(1.0);
    }

    let px_w = target_w as u32;
    let px_h = target_h as u32;

    let mut pixmap = Pixmap::new(px_w, px_h)
        .ok_or_else(|| ImageCoreError::DecodeError("Failed to allocate SVG pixmap".to_string()))?;

    resvg::render(&tree, Transform::from_scale(scale, scale), &mut pixmap.as_mut());

    // Convert premultiplied RGBA from tiny-skia to straight RGBA for image crate
    let mut raw = pixmap.take();
    for px in raw.chunks_exact_mut(4) {
        let a = px[3];
        if a > 0 && a < 255 {
            let af = a as f32 / 255.0;
            px[0] = ((px[0] as f32 / af).round().min(255.0)) as u8;
            px[1] = ((px[1] as f32 / af).round().min(255.0)) as u8;
            px[2] = ((px[2] as f32 / af).round().min(255.0)) as u8;
        }
    }

    let rgba = RgbaImage::from_raw(px_w, px_h, raw)
        .ok_or_else(|| ImageCoreError::DecodeError("Failed to build RGBA image from SVG".to_string()))?;
    Ok(DynamicImage::ImageRgba8(rgba))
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

    if is_svg_bytes(input) {
        let tree = Tree::from_data(input, &UsvgOptions::default())
            .map_err(|e| ImageCoreError::DecodeError(format!("Failed to parse SVG: {e}")))?;
        let s = tree.size();
        return Ok(ImageInfo {
            width: s.width().round().max(1.0) as u32,
            height: s.height().round().max(1.0) as u32,
            format: "svg".to_string(),
            size: input.len(),
        });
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
    let is_svg = is_svg_bytes(input);
    let mut img = if is_svg {
        decode_svg_to_image(input, opts.max_width, opts.max_height)?
    } else {
        image::load_from_memory(input)
            .map_err(|e| ImageCoreError::DecodeError(e.to_string()))?
    };

    if let Some(deg) = opts.rotate_deg {
        match deg % 360 {
            0 => {}
            90 => img = img.rotate90(),
            180 => img = img.rotate180(),
            270 => img = img.rotate270(),
            other => {
                return Err(ImageCoreError::InvalidInput(format!(
                    "Unsupported rotate_deg: {other} (allowed: 0, 90, 180, 270)"
                )))
            }
        }
    }

    if opts.flip_horizontal {
        img = img.fliph();
    }
    if opts.flip_vertical {
        img = img.flipv();
    }

    if !is_svg {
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
        ImageFormatTarget::Bmp => {
            let rgb = DynamicImage::ImageRgb8(img.to_rgb8());
            rgb.write_to(&mut Cursor::new(&mut buf), ImageFormat::Bmp)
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
            rotate_deg: None,
            flip_horizontal: false,
            flip_vertical: false,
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
                rotate_deg: None,
                flip_horizontal: false,
                flip_vertical: false,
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
                rotate_deg: None,
                flip_horizontal: false,
                flip_vertical: false,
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
                rotate_deg: None,
                flip_horizontal: false,
                flip_vertical: false,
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
                rotate_deg: None,
                flip_horizontal: false,
                flip_vertical: false,
            },
        )
        .expect("resize png");
        assert_eq!(out.width, 16);
        assert_eq!(out.height, 16);
    }

    #[test]
    fn test_convert_png_to_tiff() {
        let png = make_sample_png(32, 24);
        let out = convert_image(
            &png,
            &ConvertOptions {
                target_format: ImageFormatTarget::Tiff,
                quality: 90,
                max_width: None,
                max_height: None,
                rotate_deg: None,
                flip_horizontal: false,
                flip_vertical: false,
            },
        )
        .expect("png to tiff");
        assert_eq!(out.mime_type, "image/tiff");
        assert_eq!(image::guess_format(&out.bytes).unwrap(), ImageFormat::Tiff);
        assert_eq!(out.width, 32);
        assert_eq!(out.height, 24);
    }

    #[test]
    fn test_convert_png_to_bmp() {
        let png = make_sample_png(20, 20);
        let out = convert_image(
            &png,
            &ConvertOptions {
                target_format: ImageFormatTarget::Bmp,
                quality: 90,
                max_width: None,
                max_height: None,
                rotate_deg: None,
                flip_horizontal: false,
                flip_vertical: false,
            },
        )
        .expect("png to bmp");
        assert_eq!(out.mime_type, "image/bmp");
        assert_eq!(image::guess_format(&out.bytes).unwrap(), ImageFormat::Bmp);
    }

    #[test]
    fn test_convert_svg_to_png() {
        let svg = br##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="#8B5CF6"/></svg>"##;
        let info = inspect_image(svg).expect("inspect svg");
        assert_eq!(info.format, "svg");
        assert_eq!(info.width, 100);
        assert_eq!(info.height, 50);

        let out = convert_image(
            svg,
            &ConvertOptions {
                target_format: ImageFormatTarget::Png,
                quality: 90,
                max_width: Some(200),
                max_height: None,
                rotate_deg: None,
                flip_horizontal: false,
                flip_vertical: false,
            },
        )
        .expect("svg to png");
        assert_eq!(out.mime_type, "image/png");
        assert_eq!(out.width, 200);
        assert_eq!(out.height, 100);
    }

    #[test]
    fn test_rotate_and_flip() {
        let png = make_sample_png(32, 16);
        let out = convert_image(
            &png,
            &ConvertOptions {
                target_format: ImageFormatTarget::Png,
                quality: 90,
                max_width: None,
                max_height: None,
                rotate_deg: Some(90),
                flip_horizontal: true,
                flip_vertical: false,
            },
        )
        .expect("rotate and flip");
        assert_eq!(out.width, 16);
        assert_eq!(out.height, 32);
    }
}
