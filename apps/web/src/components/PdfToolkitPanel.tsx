import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DesktopUpsellBanner, type OversizedFileInfo } from './DesktopUpsellBanner';
import {
  compressPdf,
  formatBytes,
  imagesToPdf,
  mergePdfs,
  pdfToImages,
  resolveApiUrl,
  type PdfSingleOutputResponse,
  type PdfToImagesResponse,
} from '../lib/engineClient';

type ToolkitTab = 'merge' | 'compress' | 'pdf-to-img' | 'img-to-pdf';

interface PdfToolkitPanelProps {
  isDesktopApp: boolean;
  maxFileMb: number;
  onCloudCompleted: () => void;
  onNotify: (message: string) => void;
}

const TABS: { id: ToolkitTab; label: string }[] = [
  { id: 'merge', label: 'Gộp PDF' },
  { id: 'compress', label: 'Nén PDF' },
  { id: 'pdf-to-img', label: 'PDF → Ảnh' },
  { id: 'img-to-pdf', label: 'Ảnh → PDF' },
];

export function PdfToolkitPanel({
  isDesktopApp,
  maxFileMb,
  onCloudCompleted,
  onNotify,
}: PdfToolkitPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<ToolkitTab>('merge');
  const [files, setFiles] = useState<File[]>([]);
  const [oversizedFiles, setOversizedFiles] = useState<OversizedFileInfo[]>([]);
  const [outputName, setOutputName] = useState('verta_output.pdf');
  const [compressLevel, setCompressLevel] = useState<'light' | 'balanced' | 'strong'>('balanced');
  const [imageFormat, setImageFormat] = useState<'png' | 'jpeg'>('png');
  const [dpi, setDpi] = useState(150);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [singleResult, setSingleResult] = useState<PdfSingleOutputResponse | null>(null);
  const [imagesResult, setImagesResult] = useState<PdfToImagesResponse | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const resetResults = () => {
    setError(null);
    setSingleResult(null);
    setImagesResult(null);
  };

  const switchTab = (next: ToolkitTab) => {
    setTab(next);
    setFiles([]);
    setOversizedFiles([]);
    resetResults();
    if (next === 'merge') setOutputName('merged.pdf');
    if (next === 'img-to-pdf') setOutputName('images.pdf');
  };

  const moveFile = (index: number, delta: -1 | 1) => {
    setFiles((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRun = async () => {
    if (files.length === 0) return;

    const maxBytes = !isDesktopApp && maxFileMb > 0 ? maxFileMb * 1024 * 1024 : 0;
    const tooLarge = maxBytes > 0 ? files.filter((f) => f.size > maxBytes) : [];
    if (tooLarge.length > 0) {
      setOversizedFiles(tooLarge.map((f) => ({ name: f.name, size: f.size })));
      resetResults();
      return;
    }

    setOversizedFiles([]);
    resetResults();
    setProcessing(true);
    try {
      if (tab === 'merge') {
        if (files.length < 2) {
          setError('Cần chọn ít nhất 2 tệp PDF để gộp.');
          return;
        }
        const res = await mergePdfs(files, outputName.trim() || 'merged.pdf');
        setSingleResult(res);
        onCloudCompleted();
        onNotify(res.message || 'Gộp PDF thành công.');
      } else if (tab === 'compress') {
        const res = await compressPdf(files[0], compressLevel);
        setSingleResult(res);
        onCloudCompleted();
        onNotify(res.message || 'Nén PDF thành công.');
      } else if (tab === 'pdf-to-img') {
        const res = await pdfToImages(files[0], imageFormat, dpi);
        setImagesResult(res);
        onCloudCompleted();
        onNotify(res.message || 'Xuất ảnh từ PDF thành công.');
      } else if (tab === 'img-to-pdf') {
        const res = await imagesToPdf(files, outputName.trim() || 'images.pdf');
        setSingleResult(res);
        onCloudCompleted();
        onNotify(res.message || 'Tạo PDF từ ảnh thành công.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xử lý thất bại.');
    } finally {
      setProcessing(false);
    }
  };

  const accept =
    tab === 'img-to-pdf' ? 'image/*' : '.pdf,application/pdf';
  const multiple = tab === 'merge' || tab === 'img-to-pdf';

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Gộp / Nén / Ảnh PDF
        </h1>
        <p className="text-sm text-[#94A3B8]">
          Bộ công cụ PDF Giai đoạn 1: gộp nhiều file, nén dung lượng thông minh, và chuyển đổi PDF ↔ Ảnh.
        </p>
      </div>

      {/* Sub-tab Switcher */}
      <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-[#141821] border border-white/[0.08]">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => switchTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              tab === t.id ? 'bg-[#8B5CF6] text-white' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Workspace Card */}
      <div className="rounded-2xl studio-glass p-5 space-y-4">
        <input
          ref={fileInputRef}
          type="file"
          multiple={multiple}
          accept={accept}
          onChange={(e) => {
            const picked = e.target.files ? Array.from(e.target.files) : [];
            if (picked.length > 0) {
              const maxBytes = !isDesktopApp && maxFileMb > 0 ? maxFileMb * 1024 * 1024 : 0;
              const tooLarge = maxBytes > 0 ? picked.filter((f) => f.size > maxBytes) : [];
              const allowed = maxBytes > 0 ? picked.filter((f) => f.size <= maxBytes) : picked;

              if (tooLarge.length > 0) {
                setOversizedFiles(tooLarge.map((f) => ({ name: f.name, size: f.size })));
              } else {
                setOversizedFiles([]);
              }

              if (allowed.length > 0) {
                setFiles((prev) => (multiple ? [...prev, ...allowed] : [allowed[0]]));
              }
              resetResults();
            }
            e.target.value = '';
          }}
          className="hidden"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-[#CBD5E1] tabular-nums">
            {files.length > 0
              ? `Đã chọn ${files.length} tệp`
              : multiple
                ? tab === 'merge'
                  ? 'Chọn từ 2 tệp PDF trở lên'
                  : 'Chọn một hoặc nhiều ảnh'
                : 'Chọn 1 tệp PDF'}
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.10] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{multiple ? 'Thêm tệp' : 'Chọn tệp PDF'}</span>
          </button>
        </div>

        {/* File list with reorder for merge / img-to-pdf */}
        {files.length > 0 && (
          <div className="rounded-xl bg-[#0F1219] border border-white/[0.08] divide-y divide-white/[0.06] max-h-60 overflow-y-auto">
            {files.map((f, idx) => (
              <div key={`${f.name}-${idx}`} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[#64748B] tabular-nums w-5">{idx + 1}.</span>
                  <span className="text-[#F8FAFC] truncate">{f.name}</span>
                  <span className="text-[#94A3B8] tabular-nums shrink-0">{formatBytes(f.size)}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {multiple && (
                    <>
                      <button
                        type="button"
                        onClick={() => moveFile(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Lên"
                        className="p-1 rounded text-[#94A3B8] hover:text-[#F8FAFC] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveFile(idx, 1)}
                        disabled={idx === files.length - 1}
                        aria-label="Xuống"
                        className="p-1 rounded text-[#94A3B8] hover:text-[#F8FAFC] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    aria-label="Xóa"
                    className="p-1 rounded text-[#94A3B8] hover:text-[#FCA5A5]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Options per tab */}
        {(tab === 'merge' || tab === 'img-to-pdf') && (
          <div className="space-y-1.5 max-w-sm">
            <label htmlFor="toolkit-output-name" className="block text-xs font-medium text-[#CBD5E1]">
              Tên tệp xuất
            </label>
            <input
              id="toolkit-output-name"
              type="text"
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
              className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
        )}

        {tab === 'compress' && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[#CBD5E1]">Mức độ nén</div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'light', label: 'Nhẹ (giữ nét gốc)' },
                  { id: 'balanced', label: 'Cân bằng (khuyên dùng)' },
                  { id: 'strong', label: 'Mạnh (giảm tối đa)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCompressLevel(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    compressLevel === opt.id
                      ? 'bg-[#8B5CF6]/20 text-[#E9D5FF] border-[#8B5CF6]/50'
                      : 'bg-[#0F1219] text-[#94A3B8] border-white/[0.08] hover:text-[#F8FAFC]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'pdf-to-img' && (
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0F1219] border border-white/[0.08]">
              {(['png', 'jpeg'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setImageFormat(fmt)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium uppercase ${
                    imageFormat === fmt ? 'bg-[#8B5CF6] text-white' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0F1219] border border-white/[0.08]">
              {[150, 200, 300].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDpi(val)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium tabular-nums ${
                    dpi === val ? 'bg-[#8B5CF6] text-white' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {val} DPI
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={files.length === 0 || processing}
          onClick={handleRun}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white transition-colors"
        >
          {processing && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{processing ? 'Đang xử lý…' : 'Thực hiện ngay'}</span>
        </button>
      </div>

      <DesktopUpsellBanner
        oversizedFiles={oversizedFiles}
        maxFileMb={maxFileMb}
        onDismiss={() => setOversizedFiles([])}
      />

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#FCA5A5] flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {singleResult && singleResult.success && singleResult.download_url && (
        <div className="rounded-2xl studio-glass p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="h-5 w-5 text-[#10B981] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#F8FAFC] truncate">{singleResult.filename}</div>
              <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5 flex flex-wrap items-center gap-2">
                {singleResult.page_count !== undefined && <span>{singleResult.page_count} trang</span>}
                {singleResult.original_size !== undefined && singleResult.output_size !== undefined ? (
                  <span>
                    {formatBytes(singleResult.original_size)} → {formatBytes(singleResult.output_size)}
                  </span>
                ) : (
                  singleResult.size_bytes !== undefined && <span>{formatBytes(singleResult.size_bytes)}</span>
                )}
                {singleResult.saved_percent !== undefined && singleResult.saved_percent > 0 && (
                  <span className="text-[#10B981] font-medium">-{singleResult.saved_percent}%</span>
                )}
              </div>
            </div>
          </div>
          <a
            href={resolveApiUrl(singleResult.download_url)}
            download
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Tải về</span>
          </a>
        </div>
      )}

      {imagesResult && imagesResult.items && imagesResult.items.length > 0 && (
        <div className="rounded-2xl studio-glass overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
            <span className="text-xs font-medium text-[#F8FAFC] tabular-nums">
              Đã xuất {imagesResult.items.length} ảnh từ PDF
            </span>
            {imagesResult.batch_id && (
              <a
                href={resolveApiUrl(`/api/download-batch-zip/${imagesResult.batch_id}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải tất cả .ZIP</span>
              </a>
            )}
          </div>
          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {imagesResult.items.map((item) => (
              <div
                key={item.relative_path}
                className="rounded-lg bg-[#0F1219] border border-white/[0.08] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setPreviewUrl(item.preview_url)}
                  className="block w-full aspect-[4/3] bg-[#0B0D12] overflow-hidden"
                >
                  <img
                    src={resolveApiUrl(item.preview_url)}
                    alt={item.filename}
                    className="w-full h-full object-cover hover:scale-[1.03] transition-transform"
                  />
                </button>
                <div className="flex items-center justify-between gap-1.5 px-2.5 py-2 text-[11px]">
                  <span className="truncate text-[#CBD5E1]">{item.filename}</span>
                  <a
                    href={resolveApiUrl(item.download_url)}
                    download
                    title={formatBytes(item.size_bytes)}
                    className="p-1 rounded text-[#C4B5FD] hover:bg-[#8B5CF6]/20 shrink-0"
                  >
                    <Download className="h-3 w-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {previewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Đóng xem trước"
            onClick={() => setPreviewUrl(null)}
            className="fixed inset-0 bg-[#0B0D12]/85 backdrop-blur-md"
          />
          <div className="relative z-10 max-w-4xl max-h-[85vh] rounded-2xl bg-[#141821] border border-white/[0.10] p-3 flex flex-col gap-2">
            <div className="flex items-center justify-end gap-2">
              <a
                href={resolveApiUrl(previewUrl)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Mở tab mới</span>
              </a>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                aria-label="Đóng"
                className="p-1 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={resolveApiUrl(previewUrl)}
              alt="Xem trước trang PDF"
              className="max-h-[72vh] w-auto object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
}
