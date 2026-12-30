import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  Archive,
  BookOpen,
  Braces,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FileText,
  Loader2,
  Package,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  convertDataFile,
  convertDataText,
  convertEbookFile,
  convertFontFile,
  createArchiveFiles,
  fetchArchiveFormats,
  fetchDataFormats,
  fetchEbookFormats,
  fetchFontFormats,
  formatBytes,
  inspectArchiveFile,
  inspectEbookFile,
  inspectFontFile,
  repackArchiveFile,
  resolveApiUrl,
  type ArchiveFormatItem,
  type ArchiveInspectResult,
  type ArchiveOutputResult,
  type DataConvertResult,
  type DataFormatItem,
  type EbookConvertResult,
  type EbookFormatItem,
  type EbookInspectResult,
  type FontConvertResult,
  type FontFormatItem,
  type FontInspectResult,
} from '../lib/engineClient';

export type UtilityTab = 'data' | 'archives' | 'ebooks' | 'fonts';

interface UtilityHubPanelProps {
  initialTab?: UtilityTab;
  onUsageRefresh: () => void;
  onToast: (message: string) => void;
}

const FALLBACK_DATA_FORMATS: DataFormatItem[] = [
  { id: 'json', label: 'JSON', ext: '.json', mime: 'application/json' },
  { id: 'yaml', label: 'YAML', ext: '.yaml', mime: 'application/x-yaml' },
  { id: 'xml', label: 'XML', ext: '.xml', mime: 'application/xml' },
  { id: 'toml', label: 'TOML', ext: '.toml', mime: 'application/toml' },
  { id: 'csv', label: 'CSV', ext: '.csv', mime: 'text/csv' },
  {
    id: 'xlsx',
    label: 'Excel (XLSX)',
    ext: '.xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
];

const FALLBACK_FONT_FORMATS: FontFormatItem[] = [
  { id: 'ttf', label: 'TrueType Font (TTF)', ext: '.ttf', mime: 'font/ttf', css_format: 'truetype' },
  { id: 'otf', label: 'OpenType Font (OTF)', ext: '.otf', mime: 'font/otf', css_format: 'opentype' },
  { id: 'woff', label: 'Web Open Font Format (WOFF)', ext: '.woff', mime: 'font/woff', css_format: 'woff' },
  { id: 'woff2', label: 'Web Open Font Format 2 (WOFF2)', ext: '.woff2', mime: 'font/woff2', css_format: 'woff2' },
];

const FALLBACK_ARCHIVE_FORMATS: ArchiveFormatItem[] = [
  { id: 'zip', label: 'ZIP', ext: '.zip', mime: 'application/zip', can_create: true },
  { id: '7z', label: '7-Zip (7Z)', ext: '.7z', mime: 'application/x-7z-compressed', can_create: true },
  { id: 'rar', label: 'RAR', ext: '.rar', mime: 'application/vnd.rar', can_create: false },
  { id: 'tar', label: 'TAR', ext: '.tar', mime: 'application/x-tar', can_create: true },
  { id: 'tar.gz', label: 'TAR.GZ (Gzip)', ext: '.tar.gz', mime: 'application/gzip', can_create: true },
  { id: 'tar.bz2', label: 'TAR.BZ2 (Bzip2)', ext: '.tar.bz2', mime: 'application/x-bzip2', can_create: true },
  { id: 'tar.xz', label: 'TAR.XZ (XZ)', ext: '.tar.xz', mime: 'application/x-xz', can_create: true },
];

const FALLBACK_EBOOK_OUTPUTS: EbookFormatItem[] = [
  { id: 'pdf', label: 'PDF', ext: '.pdf', mime: 'application/pdf' },
  { id: 'epub', label: 'EPUB', ext: '.epub', mime: 'application/epub+zip' },
  {
    id: 'docx',
    label: 'Word (DOCX)',
    ext: '.docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  { id: 'html', label: 'HTML', ext: '.html', mime: 'text/html' },
  { id: 'txt', label: 'Văn bản thuần (TXT)', ext: '.txt', mime: 'text/plain' },
  { id: 'cbz', label: 'Truyện tranh CBZ', ext: '.cbz', mime: 'application/vnd.comicbook+zip' },
];

const DATA_ACCEPT = '.json,.yaml,.yml,.xml,.toml,.csv,.xlsx';
const ARCHIVE_EXTENSIONS = ['.zip', '.7z', '.rar', '.tar', '.tar.gz', '.tgz', '.tar.bz2', '.tbz2', '.tar.xz', '.txz'];
const ARCHIVE_ACCEPT = ARCHIVE_EXTENSIONS.join(',');
const EBOOK_EXTENSIONS = ['.epub', '.mobi', '.azw3', '.fb2', '.cbz', '.cbr'];
const EBOOK_ACCEPT = EBOOK_EXTENSIONS.join(',');
const FONT_EXTENSIONS = ['.ttf', '.otf', '.woff', '.woff2'];
const FONT_ACCEPT = FONT_EXTENSIONS.join(',');

const FIELD_CLASS =
  'w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#8B5CF6] disabled:opacity-60';
const OPTION_CLASS = 'bg-[#141821] text-[#F8FAFC]';
const PRIMARY_BTN =
  'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors';
const SECONDARY_BTN =
  'inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.08] text-[#F8FAFC] hover:bg-white/[0.08] disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
const SMALL_BTN =
  'inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.08] text-[#F8FAFC] hover:bg-white/[0.08] disabled:opacity-50 disabled:cursor-not-allowed transition-colors';

function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#FCA5A5] flex items-center gap-2"
    >
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function SegmentedToggle<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  options: { value: T; label: string; icon?: LucideIcon }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap gap-1 rounded-xl bg-[#11141C] border border-white/[0.08] p-1"
    >
      {options.map((option) => {
        const Icon = option.icon;
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            aria-pressed={isActive}
            onClick={() => onChange(option.value)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 ${
              isActive
                ? 'bg-[#8B5CF6] text-white'
                : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
            }`}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function FormatChips({
  label,
  formats,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  formats: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-[#CBD5E1]">{label}</div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {formats.map((fmt) => (
          <button
            key={fmt.id}
            type="button"
            disabled={disabled}
            aria-pressed={value === fmt.id}
            onClick={() => onChange(fmt.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-60 ${
              value === fmt.id
                ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                : 'bg-[#0F1219] text-[#94A3B8] border-white/[0.08] hover:text-[#F8FAFC] hover:border-white/[0.16]'
            }`}
          >
            {fmt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Dropzone({
  accept,
  multiple = false,
  disabled = false,
  title,
  hint,
  icon: Icon,
  buttonLabel,
  onFiles,
}: {
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  title: string;
  hint: string;
  icon: LucideIcon;
  buttonLabel: string;
  onFiles: (files: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) onFiles(files);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`rounded-2xl studio-glass p-5 md:p-6 text-center transition-colors ${
        dragging ? 'border-[#8B5CF6] bg-[#8B5CF6]/10' : 'border-dashed border-white/[0.14]'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length > 0) onFiles(files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <div className="flex flex-col items-center gap-3">
        <div className="h-11 w-11 rounded-2xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD]">
          <Icon className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-[#F8FAFC]">{title}</p>
          <p className="text-xs text-[#94A3B8] max-w-2xl">{hint}</p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className={PRIMARY_BTN}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{buttonLabel}</span>
        </button>
      </div>
    </div>
  );
}

function SelectedFileRow({
  file,
  icon: Icon,
  onRemove,
  disabled = false,
}: {
  file: File;
  icon: LucideIcon;
  onRemove: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0F1219] border border-white/[0.08] px-3.5 py-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <Icon className="h-4 w-4 text-[#C4B5FD] shrink-0" />
        <span className="text-xs text-[#E2E8F0] truncate">{file.name}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-[11px] text-[#94A3B8] tabular-nums">{formatBytes(file.size)}</span>
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          aria-label={`Xóa ${file.name}`}
          className="p-1 rounded text-[#94A3B8] hover:text-[#FCA5A5] hover:bg-white/[0.06] transition-colors disabled:opacity-50"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-[#0F1219] border border-white/[0.08] px-3 py-2.5">
      <div className="text-[11px] text-[#94A3B8]">{label}</div>
      <div className="text-sm font-medium text-[#F8FAFC] tabular-nums mt-0.5 truncate">{value}</div>
    </div>
  );
}

function OutputCard({
  filename,
  meta,
  downloadUrl,
  children,
}: {
  filename?: string;
  meta?: string;
  downloadUrl?: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-2xl studio-glass p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-sm font-medium text-[#F8FAFC] truncate">{filename || 'Kết quả'}</div>
            {meta && <div className="text-[11px] text-[#94A3B8] tabular-nums mt-0.5">{meta}</div>}
          </div>
        </div>
        {downloadUrl && (
          <a
            href={resolveApiUrl(downloadUrl)}
            download={filename}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Tải về</span>
          </a>
        )}
      </div>
      {children}
    </div>
  );
}

function buildMeta(sourceFormat?: string, targetFormat?: string, size?: number): string {
  const parts: string[] = [];
  if (sourceFormat && targetFormat) {
    parts.push(`${sourceFormat.toUpperCase()} → ${targetFormat.toUpperCase()}`);
  } else if (targetFormat) {
    parts.push(targetFormat.toUpperCase());
  }
  if (size !== undefined) parts.push(formatBytes(size));
  return parts.join(' • ');
}

// ---------------------------------------------------------------------------
// Tab: Dữ liệu (JSON / YAML / XML / TOML / CSV / XLSX)
// ---------------------------------------------------------------------------

function DataTab({
  onUsageRefresh,
  onToast,
}: {
  onUsageRefresh: () => void;
  onToast: (message: string) => void;
}) {
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [formats, setFormats] = useState<DataFormatItem[]>(FALLBACK_DATA_FORMATS);
  const [file, setFile] = useState<File | null>(null);
  const [textContent, setTextContent] = useState('');
  const [sourceFormat, setSourceFormat] = useState('');
  const [targetFormat, setTargetFormat] = useState('json');
  const [pretty, setPretty] = useState(true);
  const [flattenNested, setFlattenNested] = useState(true);
  const [delimiter, setDelimiter] = useState(',');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DataConvertResult | null>(null);

  useEffect(() => {
    let active = true;
    void fetchDataFormats()
      .then((list) => {
        if (active && list.length > 0) setFormats(list);
      })
      .catch(() => {
        // Keep fallback formats when API is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const canSubmit =
    !loading && (mode === 'file' ? Boolean(file) : Boolean(textContent.trim() && sourceFormat));

  const handleModeChange = (next: 'file' | 'paste') => {
    setMode(next);
    setError(null);
    setResult(null);
  };

  const handleConvert = async () => {
    if (loading) return;
    if (mode === 'file' && !file) {
      setError('Vui lòng chọn tệp dữ liệu.');
      return;
    }
    if (mode === 'paste' && !textContent.trim()) {
      setError('Vui lòng dán nội dung dữ liệu.');
      return;
    }
    if (mode === 'paste' && !sourceFormat) {
      setError('Vui lòng chọn định dạng nguồn khi dán văn bản.');
      return;
    }

    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const opts = { pretty, delimiter, flattenNested };
      const res =
        mode === 'file' && file
          ? await convertDataFile(file, { ...opts, targetFormat })
          : await convertDataText(textContent, sourceFormat, targetFormat, opts);
      setResult(res);
      onUsageRefresh();
      onToast(`Đã chuyển đổi dữ liệu sang ${(res.target_format ?? targetFormat).toUpperCase()}.`);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Chuyển đổi dữ liệu thất bại.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPreview = async () => {
    if (!result?.preview_text) return;
    try {
      await navigator.clipboard.writeText(result.preview_text);
      onToast('Đã sao chép nội dung xem trước.');
    } catch {
      onToast('Không thể sao chép nội dung.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl studio-glass p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Chuyển đổi dữ liệu</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              JSON, YAML, XML, TOML, CSV và XLSX — chuyển đổi hai chiều, giữ nguyên tiếng Việt.
            </p>
          </div>
          <SegmentedToggle
            ariaLabel="Cách nhập dữ liệu"
            value={mode}
            onChange={handleModeChange}
            disabled={loading}
            options={[
              { value: 'file', label: 'Tải tệp', icon: Upload },
              { value: 'paste', label: 'Dán văn bản', icon: FileText },
            ]}
          />
        </div>

        {mode === 'file' ? (
          <div className="space-y-3">
            <Dropzone
              accept={DATA_ACCEPT}
              disabled={loading}
              icon={Braces}
              title={file ? 'Chọn tệp dữ liệu khác' : 'Kéo thả tệp dữ liệu vào đây'}
              hint="Hỗ trợ .json, .yaml, .yml, .xml, .toml, .csv, .xlsx — tự động nhận diện định dạng nguồn."
              buttonLabel={file ? 'Chọn tệp khác' : 'Chọn tệp dữ liệu'}
              onFiles={(files) => {
                if (!files[0]) return;
                setFile(files[0]);
                setError(null);
                setResult(null);
              }}
            />
            {file && (
              <SelectedFileRow
                file={file}
                icon={Braces}
                disabled={loading}
                onRemove={() => {
                  setFile(null);
                  setError(null);
                  setResult(null);
                }}
              />
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="data-paste-content" className="block text-xs font-medium text-[#CBD5E1]">
                Nội dung dữ liệu
              </label>
              <textarea
                id="data-paste-content"
                value={textContent}
                disabled={loading}
                onChange={(e) => setTextContent(e.target.value)}
                rows={8}
                spellCheck={false}
                placeholder={'{"ten": "Verta", "thanh_pho": "Hà Nội"}'}
                className={`${FIELD_CLASS} font-mono leading-relaxed resize-y`}
              />
            </div>
            <div className="space-y-1 sm:max-w-xs">
              <label htmlFor="data-source-format" className="block text-xs font-medium text-[#CBD5E1]">
                Định dạng nguồn <span className="text-[#8B5CF6]">*</span>
              </label>
              <select
                id="data-source-format"
                value={sourceFormat}
                disabled={loading}
                onChange={(e) => setSourceFormat(e.target.value)}
                className={FIELD_CLASS}
              >
                <option value="" className={OPTION_CLASS}>
                  Chọn định dạng nguồn
                </option>
                {formats.map((fmt) => (
                  <option key={fmt.id} value={fmt.id} className={OPTION_CLASS}>
                    {fmt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <FormatChips
          label="Định dạng đích"
          formats={formats}
          value={targetFormat}
          onChange={setTargetFormat}
          disabled={loading}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="flex items-start gap-2.5 rounded-xl bg-[#0F1219] border border-white/[0.08] px-3.5 py-3 cursor-pointer hover:border-white/[0.16] transition-colors">
            <input
              type="checkbox"
              checked={pretty}
              disabled={loading}
              onChange={(e) => setPretty(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[#8B5CF6]"
            />
            <span className="min-w-0">
              <span className="block text-xs font-medium text-[#F8FAFC]">Định dạng đẹp (Pretty)</span>
              <span className="block text-[11px] text-[#94A3B8] mt-0.5">
                Thụt lề cho JSON, YAML, XML, TOML
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2.5 rounded-xl bg-[#0F1219] border border-white/[0.08] px-3.5 py-3 cursor-pointer hover:border-white/[0.16] transition-colors">
            <input
              type="checkbox"
              checked={flattenNested}
              disabled={loading}
              onChange={(e) => setFlattenNested(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[#8B5CF6]"
            />
            <span className="min-w-0">
              <span className="block text-xs font-medium text-[#F8FAFC]">Làm phẳng dữ liệu lồng nhau</span>
              <span className="block text-[11px] text-[#94A3B8] mt-0.5">
                Chuyển đối tượng/mảng lồng thành cột khi xuất CSV/XLSX
              </span>
            </span>
          </label>
        </div>

        <div className="space-y-1 sm:max-w-xs">
          <label htmlFor="data-csv-delimiter" className="block text-xs font-medium text-[#CBD5E1]">
            Dấu phân cách CSV
          </label>
          <select
            id="data-csv-delimiter"
            value={delimiter}
            disabled={loading}
            onChange={(e) => setDelimiter(e.target.value)}
            className={FIELD_CLASS}
          >
            <option value="," className={OPTION_CLASS}>
              Dấu phẩy (,)
            </option>
            <option value=";" className={OPTION_CLASS}>
              Dấu chấm phẩy (;)
            </option>
            <option value={'\t'} className={OPTION_CLASS}>
              Tab (\t)
            </option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-[#94A3B8]">
            {mode === 'file'
              ? 'Định dạng nguồn được nhận diện tự động từ tên tệp.'
              : 'Chọn đúng định dạng nguồn để nội dung được phân tích chính xác.'}
          </p>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleConvert()}
            className={PRIMARY_BTN}
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Braces className="h-3.5 w-3.5" />
            )}
            <span>{loading ? 'Đang chuyển đổi…' : 'Chuyển đổi dữ liệu'}</span>
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {result?.success && (
        <OutputCard
          filename={result.filename}
          meta={buildMeta(result.source_format, result.target_format, result.output_size)}
          downloadUrl={result.download_url}
        >
          {result.preview_text ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#CBD5E1]">Xem trước nội dung</span>
                <button
                  type="button"
                  onClick={() => void handleCopyPreview()}
                  className={SMALL_BTN}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Sao chép</span>
                </button>
              </div>
              <pre className="rounded-xl bg-[#0B0D12] border border-white/[0.08] p-3 text-[11px] leading-relaxed text-[#CBD5E1] font-mono whitespace-pre overflow-auto max-h-96">
                {result.preview_text}
              </pre>
            </div>
          ) : (
            <p className="rounded-xl bg-[#0B0D12] border border-white/[0.08] px-3.5 py-3 text-xs text-[#94A3B8]">
              Tệp nhị phân hoặc nội dung quá lớn để xem trước — hãy tải về để mở.
            </p>
          )}
        </OutputCard>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab: Nén & Giải nén (Repack / Create)
// ---------------------------------------------------------------------------

function ArchivesTab({
  onUsageRefresh,
  onToast,
}: {
  onUsageRefresh: () => void;
  onToast: (message: string) => void;
}) {
  const [mode, setMode] = useState<'repack' | 'create'>('repack');
  const [formats, setFormats] = useState<ArchiveFormatItem[]>(FALLBACK_ARCHIVE_FORMATS);

  const [repackFile, setRepackFile] = useState<File | null>(null);
  const [repackPassword, setRepackPassword] = useState('');
  const [repackTarget, setRepackTarget] = useState('zip');
  const [outputPassword, setOutputPassword] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspectResult, setInspectResult] = useState<ArchiveInspectResult | null>(null);
  const [repacking, setRepacking] = useState(false);
  const [repackError, setRepackError] = useState<string | null>(null);
  const [repackResult, setRepackResult] = useState<ArchiveOutputResult | null>(null);
  const inspectSeqRef = useRef(0);

  const [createFiles, setCreateFiles] = useState<File[]>([]);
  const [archiveName, setArchiveName] = useState('verta_bundle');
  const [createTarget, setCreateTarget] = useState('zip');
  const [createPassword, setCreatePassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createResult, setCreateResult] = useState<ArchiveOutputResult | null>(null);

  useEffect(() => {
    let active = true;
    void fetchArchiveFormats()
      .then((list) => {
        if (active && list.length > 0) setFormats(list);
      })
      .catch(() => {
        // Keep fallback formats when API is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const creatableFormats = formats.filter((fmt) => fmt.can_create);

  const handlePickRepackFile = (picked: File) => {
    const lower = picked.name.toLowerCase();
    if (!ARCHIVE_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      setRepackError(
        'Định dạng gói nén chưa được hỗ trợ. Vui lòng chọn ZIP, 7Z, RAR, TAR, TAR.GZ, TGZ, TAR.BZ2 hoặc TAR.XZ.',
      );
      return;
    }
    inspectSeqRef.current += 1;
    setRepackFile(picked);
    setInspectResult(null);
    setRepackResult(null);
    setRepackError(null);
  };

  const handleInspect = async () => {
    if (!repackFile || inspecting) return;
    setRepackError(null);
    setInspectResult(null);
    setInspecting(true);
    try {
      const res = await inspectArchiveFile(repackFile, repackPassword.trim() || undefined);
      setInspectResult(res);
    } catch (err) {
      setRepackError(
        err instanceof Error && err.message ? err.message : 'Không thể xem nội dung gói nén.',
      );
    } finally {
      setInspecting(false);
    }
  };

  const handleRepack = async () => {
    if (!repackFile || repacking) return;
    if (!creatableFormats.some((fmt) => fmt.id === repackTarget) && creatableFormats.length > 0) {
      setRepackError('Định dạng đích không hỗ trợ tạo gói nén.');
      return;
    }
    setRepackError(null);
    setRepackResult(null);
    setRepacking(true);
    try {
      const res = await repackArchiveFile(
        repackFile,
        repackTarget,
        repackPassword.trim() || undefined,
        repackTarget === '7z' ? outputPassword.trim() || undefined : undefined,
      );
      setRepackResult(res);
      onUsageRefresh();
      onToast(`Đã đổi định dạng gói nén sang ${(res.target_format ?? repackTarget).toUpperCase()}.`);
    } catch (err) {
      setRepackError(
        err instanceof Error && err.message ? err.message : 'Đổi định dạng gói nén thất bại.',
      );
    } finally {
      setRepacking(false);
    }
  };

  const handleAddCreateFiles = (files: File[]) => {
    if (files.length === 0) return;
    setCreateFiles((prev) => [...prev, ...files]);
    setCreateError(null);
    setCreateResult(null);
  };

  const handleCreate = async () => {
    if (createFiles.length === 0 || creating) return;
    setCreateError(null);
    setCreateResult(null);
    setCreating(true);
    try {
      const res = await createArchiveFiles(
        createFiles,
        createTarget,
        archiveName.trim() || 'verta_bundle',
        createTarget === '7z' ? createPassword.trim() || undefined : undefined,
      );
      setCreateResult(res);
      onUsageRefresh();
      onToast(`Đã tạo gói nén ${res.filename ?? ''}.`.trim());
    } catch (err) {
      setCreateError(err instanceof Error && err.message ? err.message : 'Tạo gói nén thất bại.');
    } finally {
      setCreating(false);
    }
  };

  const entries = inspectResult?.entries ?? [];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl studio-glass p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Kho lưu trữ</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Đổi định dạng gói nén hoặc gom nhiều tệp thành ZIP, 7Z, TAR, TAR.GZ, TAR.BZ2, TAR.XZ.
            </p>
          </div>
          <SegmentedToggle
            ariaLabel="Chế độ kho lưu trữ"
            value={mode}
            onChange={(next) => setMode(next)}
            options={[
              { value: 'repack', label: 'Đổi định dạng gói nén', icon: FileArchive },
              { value: 'create', label: 'Tạo gói nén mới', icon: Archive },
            ]}
          />
        </div>

        {mode === 'repack' && (
          <div className="space-y-4">
            <Dropzone
              accept={ARCHIVE_ACCEPT}
              disabled={repacking || inspecting}
              icon={FileArchive}
              title={repackFile ? 'Chọn gói nén khác' : 'Kéo thả gói nén vào đây'}
              hint="Hỗ trợ .zip, .7z, .rar, .tar, .tar.gz, .tgz, .tar.bz2, .tar.xz."
              buttonLabel={repackFile ? 'Chọn tệp khác' : 'Chọn gói nén'}
              onFiles={(files) => {
                if (files[0]) handlePickRepackFile(files[0]);
              }}
            />

            {repackFile && (
              <SelectedFileRow
                file={repackFile}
                icon={FileArchive}
                disabled={repacking || inspecting}
                onRemove={() => {
                  inspectSeqRef.current += 1;
                  setRepackFile(null);
                  setInspectResult(null);
                  setRepackResult(null);
                  setRepackError(null);
                }}
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="archive-input-password" className="block text-xs font-medium text-[#CBD5E1]">
                  Mật khẩu gói nguồn (nếu có)
                </label>
                <input
                  id="archive-input-password"
                  type="password"
                  autoComplete="off"
                  value={repackPassword}
                  disabled={repacking || inspecting}
                  onChange={(e) => setRepackPassword(e.target.value)}
                  placeholder="Để trống nếu gói không đặt mật khẩu"
                  className={FIELD_CLASS}
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={!repackFile || inspecting || repacking}
                  onClick={() => void handleInspect()}
                  className={`${SECONDARY_BTN} w-full sm:w-auto`}
                >
                  {inspecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileArchive className="h-3.5 w-3.5" />
                  )}
                  <span>{inspecting ? 'Đang đọc gói nén…' : 'Xem nội dung gói'}</span>
                </button>
              </div>
            </div>

            <FormatChips
              label="Định dạng đích"
              formats={creatableFormats}
              value={repackTarget}
              onChange={setRepackTarget}
              disabled={repacking || inspecting}
            />

            {repackTarget === '7z' && (
              <div className="space-y-1 sm:max-w-md">
                <label htmlFor="archive-output-password" className="block text-xs font-medium text-[#CBD5E1]">
                  Mật khẩu gói đích 7Z (tùy chọn)
                </label>
                <input
                  id="archive-output-password"
                  type="password"
                  autoComplete="new-password"
                  value={outputPassword}
                  disabled={repacking}
                  onChange={(e) => setOutputPassword(e.target.value)}
                  placeholder="Để trống nếu không đặt mật khẩu"
                  className={FIELD_CLASS}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#94A3B8]">
                Giải nén an toàn (chống Zip Slip / Zip Bomb) rồi đóng gói lại theo định dạng đích.
              </p>
              <button
                type="button"
                disabled={!repackFile || repacking || inspecting}
                onClick={() => void handleRepack()}
                className={PRIMARY_BTN}
              >
                {repacking ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Archive className="h-3.5 w-3.5" />
                )}
                <span>{repacking ? 'Đang đóng gói lại…' : 'Đổi định dạng gói nén'}</span>
              </button>
            </div>

            {repackError && <ErrorBanner message={repackError} />}

            {inspectResult?.success && (
              <div className="rounded-2xl bg-[#0F1219] border border-white/[0.08] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.08]">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#F8FAFC]">
                    <FileArchive className="h-4 w-4 text-[#C4B5FD]" />
                    <span>Nội dung gói nén</span>
                    {inspectResult.format && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#10B981]/12 text-[#6EE7B7] border border-[#10B981]/25">
                        {inspectResult.format.toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#94A3B8] tabular-nums">
                    {inspectResult.file_count ?? 0} tệp • {formatBytes(inspectResult.total_size ?? 0)}
                  </div>
                </div>
                {entries.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-[#94A3B8]">
                    Gói nén trống hoặc không có mục nào để hiển thị.
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-[#11141C] text-[11px] text-[#94A3B8]">
                        <tr>
                          <th scope="col" className="px-4 py-2 font-medium">
                            Tên
                          </th>
                          <th scope="col" className="px-4 py-2 font-medium text-right">
                            Kích thước
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {entries.map((entry, idx) => (
                          <tr key={`${entry.name}-${idx}`}>
                            <td className="px-4 py-2 text-[#E2E8F0] break-all">
                              <span className={entry.is_dir ? 'text-[#C4B5FD]' : ''}>
                                {entry.name}
                              </span>
                            </td>
                            <td className="px-4 py-2 text-right text-[#94A3B8] tabular-nums whitespace-nowrap">
                              {entry.is_dir ? '—' : formatBytes(entry.size)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {repackResult?.success && (
              <OutputCard
                filename={repackResult.filename}
                meta={buildMeta(
                  repackResult.source_format,
                  repackResult.target_format,
                  repackResult.output_size,
                )}
                downloadUrl={repackResult.download_url}
              >
                <div className="text-[11px] text-[#94A3B8] tabular-nums">
                  {repackResult.file_count ?? 0} tệp trong gói
                </div>
              </OutputCard>
            )}
          </div>
        )}

        {mode === 'create' && (
          <div className="space-y-4">
            <Dropzone
              multiple
              disabled={creating}
              icon={Archive}
              title="Kéo thả nhiều tệp để tạo gói nén"
              hint="Thêm một hoặc nhiều tệp bất kỳ, đặt tên gói và chọn định dạng ZIP, 7Z hoặc TAR.*."
              buttonLabel="Chọn tệp từ máy"
              onFiles={handleAddCreateFiles}
            />

            {createFiles.length > 0 && (
              <div className="rounded-2xl bg-[#0F1219] border border-white/[0.08] overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
                  <span className="text-xs font-medium text-[#F8FAFC] tabular-nums">
                    Đã chọn {createFiles.length} tệp •{' '}
                    {formatBytes(createFiles.reduce((sum, item) => sum + item.size, 0))}
                  </span>
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => {
                      setCreateFiles([]);
                      setCreateResult(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Xóa danh sách</span>
                  </button>
                </div>
                <div className="divide-y divide-white/[0.06] max-h-56 overflow-y-auto">
                  {createFiles.map((item, idx) => (
                    <div
                      key={`${item.name}-${item.size}-${item.lastModified}-${idx}`}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="h-3.5 w-3.5 text-[#94A3B8] shrink-0" />
                        <span className="text-xs text-[#E2E8F0] truncate">{item.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-[#94A3B8] tabular-nums">
                          {formatBytes(item.size)}
                        </span>
                        <button
                          type="button"
                          disabled={creating}
                          onClick={() => {
                            setCreateFiles((prev) => prev.filter((_, itemIdx) => itemIdx !== idx));
                            setCreateResult(null);
                          }}
                          aria-label={`Xóa ${item.name}`}
                          className="p-1 rounded text-[#94A3B8] hover:text-[#FCA5A5] hover:bg-white/[0.06] transition-colors disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1 sm:max-w-md">
              <label htmlFor="archive-create-name" className="block text-xs font-medium text-[#CBD5E1]">
                Tên gói nén
              </label>
              <input
                id="archive-create-name"
                type="text"
                value={archiveName}
                disabled={creating}
                onChange={(e) => setArchiveName(e.target.value)}
                placeholder="verta_bundle"
                className={FIELD_CLASS}
              />
            </div>

            <FormatChips
              label="Định dạng gói nén"
              formats={creatableFormats}
              value={createTarget}
              onChange={setCreateTarget}
              disabled={creating}
            />

            {createTarget === '7z' && (
              <div className="space-y-1 sm:max-w-md">
                <label htmlFor="archive-create-password" className="block text-xs font-medium text-[#CBD5E1]">
                  Mật khẩu bảo vệ 7Z (tùy chọn)
                </label>
                <input
                  id="archive-create-password"
                  type="password"
                  autoComplete="new-password"
                  value={createPassword}
                  disabled={creating}
                  onChange={(e) => setCreatePassword(e.target.value)}
                  placeholder="Để trống nếu không đặt mật khẩu"
                  className={FIELD_CLASS}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#94A3B8]">
                {createFiles.length === 0
                  ? 'Chọn ít nhất một tệp để tạo gói nén.'
                  : `Sẵn sàng đóng gói ${createFiles.length} tệp.`}
              </p>
              <button
                type="button"
                disabled={createFiles.length === 0 || creating}
                onClick={() => void handleCreate()}
                className={PRIMARY_BTN}
              >
                {creating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Archive className="h-3.5 w-3.5" />
                )}
                <span>{creating ? 'Đang tạo gói nén…' : 'Tạo gói nén'}</span>
              </button>
            </div>

            {createError && <ErrorBanner message={createError} />}

            {createResult?.success && (
              <OutputCard
                filename={createResult.filename}
                meta={buildMeta(
                  undefined,
                  createResult.target_format,
                  createResult.output_size,
                )}
                downloadUrl={createResult.download_url}
              >
                <div className="text-[11px] text-[#94A3B8] tabular-nums">
                  {createResult.file_count ?? createFiles.length} tệp trong gói
                </div>
              </OutputCard>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab: E-book & Truyện
// ---------------------------------------------------------------------------

function EbooksTab({
  onUsageRefresh,
  onToast,
}: {
  onUsageRefresh: () => void;
  onToast: (message: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [inspectResult, setInspectResult] = useState<EbookInspectResult | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [outputFormats, setOutputFormats] = useState<EbookFormatItem[]>(FALLBACK_EBOOK_OUTPUTS);
  const [targetFormat, setTargetFormat] = useState('pdf');
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EbookConvertResult | null>(null);
  const inspectSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    void fetchEbookFormats()
      .then((res) => {
        if (active && res.outputFormats.length > 0) {
          setOutputFormats(res.outputFormats);
        }
      })
      .catch(() => {
        // Keep fallback formats when API is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const handlePickFile = async (picked: File) => {
    const lower = picked.name.toLowerCase();
    if (!EBOOK_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      setError(
        'Định dạng e-book chưa được hỗ trợ. Vui lòng chọn EPUB, MOBI, AZW3, FB2, CBZ hoặc CBR.',
      );
      return;
    }
    const seq = inspectSeqRef.current + 1;
    inspectSeqRef.current = seq;
    setFile(picked);
    setInspectResult(null);
    setResult(null);
    setError(null);
    setTitle('');
    setAuthor('');
    setInspecting(true);
    try {
      const info = await inspectEbookFile(picked);
      if (seq !== inspectSeqRef.current) return;
      setInspectResult(info);
      setTitle(info.title ?? '');
      setAuthor(info.author ?? '');
    } catch (err) {
      if (seq !== inspectSeqRef.current) return;
      setError(
        err instanceof Error && err.message ? err.message : 'Không thể đọc thông tin e-book.',
      );
    } finally {
      if (seq === inspectSeqRef.current) setInspecting(false);
    }
  };

  const handleConvert = async () => {
    if (!file || !inspectResult || converting || inspecting) return;
    setError(null);
    setResult(null);
    setConverting(true);
    try {
      const res = await convertEbookFile(file, targetFormat, title, author);
      setResult(res);
      onUsageRefresh();
      onToast(`Đã chuyển đổi sách sang ${(res.target_format ?? targetFormat).toUpperCase()}.`);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Chuyển đổi e-book thất bại.');
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl studio-glass p-4 md:p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[#F8FAFC]">E-book &amp; Truyện tranh</h2>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Chuyển đổi EPUB, MOBI, AZW3, FB2, CBZ và CBR sang PDF, EPUB, DOCX, HTML, TXT hoặc CBZ.
          </p>
        </div>

        <Dropzone
          accept={EBOOK_ACCEPT}
          disabled={inspecting || converting}
          icon={BookOpen}
          title={file ? 'Chọn e-book khác' : 'Kéo thả e-book hoặc truyện tranh vào đây'}
          hint="Hỗ trợ .epub, .mobi, .azw3, .fb2, .cbz, .cbr — thông tin sách được đọc tự động sau khi chọn."
          buttonLabel={file ? 'Chọn tệp khác' : 'Chọn e-book'}
          onFiles={(files) => {
            if (files[0]) void handlePickFile(files[0]);
          }}
        />

        {file && (
          <SelectedFileRow
            file={file}
            icon={BookOpen}
            disabled={inspecting || converting}
            onRemove={() => {
              inspectSeqRef.current += 1;
              setFile(null);
              setInspectResult(null);
              setResult(null);
              setError(null);
              setTitle('');
              setAuthor('');
            }}
          />
        )}

        {inspecting && (
          <div className="rounded-2xl bg-[#0F1219] border border-white/[0.08] px-4 py-4 flex items-center gap-2.5 text-xs text-[#94A3B8]">
            <Loader2 className="h-4 w-4 animate-spin text-[#C4B5FD] shrink-0" />
            <span>Đang đọc thông tin sách…</span>
          </div>
        )}

        {error && <ErrorBanner message={error} />}

        {inspectResult?.success && (
          <div className="rounded-2xl bg-[#0F1219] border border-white/[0.08] p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD] shrink-0">
                  <BookOpen className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#F8FAFC] truncate">
                    {inspectResult.title || file?.name || 'E-book'}
                  </div>
                  <div className="text-xs text-[#94A3B8] mt-0.5 truncate">
                    {inspectResult.author ? `Tác giả: ${inspectResult.author}` : 'Chưa rõ tác giả'}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {inspectResult.format && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#8B5CF6]/15 text-[#DDD6FE] border border-[#8B5CF6]/30">
                    {inspectResult.format.toUpperCase()}
                  </span>
                )}
                {inspectResult.is_comic && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#10B981]/12 text-[#6EE7B7] border border-[#10B981]/25">
                    Truyện tranh
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <StatTile label="Số chương" value={inspectResult.chapter_count ?? 0} />
              <StatTile label="Số trang (ước tính)" value={inspectResult.page_count ?? 0} />
              <StatTile
                label="Định dạng nguồn"
                value={(inspectResult.format ?? '—').toUpperCase()}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="ebook-title-input" className="block text-xs font-medium text-[#CBD5E1]">
                  Tiêu đề (Title)
                </label>
                <input
                  id="ebook-title-input"
                  type="text"
                  value={title}
                  disabled={converting}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Nhập tiêu đề sách"
                  className={FIELD_CLASS}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="ebook-author-input" className="block text-xs font-medium text-[#CBD5E1]">
                  Tác giả (Author)
                </label>
                <input
                  id="ebook-author-input"
                  type="text"
                  value={author}
                  disabled={converting}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="Nhập tên tác giả"
                  className={FIELD_CLASS}
                />
              </div>
            </div>

            <FormatChips
              label="Định dạng đích"
              formats={outputFormats}
              value={targetFormat}
              onChange={setTargetFormat}
              disabled={converting}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#94A3B8]">
                Tiêu đề và tác giả sẽ được ghi vào tệp đầu ra (khi định dạng hỗ trợ metadata).
              </p>
              <button
                type="button"
                disabled={!file || !inspectResult || converting || inspecting}
                onClick={() => void handleConvert()}
                className={PRIMARY_BTN}
              >
                {converting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BookOpen className="h-3.5 w-3.5" />
                )}
                <span>{converting ? 'Đang chuyển đổi sách…' : 'Chuyển đổi sách'}</span>
              </button>
            </div>
          </div>
        )}

        {result?.success && (
          <OutputCard
            filename={result.filename}
            meta={buildMeta(result.source_format, result.target_format, result.output_size)}
            downloadUrl={result.download_url}
          >
            {(result.title || result.author) && (
              <div className="text-[11px] text-[#94A3B8]">
                {[result.title, result.author].filter(Boolean).join(' • ')}
              </div>
            )}
          </OutputCard>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab: Font Studio
// ---------------------------------------------------------------------------

function FontsTab({
  onUsageRefresh,
  onToast,
}: {
  onUsageRefresh: () => void;
  onToast: (message: string) => void;
}) {
  const [formats, setFormats] = useState<FontFormatItem[]>(FALLBACK_FONT_FORMATS);
  const [file, setFile] = useState<File | null>(null);
  const [inspectResult, setInspectResult] = useState<FontInspectResult | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [targetFormat, setTargetFormat] = useState('woff2');
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FontConvertResult | null>(null);
  const inspectSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    void fetchFontFormats()
      .then((list) => {
        if (active && list.length > 0) setFormats(list);
      })
      .catch(() => {
        // Keep fallback formats when API is unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const handlePickFile = async (picked: File) => {
    const lower = picked.name.toLowerCase();
    if (!FONT_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      setError('Định dạng font chưa được hỗ trợ. Vui lòng chọn TTF, OTF, WOFF hoặc WOFF2.');
      return;
    }
    const seq = inspectSeqRef.current + 1;
    inspectSeqRef.current = seq;
    setFile(picked);
    setInspectResult(null);
    setResult(null);
    setError(null);
    setInspecting(true);
    try {
      const info = await inspectFontFile(picked);
      if (seq !== inspectSeqRef.current) return;
      if (info.success) setInspectResult(info);
    } catch (err) {
      if (seq !== inspectSeqRef.current) return;
      setError(
        err instanceof Error && err.message ? err.message : 'Không thể đọc thông tin font.',
      );
    } finally {
      if (seq === inspectSeqRef.current) setInspecting(false);
    }
  };

  const handleConvert = async () => {
    if (!file || !inspectResult || converting) return;
    setError(null);
    setResult(null);
    setConverting(true);
    try {
      const res = await convertFontFile(file, targetFormat);
      setResult(res);
      onUsageRefresh();
      onToast(`Đã chuyển đổi font sang ${(res.target_format ?? targetFormat).toUpperCase()}.`);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Chuyển đổi font thất bại.');
    } finally {
      setConverting(false);
    }
  };

  const handleCopyCss = async () => {
    if (!result?.css_snippet) return;
    try {
      await navigator.clipboard.writeText(result.css_snippet);
      onToast('Đã sao chép đoạn CSS @font-face.');
    } catch {
      onToast('Không thể sao chép CSS.');
    }
  };

  const hasVietnamese = Boolean(inspectResult?.has_vietnamese);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl studio-glass p-4 md:p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Font Studio</h2>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Chuyển đổi TTF, OTF, WOFF, WOFF2 và kiểm tra nhanh khả năng hiển thị tiếng Việt.
          </p>
        </div>

        <Dropzone
          accept={FONT_ACCEPT}
          disabled={inspecting || converting}
          icon={Type}
          title={file ? 'Chọn font khác' : 'Kéo thả tệp font vào đây'}
          hint="Hỗ trợ .ttf, .otf, .woff, .woff2 — thông tin font và kiểm tra tiếng Việt tự động sau khi chọn."
          buttonLabel={file ? 'Chọn tệp khác' : 'Chọn tệp font'}
          onFiles={(files) => {
            if (files[0]) void handlePickFile(files[0]);
          }}
        />

        {file && (
          <SelectedFileRow
            file={file}
            icon={Type}
            disabled={inspecting || converting}
            onRemove={() => {
              inspectSeqRef.current += 1;
              setFile(null);
              setInspectResult(null);
              setResult(null);
              setError(null);
            }}
          />
        )}

        {inspecting && (
          <div className="rounded-2xl bg-[#0F1219] border border-white/[0.08] px-4 py-4 flex items-center gap-2.5 text-xs text-[#94A3B8]">
            <Loader2 className="h-4 w-4 animate-spin text-[#C4B5FD] shrink-0" />
            <span>Đang đọc thông tin font…</span>
          </div>
        )}

        {error && <ErrorBanner message={error} />}

        {inspectResult?.success && (
          <div className="rounded-2xl bg-[#0F1219] border border-white/[0.08] p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD] shrink-0">
                  <Type className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#F8FAFC] truncate">
                    {inspectResult.family || file?.name || 'Font'}
                  </div>
                  <div className="text-xs text-[#94A3B8] mt-0.5 truncate">
                    {[inspectResult.subfamily, inspectResult.full_name]
                      .filter(Boolean)
                      .join(' • ') || 'Không rõ kiểu chữ'}
                  </div>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border shrink-0 ${
                  hasVietnamese
                    ? 'bg-[#10B981]/12 text-[#6EE7B7] border-[#10B981]/25'
                    : 'bg-[#F59E0B]/12 text-[#FCD34D] border-[#F59E0B]/25'
                }`}
              >
                {hasVietnamese ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5" />
                )}
                <span>{hasVietnamese ? 'Hỗ trợ tiếng Việt' : 'Thiếu ký tự tiếng Việt'}</span>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <StatTile label="Family" value={inspectResult.family || '—'} />
              <StatTile label="Subfamily" value={inspectResult.subfamily || '—'} />
              <StatTile label="Số glyph" value={inspectResult.glyph_count ?? 0} />
              <StatTile label="Units per em" value={inspectResult.units_per_em ?? 0} />
              {inspectResult.version && (
                <StatTile label="Phiên bản" value={inspectResult.version} />
              )}
            </div>

            <FormatChips
              label="Định dạng đích"
              formats={formats}
              value={targetFormat}
              onChange={setTargetFormat}
              disabled={converting}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#94A3B8]">
                Chuyển đổi giữ nguyên cấu trúc outline; một số kiểu font có thể không tương thích TTF/OTF.
              </p>
              <button
                type="button"
                disabled={!file || !inspectResult || converting || inspecting}
                onClick={() => void handleConvert()}
                className={PRIMARY_BTN}
              >
                {converting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Type className="h-3.5 w-3.5" />
                )}
                <span>{converting ? 'Đang chuyển đổi font…' : 'Chuyển đổi font'}</span>
              </button>
            </div>
          </div>
        )}

        {result?.success && (
          <OutputCard
            filename={result.filename}
            meta={buildMeta(result.source_format, result.target_format, result.output_size)}
            downloadUrl={result.download_url}
          >
            {result.css_snippet && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#CBD5E1]">CSS @font-face</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCss()}
                    className={SMALL_BTN}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Sao chép CSS</span>
                  </button>
                </div>
                <pre className="rounded-xl bg-[#0B0D12] border border-white/[0.08] p-3 text-[11px] leading-relaxed text-[#CBD5E1] font-mono whitespace-pre overflow-auto">
                  {result.css_snippet}
                </pre>
              </div>
            )}
          </OutputCard>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Panel
// ---------------------------------------------------------------------------

export function UtilityHubPanel({
  initialTab = 'data',
  onUsageRefresh,
  onToast,
}: UtilityHubPanelProps) {
  const [activeTab, setActiveTab] = useState<UtilityTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const tabs: { id: UtilityTab; label: string; icon: LucideIcon }[] = [
    { id: 'data', label: 'Dữ liệu', icon: Braces },
    { id: 'archives', label: 'Nén & Giải nén', icon: Archive },
    { id: 'ebooks', label: 'E-book & Truyện', icon: BookOpen },
    { id: 'fonts', label: 'Font Studio', icon: Type },
  ];

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD]">
            <Package className="h-5 w-5" />
          </div>
          <h1
            className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Tiện ích &amp; Dữ liệu
          </h1>
        </div>
        <p className="text-sm text-[#94A3B8] max-w-3xl">
          Chuyển đổi dữ liệu JSON/YAML/XML/TOML/CSV/XLSX, đóng gói và giải nén kho lưu trữ,
          chuyển đổi e-book &amp; truyện tranh và chuyển đổi font chữ có kiểm tra tiếng Việt.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Công cụ Tiện ích & Dữ liệu"
        className="flex flex-wrap gap-1.5 rounded-2xl bg-[#11141C] border border-white/[0.08] p-1.5"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-[#8B5CF6] text-white'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'data' && <DataTab onUsageRefresh={onUsageRefresh} onToast={onToast} />}
      {activeTab === 'archives' && (
        <ArchivesTab onUsageRefresh={onUsageRefresh} onToast={onToast} />
      )}
      {activeTab === 'ebooks' && <EbooksTab onUsageRefresh={onUsageRefresh} onToast={onToast} />}
      {activeTab === 'fonts' && <FontsTab onUsageRefresh={onUsageRefresh} onToast={onToast} />}
    </div>
  );
}
