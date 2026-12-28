import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  Columns2,
  Cpu,
  Download,
  FileImage,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  RotateCw,
  ShieldCheck,
  Stamp,
  Trash2,
  Upload,
} from 'lucide-react';
import { BeforeAfterSlider } from './BeforeAfterSlider';
import { formatBytes } from '../lib/engineClient';
import {
  downloadBlob,
  downloadResultsAsZip,
  isSupportedImageFile,
  processImageLocally,
  type ImageStudioResult,
  type ImageTargetFormat,
  type WatermarkPosition,
} from '../lib/imageStudioEngine';

interface ImageStudioPanelProps {
  isDesktopApp?: boolean;
}

type PresetId = 'custom' | 'web' | 'shopee' | 'social' | 'favicon';

interface PresetConfig {
  id: PresetId;
  label: string;
  targetFormat?: ImageTargetFormat;
  quality?: number;
  maxWidth?: string;
}

const PRESET_OPTIONS: PresetConfig[] = [
  { id: 'custom', label: 'Tùy chỉnh' },
  { id: 'web', label: 'Web tối ưu', targetFormat: 'webp', quality: 82, maxWidth: '1920' },
  { id: 'shopee', label: 'Shopee / TMĐT', targetFormat: 'jpeg', quality: 88, maxWidth: '1200' },
  { id: 'social', label: 'MXH HD', targetFormat: 'jpeg', quality: 85, maxWidth: '2048' },
  { id: 'favicon', label: 'Favicon (256px)', targetFormat: 'ico', quality: 100, maxWidth: '256' },
];

const BASE_FORMAT_OPTIONS: { id: ImageTargetFormat; label: string; desktopOnly?: boolean }[] = [
  { id: 'webp', label: 'WebP' },
  { id: 'png', label: 'PNG' },
  { id: 'jpeg', label: 'JPEG' },
  { id: 'avif', label: 'AVIF' },
  { id: 'bmp', label: 'BMP' },
  { id: 'tiff', label: 'TIFF', desktopOnly: true },
  { id: 'ico', label: 'ICO (≤256)' },
];

const WATERMARK_POSITIONS: { id: WatermarkPosition; label: string }[] = [
  { id: 'bottom-right', label: 'Phải dưới' },
  { id: 'bottom-left', label: 'Trái dưới' },
  { id: 'top-right', label: 'Phải trên' },
  { id: 'top-left', label: 'Trái trên' },
  { id: 'center', label: 'Giữa ảnh' },
];

const LOSSLESS_FORMATS: ImageTargetFormat[] = ['png', 'bmp', 'tiff', 'ico'];

export function ImageStudioPanel({ isDesktopApp = false }: ImageStudioPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<ImageStudioResult[]>([]);

  const [preset, setPreset] = useState<PresetId>('custom');
  const [targetFormat, setTargetFormat] = useState<ImageTargetFormat>('webp');
  const [quality, setQuality] = useState(85);
  const [maxWidth, setMaxWidth] = useState<string>('');
  const [rotateDeg, setRotateDeg] = useState<0 | 90 | 180 | 270>(0);
  const [flipHorizontal, setFlipHorizontal] = useState(false);
  const [flipVertical, setFlipVertical] = useState(false);

  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [watermarkText, setWatermarkText] = useState('');
  const [watermarkPosition, setWatermarkPosition] = useState<WatermarkPosition>('bottom-right');
  const [watermarkOpacity, setWatermarkOpacity] = useState(55);

  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<ImageStudioResult[]>([]);
  const [compareItem, setCompareItem] = useState<ImageStudioResult | null>(null);

  const formatOptions = BASE_FORMAT_OPTIONS.filter((opt) => !opt.desktopOnly || isDesktopApp);

  useEffect(() => {
    resultsRef.current = results;
  }, [results]);

  useEffect(() => {
    return () => {
      resultsRef.current.forEach((r) => {
        URL.revokeObjectURL(r.url);
        URL.revokeObjectURL(r.originalUrl);
      });
    };
  }, []);

  const applyPreset = (cfg: PresetConfig) => {
    setPreset(cfg.id);
    if (cfg.targetFormat) setTargetFormat(cfg.targetFormat);
    if (cfg.quality !== undefined) setQuality(cfg.quality);
    if (cfg.maxWidth !== undefined) setMaxWidth(cfg.maxWidth);
  };

  const handleRotateStep = () => {
    setRotateDeg((prev) => ((prev + 90) % 360) as 0 | 90 | 180 | 270);
  };

  const handleFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter(isSupportedImageFile);
    if (list.length === 0) {
      setError('Vui lòng chọn tệp ảnh hợp lệ (PNG, JPG, WebP, HEIC, AVIF, SVG, TIFF, BMP, GIF).');
      return;
    }

    setError(null);
    setProcessing(true);
    const parsedWidth = maxWidth.trim() ? Number(maxWidth) : undefined;
    const validMaxWidth =
      parsedWidth && Number.isFinite(parsedWidth) && parsedWidth > 0 ? parsedWidth : undefined;

    try {
      const processed: ImageStudioResult[] = [];
      for (const file of list) {
        const out = await processImageLocally(file, {
          targetFormat,
          quality,
          maxWidth: validMaxWidth,
          rotateDeg,
          flipHorizontal,
          flipVertical,
          watermark:
            watermarkEnabled && watermarkText.trim()
              ? {
                  text: watermarkText.trim(),
                  position: watermarkPosition,
                  opacity: watermarkOpacity,
                }
              : undefined,
        });
        processed.push(out);
      }
      setResults((prev) => [...processed, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý ảnh trên máy bạn.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const handleDownloadAll = async () => {
    if (results.length === 0) return;
    if (results.length === 1) {
      downloadBlob(results[0].blob, results[0].filename);
      return;
    }
    setZipping(true);
    try {
      await downloadResultsAsZip(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo tệp ZIP cục bộ.');
    } finally {
      setZipping(false);
    }
  };

  const clearAll = () => {
    results.forEach((r) => {
      URL.revokeObjectURL(r.url);
      URL.revokeObjectURL(r.originalUrl);
    });
    setCompareItem(null);
    setResults([]);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Image Studio
            </h1>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#10B981]/12 text-[#6EE7B7] border border-[#10B981]/25">
              {isDesktopApp ? <Cpu className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
              <span>{isDesktopApp ? 'Rust Native • 0 upload' : '100% Local • 0 upload'}</span>
            </span>
          </div>
          <p className="text-sm text-[#94A3B8]">
            Chuyển đổi, nén & đóng dấu ảnh ngay trên máy bạn — hỗ trợ HEIC (iPhone), AVIF, SVG, TIFF, BMP, WebP, PNG, JPEG, ICO.
          </p>
        </div>
      </div>

      {/* 1-Click Presets */}
      <div className="flex flex-wrap items-center gap-1.5">
        {PRESET_OPTIONS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => applyPreset(p)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
              preset === p.id
                ? 'bg-[#8B5CF6]/20 text-[#E9D5FF] border-[#8B5CF6]/50'
                : 'bg-[#141821] text-[#94A3B8] border-white/[0.08] hover:text-[#F8FAFC] hover:border-white/[0.16]'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Controls Bar */}
      <div className="rounded-2xl studio-glass p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[#CBD5E1]">Định dạng đích</div>
            <div className="flex flex-wrap gap-1.5">
              {formatOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPreset('custom');
                    setTargetFormat(opt.id);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    targetFormat === opt.id
                      ? 'bg-[#8B5CF6] text-white'
                      : 'bg-[#0F1219] text-[#94A3B8] border border-white/[0.08] hover:text-[#F8FAFC]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#CBD5E1]">Chất lượng nén</span>
              <span className="tabular-nums text-[#F8FAFC]">{quality}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              step={1}
              value={quality}
              disabled={LOSSLESS_FORMATS.includes(targetFormat)}
              onChange={(e) => {
                setPreset('custom');
                setQuality(Number(e.target.value));
              }}
              className="w-full accent-[#8B5CF6] disabled:opacity-40"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="img-max-width" className="block text-xs font-medium text-[#CBD5E1]">
              Chiều rộng tối đa (px, tùy chọn)
            </label>
            <input
              id="img-max-width"
              type="number"
              min={16}
              max={8000}
              value={maxWidth}
              onChange={(e) => {
                setPreset('custom');
                setMaxWidth(e.target.value);
              }}
              placeholder="Giữ nguyên kích thước gốc"
              className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B] tabular-nums focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
        </div>

        {/* Transform & Watermark toolbar */}
        <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRotateStep}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors tabular-nums ${
              rotateDeg !== 0
                ? 'bg-[#8B5CF6]/15 text-[#DDD6FE] border-[#8B5CF6]/40'
                : 'bg-[#0F1219] text-[#CBD5E1] border-white/[0.08] hover:text-[#F8FAFC]'
            }`}
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>Xoay {rotateDeg}°</span>
          </button>

          <button
            type="button"
            onClick={() => setFlipHorizontal((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              flipHorizontal
                ? 'bg-[#8B5CF6]/15 text-[#DDD6FE] border-[#8B5CF6]/40'
                : 'bg-[#0F1219] text-[#CBD5E1] border-white/[0.08] hover:text-[#F8FAFC]'
            }`}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
            <span>Lật ngang</span>
          </button>

          <button
            type="button"
            onClick={() => setFlipVertical((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              flipVertical
                ? 'bg-[#8B5CF6]/15 text-[#DDD6FE] border-[#8B5CF6]/40'
                : 'bg-[#0F1219] text-[#CBD5E1] border-white/[0.08] hover:text-[#F8FAFC]'
            }`}
          >
            <FlipVertical2 className="h-3.5 w-3.5" />
            <span>Lật dọc</span>
          </button>

          <button
            type="button"
            onClick={() => setWatermarkEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              watermarkEnabled
                ? 'bg-[#10B981]/15 text-[#6EE7B7] border-[#10B981]/40'
                : 'bg-[#0F1219] text-[#CBD5E1] border-white/[0.08] hover:text-[#F8FAFC]'
            }`}
          >
            <Stamp className="h-3.5 w-3.5" />
            <span>Watermark chữ</span>
          </button>
        </div>

        {watermarkEnabled && (
          <div className="pt-3 border-t border-white/[0.06] grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div className="space-y-1">
              <label htmlFor="wm-text" className="block text-xs font-medium text-[#CBD5E1]">
                Nội dung đóng dấu
              </label>
              <input
                id="wm-text"
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder="Ví dụ: © Verta Shop"
                className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#8B5CF6]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="wm-position" className="block text-xs font-medium text-[#CBD5E1]">
                Vị trí
              </label>
              <select
                id="wm-position"
                value={watermarkPosition}
                onChange={(e) => setWatermarkPosition(e.target.value as WatermarkPosition)}
                className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
              >
                {WATERMARK_POSITIONS.map((pos) => (
                  <option key={pos.id} value={pos.id} className="bg-[#141821] text-[#F8FAFC]">
                    {pos.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#CBD5E1]">Độ mờ</span>
                <span className="tabular-nums text-[#F8FAFC]">{watermarkOpacity}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={90}
                step={5}
                value={watermarkOpacity}
                onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
                className="w-full accent-[#10B981]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl studio-glass p-8 text-center transition-colors ${
          dragging ? 'border-[#10B981] bg-[#10B981]/10' : 'border-dashed border-white/[0.14]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*,.heic,.heif,.avif,.svg,.tif,.tiff,.bmp,.ico"
          onChange={(e) => {
            if (e.target.files) void handleFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <div className="flex flex-col items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-[#10B981]/12 border border-[#10B981]/25 flex items-center justify-center text-[#6EE7B7]">
            {processing ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileImage className="h-5 w-5" />}
          </div>
          <p className="text-sm font-medium text-[#F8FAFC]">
            {processing
              ? 'Đang xử lý ảnh cục bộ…'
              : 'Kéo thả ảnh PNG, JPG, WebP, HEIC (iPhone), AVIF, SVG, TIFF, BMP, GIF vào đây'}
          </p>
          <button
            type="button"
            disabled={processing}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white transition-colors"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Chọn ảnh để xử lý</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#FCA5A5] flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {results.length > 0 && (
        <div className="rounded-2xl studio-glass overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.08]">
            <span className="text-xs font-medium text-[#F8FAFC] tabular-nums">
              {results.length} ảnh đã sẵn sàng
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={clearAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] bg-white/[0.04] border border-white/[0.08] transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa danh sách</span>
              </button>
              <button
                type="button"
                disabled={zipping}
                onClick={() => void handleDownloadAll()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white transition-colors"
              >
                {zipping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                <span>{results.length > 1 ? 'Tải tất cả (.ZIP)' : 'Tải về'}</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {results.map((item, idx) => (
              <div key={`${item.filename}-${idx}`} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={item.url}
                    alt={item.filename}
                    className="h-11 w-11 rounded-lg object-cover border border-white/10 shrink-0 bg-[#0F1219]"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="text-sm font-medium text-[#F8FAFC] truncate">{item.filename}</div>
                      {item.engine === 'rust-native' && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#8B5CF6]/15 text-[#DDD6FE] border border-[#8B5CF6]/30 shrink-0">
                          <Cpu className="h-2.5 w-2.5" />
                          <span>Rust</span>
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5 flex flex-wrap items-center gap-2">
                      <span>
                        {item.width}×{item.height}px
                      </span>
                      <span>
                        {formatBytes(item.originalSize)} → {formatBytes(item.outputSize)}
                      </span>
                      {item.savedPercent > 0 && (
                        <span className="text-[#10B981] font-medium">-{item.savedPercent}%</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setCompareItem(item)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.08] text-[#CBD5E1] hover:text-[#F8FAFC] hover:bg-white/[0.08] transition-colors"
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">So sánh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBlob(item.blob, item.filename)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.08] text-[#F8FAFC] hover:bg-[#8B5CF6]/20 hover:border-[#8B5CF6]/40 transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Tải về</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <BeforeAfterSlider
        item={compareItem}
        onClose={() => setCompareItem(null)}
        onDownload={(item) => downloadBlob(item.blob, item.filename)}
      />
    </div>
  );
}
