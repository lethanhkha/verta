import { zipSync } from 'fflate';
import { invokeTauri, isTauriDesktop } from './engineClient';

export type ImageTargetFormat = 'webp' | 'png' | 'jpeg' | 'avif' | 'bmp' | 'tiff' | 'ico';
export type ImageProcessingEngine = 'rust-native' | 'browser-canvas';
export type WatermarkPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' | 'center';

export interface ImageWatermarkOptions {
  text: string;
  position: WatermarkPosition;
  opacity: number; // 0..100
}

export interface ImageStudioOptions {
  targetFormat: ImageTargetFormat;
  quality: number;
  maxWidth?: number;
  rotateDeg?: 0 | 90 | 180 | 270;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  watermark?: ImageWatermarkOptions;
}

export interface ImageStudioResult {
  blob: Blob;
  url: string;
  originalUrl: string;
  filename: string;
  width: number;
  height: number;
  originalSize: number;
  outputSize: number;
  savedPercent: number;
  mimeType: string;
  engine: ImageProcessingEngine;
}

interface NativeConvertResponse {
  bytes_base64: string;
  width: number;
  height: number;
  original_size: number;
  output_size: number;
  mime_type: string;
  engine?: string;
}

const SUPPORTED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.ico',
  '.avif',
  '.svg',
  '.tif',
  '.tiff',
  '.heic',
  '.heif',
]);

export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return true;
  }
  const dot = file.name.lastIndexOf('.');
  if (dot < 0) return false;
  return SUPPORTED_EXTENSIONS.has(file.name.slice(dot).toLowerCase());
}

export function isHeicFile(file: File): boolean {
  const mime = file.type.toLowerCase();
  if (mime === 'image/heic' || mime === 'image/heif') return true;
  const lowerName = file.name.toLowerCase();
  return lowerName.endsWith('.heic') || lowerName.endsWith('.heif');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function decodeHeicToPngBlob(file: File): Promise<Blob> {
  const { heicTo } = await import('heic-to');
  const converted = await heicTo({
    blob: file,
    type: 'image/png',
  });
  return converted;
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Trình duyệt không thể mã hóa ảnh sang định dạng này.'));
        }
      },
      mimeType,
      quality,
    );
  });
}

function buildIcoFromPng(pngBytes: Uint8Array, width: number, height: number): Blob {
  const header = new Uint8Array(22 + pngBytes.byteLength);
  const view = new DataView(header.buffer);

  // ICONDIR (6 bytes)
  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, 1, true);

  // ICONDIRENTRY (16 bytes)
  header[6] = width >= 256 ? 0 : width;
  header[7] = height >= 256 ? 0 : height;
  header[8] = 0;
  header[9] = 0;
  view.setUint16(10, 1, true);
  view.setUint16(12, 32, true);
  view.setUint32(14, pngBytes.byteLength, true);
  view.setUint32(18, 22, true);

  header.set(pngBytes, 22);
  return new Blob([header], { type: 'image/x-icon' });
}

function buildBmpFromImageData(imageData: ImageData): Blob {
  const { width, height, data } = imageData;
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // BITMAPFILEHEADER (14 bytes)
  bytes[0] = 0x42; // 'B'
  bytes[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, pixelArraySize, true);

  // Pixel data (bottom-up BGR)
  for (let y = 0; y < height; y += 1) {
    const srcY = height - 1 - y;
    const rowOffset = 54 + y * rowSize;
    for (let x = 0; x < width; x += 1) {
      const srcIdx = (srcY * width + x) * 4;
      const dstIdx = rowOffset + x * 3;
      bytes[dstIdx] = data[srcIdx + 2]; // B
      bytes[dstIdx + 1] = data[srcIdx + 1]; // G
      bytes[dstIdx + 2] = data[srcIdx]; // R
    }
  }

  return new Blob([buffer], { type: 'image/bmp' });
}

async function loadDrawable(blob: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  try {
    const bitmap = await createImageBitmap(blob);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    };
  } catch {
    // Fallback for SVG or formats that createImageBitmap declines on some engines
    const tempUrl = URL.createObjectURL(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || img.width || 512;
        const h = img.naturalHeight || img.height || 512;
        resolve({
          source: img,
          width: w,
          height: h,
          cleanup: () => URL.revokeObjectURL(tempUrl),
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(tempUrl);
        reject(new Error('Không thể giải mã tệp ảnh này trên trình duyệt.'));
      };
      img.src = tempUrl;
    });
  }
}

function drawWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  watermark: ImageWatermarkOptions,
): void {
  const text = watermark.text.trim();
  if (!text) return;

  const fontSize = Math.max(14, Math.round(Math.min(width, height) * 0.045));
  const padding = Math.max(16, Math.round(fontSize * 0.8));
  const opacity = Math.min(1, Math.max(0.1, watermark.opacity / 100));

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = Math.max(4, Math.round(fontSize * 0.25));
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2;

  let x = padding;
  let y = height - padding;

  if (watermark.position === 'bottom-right') {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    x = width - padding;
    y = height - padding;
  } else if (watermark.position === 'bottom-left') {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    x = padding;
    y = height - padding;
  } else if (watermark.position === 'top-right') {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    x = width - padding;
    y = padding;
  } else if (watermark.position === 'top-left') {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    x = padding;
    y = padding;
  } else {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    x = width / 2;
    y = height / 2;
  }

  ctx.fillText(text, x, y);
  ctx.restore();
}

export async function processImageLocally(
  file: File,
  options: ImageStudioOptions,
): Promise<ImageStudioResult> {
  const rotateDeg = options.rotateDeg ?? 0;
  const flipH = Boolean(options.flipHorizontal);
  const flipV = Boolean(options.flipVertical);
  const hasWatermark = Boolean(options.watermark?.text.trim());

  let workingBlob: Blob = file;
  let decodedHeic = false;
  if (isHeicFile(file)) {
    workingBlob = await decodeHeicToPngBlob(file);
    decodedHeic = true;
  }

  const originalUrl = URL.createObjectURL(workingBlob);
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
  const ext = options.targetFormat === 'jpeg' ? 'jpg' : options.targetFormat;

  try {
    const canUseRustNative =
      isTauriDesktop() &&
      !hasWatermark &&
      options.targetFormat !== 'avif' &&
      file.type !== 'image/gif';

    if (canUseRustNative) {
      try {
        const inputBuffer = await workingBlob.arrayBuffer();
        const inputBase64 = arrayBufferToBase64(inputBuffer);
        const nativeRes = await invokeTauri<NativeConvertResponse>('convert_image_bytes_native', {
          inputBase64,
          targetFormat: options.targetFormat,
          quality: Math.min(100, Math.max(10, Math.round(options.quality))),
          maxWidth: options.maxWidth && options.maxWidth > 0 ? Math.round(options.maxWidth) : null,
          maxHeight: null,
          rotateDeg,
          flipHorizontal: flipH,
          flipVertical: flipV,
        });

        const blob = base64ToBlob(nativeRes.bytes_base64, nativeRes.mime_type);
        const originalSize = file.size || nativeRes.original_size;
        const outputSize = nativeRes.output_size || blob.size;
        const savedPercent =
          originalSize > 0 ? Math.round(((originalSize - outputSize) / originalSize) * 100) : 0;

        return {
          blob,
          url: URL.createObjectURL(blob),
          originalUrl,
          filename: `${baseName}.${ext}`,
          width: nativeRes.width,
          height: nativeRes.height,
          originalSize,
          outputSize,
          savedPercent,
          mimeType: nativeRes.mime_type,
          engine: 'rust-native',
        };
      } catch (err) {
        console.warn('Verta Rust native image conversion failed, falling back to Canvas:', err);
      }
    }

    if (options.targetFormat === 'tiff') {
      throw new Error(
        'Định dạng xuất TIFF hiện hỗ trợ trên Verta Desktop (Rust Native). Trên Web vui lòng chọn PNG, WebP hoặc JPEG.',
      );
    }

    const drawable = await loadDrawable(workingBlob);
    try {
      const swapDims = rotateDeg === 90 || rotateDeg === 270;
      let targetW = swapDims ? drawable.height : drawable.width;
      let targetH = swapDims ? drawable.width : drawable.height;

      if (options.maxWidth && options.maxWidth > 0 && targetW > options.maxWidth) {
        const ratio = options.maxWidth / targetW;
        targetW = Math.max(1, Math.round(options.maxWidth));
        targetH = Math.max(1, Math.round(targetH * ratio));
      }

      if (options.targetFormat === 'ico' && (targetW > 256 || targetH > 256)) {
        const ratio = Math.min(256 / targetW, 256 / targetH);
        targetW = Math.max(1, Math.round(targetW * ratio));
        targetH = Math.max(1, Math.round(targetH * ratio));
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Không khởi tạo được Canvas 2D.');
      }

      if (options.targetFormat === 'jpeg' || options.targetFormat === 'bmp') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }

      ctx.save();
      ctx.translate(targetW / 2, targetH / 2);
      if (rotateDeg !== 0) {
        ctx.rotate((rotateDeg * Math.PI) / 180);
      }
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      const drawW = swapDims ? targetH : targetW;
      const drawH = swapDims ? targetW : targetH;
      ctx.drawImage(drawable.source, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      if (hasWatermark && options.watermark) {
        drawWatermark(ctx, targetW, targetH, options.watermark);
      }

      let blob: Blob;
      let mimeType: string;

      if (options.targetFormat === 'ico') {
        const pngBlob = await canvasToBlob(canvas, 'image/png');
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        blob = buildIcoFromPng(pngBytes, targetW, targetH);
        mimeType = 'image/x-icon';
      } else if (options.targetFormat === 'bmp') {
        const imgData = ctx.getImageData(0, 0, targetW, targetH);
        blob = buildBmpFromImageData(imgData);
        mimeType = 'image/bmp';
      } else {
        mimeType =
          options.targetFormat === 'webp'
            ? 'image/webp'
            : options.targetFormat === 'jpeg'
              ? 'image/jpeg'
              : options.targetFormat === 'avif'
                ? 'image/avif'
                : 'image/png';
        const q =
          options.targetFormat === 'png'
            ? undefined
            : Math.min(1, Math.max(0.1, options.quality / 100));
        blob = await canvasToBlob(canvas, mimeType, q);

        if (options.targetFormat === 'avif' && blob.type !== 'image/avif') {
          throw new Error(
            'Trình duyệt hiện tại chưa hỗ trợ mã hóa AVIF. Vui lòng chọn WebP để nén tối ưu tương đương.',
          );
        }
      }

      const originalSize = decodedHeic ? file.size : file.size;
      const outputSize = blob.size;
      const savedPercent =
        originalSize > 0 ? Math.round(((originalSize - outputSize) / originalSize) * 100) : 0;

      return {
        blob,
        url: URL.createObjectURL(blob),
        originalUrl,
        filename: `${baseName}.${ext}`,
        width: targetW,
        height: targetH,
        originalSize,
        outputSize,
        savedPercent,
        mimeType,
        engine: 'browser-canvas',
      };
    } finally {
      drawable.cleanup();
    }
  } catch (err) {
    URL.revokeObjectURL(originalUrl);
    throw err;
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadResultsAsZip(
  results: ImageStudioResult[],
  zipName?: string,
): Promise<void> {
  const files: Record<string, Uint8Array> = {};
  const usedNames = new Map<string, number>();

  for (const item of results) {
    let name = item.filename;
    const count = usedNames.get(name) ?? 0;
    if (count > 0) {
      const dot = name.lastIndexOf('.');
      if (dot > 0) {
        name = `${name.slice(0, dot)}-${count + 1}${name.slice(dot)}`;
      } else {
        name = `${name}-${count + 1}`;
      }
    }
    usedNames.set(item.filename, count + 1);
    files[name] = new Uint8Array(await item.blob.arrayBuffer());
  }

  const zipped = zipSync(files, { level: 6 });
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const zipBlob = new Blob([copy], { type: 'application/zip' });
  const fallbackName = `verta-images-${new Date().toISOString().slice(0, 10)}.zip`;
  downloadBlob(zipBlob, zipName || fallbackName);
}
