export type ImageTargetFormat = 'webp' | 'png' | 'jpeg' | 'ico';

export interface ImageStudioOptions {
  targetFormat: ImageTargetFormat;
  quality: number;
  maxWidth?: number;
}

export interface ImageStudioResult {
  blob: Blob;
  url: string;
  filename: string;
  width: number;
  height: number;
  originalSize: number;
  outputSize: number;
  savedPercent: number;
  mimeType: string;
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

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    let blob: Blob;
    let mimeType: string;
    let ext: string;

    if (options.targetFormat === 'ico') {
      const pngBlob = await canvasToBlob(canvas, 'image/png');
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
      blob = buildIcoFromPng(pngBytes, targetW, targetH);
      mimeType = 'image/x-icon';
      ext = 'ico';
    } else {
      mimeType =
        options.targetFormat === 'webp'
          ? 'image/webp'
          : options.targetFormat === 'jpeg'
            ? 'image/jpeg'
            : 'image/png';
      ext = options.targetFormat === 'jpeg' ? 'jpg' : options.targetFormat;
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
      filename: `${baseName}.${ext}`,
      width: targetW,
      height: targetH,
      originalSize,
      outputSize,
      savedPercent,
      mimeType,
    };
  } finally {
    bitmap.close();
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
