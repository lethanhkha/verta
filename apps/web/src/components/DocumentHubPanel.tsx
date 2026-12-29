import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DesktopUpsellBanner, type OversizedFileInfo } from './DesktopUpsellBanner';
import {
  convertDocument,
  fetchDocumentFormats,
  formatBytes,
  resolveApiUrl,
  type DocumentConvertResponse,
} from '../lib/engineClient';

interface DocumentHubPanelProps {
  isDesktopApp: boolean;
  maxFileMb: number;
  onCloudCompleted: () => void;
  onNotify: (msg: string) => void;
}

const FALLBACK_FORMAT_MATRIX: Record<string, string[]> = {
  '.docx': ['pdf', 'png'],
  '.doc': ['pdf', 'png'],
  '.rtf': ['pdf', 'png'],
  '.odt': ['pdf', 'png'],
  '.xlsx': ['pdf', 'png', 'csv', 'json'],
  '.xls': ['pdf', 'png', 'csv', 'json'],
  '.ods': ['pdf', 'png', 'csv', 'json'],
  '.csv': ['xlsx', 'json', 'pdf'],
  '.pptx': ['pdf', 'png'],
  '.ppt': ['pdf', 'png'],
  '.odp': ['pdf', 'png'],
  '.md': ['pdf', 'html', 'docx'],
  '.html': ['pdf', 'txt'],
  '.htm': ['pdf', 'txt'],
  '.txt': ['pdf', 'docx'],
};

const ACCEPTED_EXTENSIONS =
  '.docx,.doc,.rtf,.odt,.xlsx,.xls,.ods,.csv,.pptx,.ppt,.odp,.md,.html,.htm,.txt';

function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

export function DocumentHubPanel({
  isDesktopApp,
  maxFileMb,
  onCloudCompleted,
  onNotify,
}: DocumentHubPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const [matrix, setMatrix] = useState<Record<string, string[]>>(FALLBACK_FORMAT_MATRIX);
  const [file, setFile] = useState<File | null>(null);
  const [targetFormat, setTargetFormat] = useState<string>('pdf');
  const [dpi, setDpi] = useState(150);
  const [dragging, setDragging] = useState(false);
  const [oversizedFiles, setOversizedFiles] = useState<OversizedFileInfo[]>([]);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DocumentConvertResponse | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchDocumentFormats()
      .then((res) => {
        if (active && res.success && res.matrix && Object.keys(res.matrix).length > 0) {
          setMatrix(res.matrix);
        }
      })
      .catch(() => {
        // Keep local fallback matrix when API is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const extension = file ? getExtension(file.name) : '';
  const validFormats = extension ? matrix[extension] ?? FALLBACK_FORMAT_MATRIX[extension] ?? [] : [];

  useEffect(() => {
    if (!file) return;
    if (validFormats.length > 0 && !validFormats.includes(targetFormat)) {
      setTargetFormat(validFormats[0]);
    }
  }, [file, validFormats, targetFormat]);

  const maxBytes = !isDesktopApp && maxFileMb > 0 ? maxFileMb * 1024 * 1024 : 0;
  const isOversized = Boolean(file && maxBytes > 0 && file.size > maxBytes);

  const handlePick = (picked: File | null) => {
    if (!picked) return;
    setError(null);
    setResult(null);
    setPreviewUrl(null);

    const ext = getExtension(picked.name);
    const formats = matrix[ext] ?? FALLBACK_FORMAT_MATRIX[ext] ?? [];
    if (formats.length === 0) {
      setFile(null);
      setOversizedFiles([]);
      setError(
        'Định dạng tệp chưa được hỗ trợ. Vui lòng chọn DOCX, DOC, RTF, ODT, XLSX, XLS, ODS, CSV, PPTX, PPT, ODP, MD, HTML hoặc TXT.',
      );
      return;
    }

    setFile(picked);
    setTargetFormat(formats[0]);

    if (maxBytes > 0 && picked.size > maxBytes) {
      setOversizedFiles([{ name: picked.name, size: picked.size }]);
    } else {
      setOversizedFiles([]);
    }
  };

  const clearFile = () => {
    setFile(null);
    setOversizedFiles([]);
    setError(null);
    setResult(null);
    setPreviewUrl(null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0] ?? null;
    handlePick(dropped);
  };

  const handleRun = async () => {
    if (!file || !targetFormat) return;

    if (isOversized) {
      setOversizedFiles([{ name: file.name, size: file.size }]);
      setError(`Tệp vượt quá giới hạn ${maxFileMb} MB trên Web Cloud. Vui lòng dùng Verta Desktop.`);
      return;
    }

    setOversizedFiles([]);
    setError(null);
    setResult(null);
    setPreviewUrl(null);
    setProcessing(true);
    try {
      const res = await convertDocument(
        file,
        targetFormat,
        targetFormat === 'png' ? dpi : undefined,
      );
      setResult(res);
      onCloudCompleted();
      onNotify(res.message || 'Chuyển đổi tài liệu thành công.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chuyển đổi tài liệu thất bại.');
    } finally {
      setProcessing(false);
    }
  };

  const multiItems =
    result?.success && result.items && result.items.length > 0 ? result.items : null;
  const singleResult =
    result?.success && !multiItems && result.download_url ? result : null;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1
            className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Tài liệu &amp; Office
          </h1>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#10B981]/12 text-[#6EE7B7] border border-[#10B981]/25">
            <FileSpreadsheet className="h-3 w-3" />
            <span>Document Hub</span>
          </span>
        </div>
        <p className="text-sm text-[#94A3B8]">
          Chuyển đổi Word, Excel, PowerPoint, CSV, Markdown, HTML và TXT sang PDF, PNG, DOCX, XLSX, JSON hoặc HTML.
        </p>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl studio-glass p-6 text-center transition-colors ${
          dragging ? 'border-[#8B5CF6] bg-[#8B5CF6]/10' : 'border-dashed border-white/[0.14]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          onChange={(e) => {
            const picked = e.target.files?.[0] ?? null;
            handlePick(picked);
            e.target.value = '';
          }}
          className="hidden"
        />
        <div className="flex flex-col items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD]">
            {processing ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-5 w-5" />
            )}
          </div>
          <p className="text-sm font-medium text-[#F8FAFC]">
            {processing
              ? 'Đang chuyển đổi tài liệu…'
              : 'Kéo thả tài liệu vào đây hoặc chọn tệp từ máy bạn'}
          </p>
          <p className="text-xs text-[#94A3B8]">
            Hỗ trợ DOCX, DOC, RTF, ODT, XLSX, XLS, ODS, CSV, PPTX, PPT, ODP, MD, HTML, TXT
          </p>
          <button
            type="button"
            disabled={processing}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white transition-colors"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{file ? 'Chọn tệp khác' : 'Chọn tài liệu'}</span>
          </button>
        </div>
      </div>

      <DesktopUpsellBanner
        oversizedFiles={oversizedFiles}
        maxFileMb={maxFileMb}
        onDismiss={() => setOversizedFiles([])}
      />

      {file && (
        <div className="rounded-2xl studio-glass p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-[#0F1219] border border-white/[0.08] flex items-center justify-center text-[#C4B5FD] shrink-0">
                <FileSpreadsheet className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#F8FAFC] truncate">{file.name}</div>
                <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5">
                  {formatBytes(file.size)}
                  {extension && <span className="ml-2 uppercase">{extension}</span>}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={clearFile}
              aria-label="Xóa tệp đã chọn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-[#FCA5A5] bg-white/[0.04] border border-white/[0.08] transition-colors shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Bỏ chọn</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#CBD5E1]">Định dạng đích</div>
              <div className="flex flex-wrap gap-1.5">
                {validFormats.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => {
                      setTargetFormat(fmt);
                      setResult(null);
                      setError(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium uppercase transition-colors ${
                      targetFormat === fmt
                        ? 'bg-[#8B5CF6] text-white'
                        : 'bg-[#0F1219] text-[#94A3B8] border border-white/[0.08] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {fmt.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            {targetFormat === 'png' && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#CBD5E1]">Độ phân giải (DPI)</div>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0F1219] border border-white/[0.08] w-fit">
                  {[150, 200, 300].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDpi(val)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                        dpi === val
                          ? 'bg-[#8B5CF6] text-white'
                          : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {val} DPI
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!targetFormat || processing}
            onClick={() => void handleRun()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white transition-colors"
          >
            {processing && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{processing ? 'Đang xử lý…' : 'Chuyển đổi ngay'}</span>
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#FCA5A5] flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {singleResult && singleResult.download_url && (
        <div className="rounded-2xl studio-glass p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="h-5 w-5 text-[#10B981] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#F8FAFC] truncate">
                {singleResult.filename}
              </div>
              <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5 flex flex-wrap items-center gap-2">
                {singleResult.size_bytes !== undefined && (
                  <span>{formatBytes(singleResult.size_bytes)}</span>
                )}
                {singleResult.page_count !== undefined && (
                  <span>{singleResult.page_count} trang</span>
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

      {multiItems && (
        <div className="rounded-2xl studio-glass overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
            <span className="text-xs font-medium text-[#F8FAFC] tabular-nums">
              Đã xuất {multiItems.length} trang ảnh
            </span>
            {result?.batch_id && (
              <a
                href={resolveApiUrl(`/api/download-batch-zip/${result.batch_id}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải tất cả .ZIP</span>
              </a>
            )}
          </div>
          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {multiItems.map((item) => (
              <div
                key={item.relative_path}
                className="rounded-lg bg-[#0F1219] border border-white/[0.08] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() =>
                    item.preview_url ? setPreviewUrl(item.preview_url) : undefined
                  }
                  className="block w-full aspect-[4/3] bg-[#0B0D12] overflow-hidden"
                >
                  {item.preview_url && (
                    <img
                      src={resolveApiUrl(item.preview_url)}
                      alt={item.filename}
                      className="w-full h-full object-cover hover:scale-[1.03] transition-transform"
                    />
                  )}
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
              alt="Xem trước tài liệu"
              className="max-h-[72vh] w-auto object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
}
