import { invokeTauri, isTauriDesktop } from './engineClient';

export type ImageTargetFormat = 'webp' | 'png' | 'jpeg' | 'ico';
export type ImageProcessingEngine = 'rust-native' | 'browser-canvas';

export interface ImageStudioOptions {
  targetFormat: ImageTargetFormat;
  quality: number;
  maxWidth?: number;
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
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = 1 (icon)
  view.setUint16(4, 1, true); // image count

  // ICONDIRENTRY (16 bytes)
  header[6] = width >= 256 ? 0 : width;
  header[7] = height >= 256 ? 0 : height;
  header[8] = 0; // palette colors
  header[9] = 0; // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, pngBytes.byteLength, true);
  view.setUint32(18, 22, true); // offset to image data

  header.set(pngBytes, 22);
  return new Blob([header], { type: 'image/x-icon' });
}

export async function processImageLocally(
  file: File,
  options: ImageStudioOptions,
): Promise<ImageStudioResult> {
  const originalUrl = URL.createObjectURL(file);
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
  const ext = options.targetFormat === 'jpeg' ? 'jpg' : options.targetFormat;

  try {
    if (isTauriDesktop() && file.type !== 'image/gif') {
      try {
        const inputBuffer = await file.arrayBuffer();
        const inputBase64 = arrayBufferToBase64(inputBuffer);
        const nativeRes = await invokeTauri<NativeConvertResponse>('convert_image_bytes_native', {
          inputBase64,
          targetFormat: options.targetFormat,
          quality: Math.min(100, Math.max(10, Math.round(options.quality))),
          maxWidth: options.maxWidth && options.maxWidth > 0 ? Math.round(options.maxWidth) : null,
          maxHeight: null,
        });

        const blob = base64ToBlob(nativeRes.bytes_base64, nativeRes.mime_type);
        const originalSize = nativeRes.original_size || file.size;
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

    const bitmap = await createImageBitmap(file);
    try {
      let targetW = bitmap.width;
      let targetH = bitmap.height;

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

      if (options.targetFormat === 'jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);

      let blob: Blob;
      let mimeType: string;

      if (options.targetFormat === 'ico') {
        const pngBlob = await canvasToBlob(canvas, 'image/png');
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        blob = buildIcoFromPng(pngBytes, targetW, targetH);
        mimeType = 'image/x-icon';
      } else {
        mimeType =
          options.targetFormat === 'webp'
            ? 'image/webp'
            : options.targetFormat === 'jpeg'
              ? 'image/jpeg'
              : 'image/png';
        const q = options.targetFormat === 'png' ? undefined : Math.min(1, Math.max(0.1, options.quality / 100));
        blob = await canvasToBlob(canvas, mimeType, q);
      }

      const originalSize = file.size;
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
      bitmap.close();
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
