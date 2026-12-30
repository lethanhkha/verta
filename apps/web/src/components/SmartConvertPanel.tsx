import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  AudioLines,
  CheckCircle2,
  Clapperboard,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Loader2,
  Package,
  Upload,
  X,
} from 'lucide-react';
import { DesktopUpsellBanner, type OversizedFileInfo } from './DesktopUpsellBanner';
import {
  convertFiles,
  formatBytes,
  openOutputFolder,
  resolveApiUrl,
  type ConvertBatchResponse,
} from '../lib/engineClient';

interface SmartConvertPanelProps {
  mode: 'auto' | 'word-png' | 'txt-word';
  isLocal: boolean;
  isDesktopApp: boolean;
  maxFileMb: number;
  onJumpToGDoc: (url: string) => void;
  onOpenImageStudio?: () => void;
  onOpenAudioStudio?: () => void;
  onOpenVideoStudio?: () => void;
  onOpenUtilityHub?: (tab: 'data' | 'archives' | 'ebooks' | 'fonts') => void;
  onCloudCompleted: () => void;
  onNotify: (message: string) => void;
}

const AUDIO_EXTENSIONS = [
  '.mp3',
  '.wav',
  '.flac',
  '.m4a',
  '.ogg',
  '.aac',
  '.opus',
  '.wma',
  '.aiff',
  '.aif',
  '.amr',
];

const VIDEO_EXTENSIONS = [
  '.mp4',
  '.mkv',
  '.mov',
  '.avi',
  '.webm',
  '.wmv',
  '.flv',
  '.m4v',
  '.3gp',
  '.ts',
];

function isAudioFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function isVideoFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return VIDEO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

type UtilityTabTarget = 'data' | 'archives' | 'ebooks' | 'fonts';

const UTILITY_DATA_EXTENSIONS = ['.json', '.yaml', '.yml', '.xml', '.toml', '.csv', '.xlsx'];
const UTILITY_ARCHIVE_EXTENSIONS = ['.zip', '.7z', '.rar', '.tar', '.gz', '.tgz', '.bz2', '.xz'];
const UTILITY_EBOOK_EXTENSIONS = ['.epub', '.mobi', '.azw3', '.fb2', '.cbz', '.cbr'];
const UTILITY_FONT_EXTENSIONS = ['.ttf', '.otf', '.woff', '.woff2'];

function detectUtilityTab(name: string): UtilityTabTarget | null {
  const lower = name.toLowerCase();
  if (UTILITY_DATA_EXTENSIONS.some((ext) => lower.endsWith(ext))) return 'data';
  if (UTILITY_ARCHIVE_EXTENSIONS.some((ext) => lower.endsWith(ext))) return 'archives';
  if (UTILITY_EBOOK_EXTENSIONS.some((ext) => lower.endsWith(ext))) return 'ebooks';
  if (UTILITY_FONT_EXTENSIONS.some((ext) => lower.endsWith(ext))) return 'fonts';
  return null;
}

const UTILITY_TAB_COPY: Record<
  UtilityTabTarget,
  { title: string; hint: string; button: string }
> = {
  data: {
    title: 'dữ liệu',
    hint: 'JSON, YAML, XML, TOML, CSV và XLSX',
    button: 'Công cụ Dữ liệu',
  },
  archives: {
    title: 'gói nén',
    hint: 'đổi định dạng gói nén hoặc xem nội dung',
    button: 'Nén & Giải nén',
  },
  ebooks: {
    title: 'e-book / truyện tranh',
    hint: 'EPUB, MOBI, AZW3, FB2, CBZ và CBR',
    button: 'E-book & Truyện',
  },
  fonts: {
    title: 'font chữ',
    hint: 'chuyển đổi TTF, OTF, WOFF, WOFF2 và kiểm tra tiếng Việt',
    button: 'Font Studio',
  },
};

const MODE_COPY = {
  auto: {
    title: 'Tự động nhận diện',
    subtitle: 'Kéo thả ảnh WebP/HEIC, tài liệu Word (.doc/.docx), file văn bản TXT hoặc dữ liệu, gói nén, e-book và font chữ. Hệ thống tự chọn bộ chuyển đổi phù hợp.',
    accept:
      '.webp,.heic,.heif,.doc,.docx,.txt,.pdf,.mp3,.wav,.flac,.m4a,.ogg,.aac,.opus,.wma,.aiff,.aif,.amr,.json,.yaml,.yml,.xml,.toml,.csv,.xlsx,.zip,.7z,.rar,.tar,.gz,.tgz,.bz2,.xz,.epub,.mobi,.azw3,.fb2,.cbz,.cbr,.ttf,.otf,.woff,.woff2',
    hint: 'Hỗ trợ .webp, .heic, .heif, .doc, .docx, .txt, .pdf — âm thanh mở Audio Studio, dữ liệu/nén/e-book/font mở Tiện ích & Dữ liệu',
    apiMode: 'auto',
    showDpi: true,
  },
  'word-png': {
    title: 'Word → PNG sắc nét',
    subtitle: 'Chuyển đổi từng trang tài liệu .doc/.docx thành ảnh PNG độ phân giải cao, giữ nguyên bố cục và font tiếng Việt.',
    accept: '.doc,.docx',
    hint: 'Chỉ nhận file .doc, .docx',
    apiMode: 'word_to_png',
    showDpi: true,
  },
  'txt-word': {
    title: 'TXT → Word chuẩn tiếng Việt',
    subtitle: 'Tự động nhận diện bảng mã tiếng Việt (UTF-8, Windows-1258, TCVN3) và xuất file .docx sạch đẹp.',
    accept: '.txt',
    hint: 'Chỉ nhận file .txt',
    apiMode: 'txt_to_word',
    showDpi: false,
  },
} as const;

export function SmartConvertPanel({
  mode,
  isLocal,
  isDesktopApp,
  maxFileMb,
  onJumpToGDoc,
  onOpenImageStudio,
  onOpenAudioStudio,
  onOpenVideoStudio,
  onOpenUtilityHub,
  onCloudCompleted,
  onNotify,
}: SmartConvertPanelProps) {
  const copy = MODE_COPY[mode];
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [dpi, setDpi] = useState<number>(150);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oversizedFiles, setOversizedFiles] = useState<OversizedFileInfo[]>([]);
  const [batch, setBatch] = useState<ConvertBatchResponse | null>(null);
  const [detectedAudioFiles, setDetectedAudioFiles] = useState<string[]>([]);
  const [detectedVideoFiles, setDetectedVideoFiles] = useState<string[]>([]);
  const [detectedUtilityFiles, setDetectedUtilityFiles] = useState<string[]>([]);
  const [detectedUtilityTab, setDetectedUtilityTab] = useState<UtilityTabTarget | null>(null);
  const [quickGdocUrl, setQuickGdocUrl] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const runConversion = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;

    const maxBytes = !isDesktopApp && maxFileMb > 0 ? maxFileMb * 1024 * 1024 : 0;
    const tooLarge = maxBytes > 0 ? list.filter((f) => f.size > maxBytes) : [];
    const allowed = maxBytes > 0 ? list.filter((f) => f.size <= maxBytes) : list;

    if (tooLarge.length > 0) {
      setOversizedFiles(tooLarge.map((f) => ({ name: f.name, size: f.size })));
    } else {
      setOversizedFiles([]);
    }

    if (allowed.length === 0) {
      setError(null);
      return;
    }

    setError(null);
    setProcessing(true);
    try {
      const res = await convertFiles(allowed, copy.apiMode, dpi);
      setBatch(res);
      onCloudCompleted();
      if (res.success_count > 0) {
        onNotify(`Đã chuyển đổi xong ${res.success_count}/${res.total} file.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chuyển đổi thất bại.');
    } finally {
      setProcessing(false);
    }
  };

  const handleIncomingFiles = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;

    const audioFiles = list.filter((f) => isAudioFileName(f.name));
    const videoFiles = list.filter((f) => isVideoFileName(f.name));
    const utilityFiles = list.filter(
      (f) => !isAudioFileName(f.name) && !isVideoFileName(f.name) && detectUtilityTab(f.name) !== null,
    );
    setDetectedAudioFiles(audioFiles.map((f) => f.name));
    setDetectedVideoFiles(videoFiles.map((f) => f.name));
    if (utilityFiles.length > 0) {
      setDetectedUtilityFiles(utilityFiles.map((f) => f.name));
      setDetectedUtilityTab(detectUtilityTab(utilityFiles[0].name));
    } else {
      setDetectedUtilityFiles([]);
      setDetectedUtilityTab(null);
    }
    if (audioFiles.length > 0 || videoFiles.length > 0 || utilityFiles.length > 0) {
      const remaining = list.filter(
        (f) =>
          !isAudioFileName(f.name) &&
          !isVideoFileName(f.name) &&
          detectUtilityTab(f.name) === null,
      );
      if (remaining.length > 0) {
        void runConversion(remaining);
      } else {
        setError(null);
        setOversizedFiles([]);
      }
      return;
    }

    void runConversion(list);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      handleIncomingFiles(e.dataTransfer.files);
    }
  };

  const handleQuickGdoc = (e: FormEvent) => {
    e.preventDefault();
    if (!quickGdocUrl.trim()) return;
    onJumpToGDoc(quickGdocUrl.trim());
    setQuickGdocUrl('');
  };

  const handleOpenFolder = async () => {
    try {
      const res = await openOutputFolder();
      onNotify(res.message || 'Đã mở thư mục output.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể mở thư mục output.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1
            className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {copy.title}
          </h1>
          <p className="text-sm text-[#94A3B8] max-w-2xl">{copy.subtitle}</p>
        </div>

        {copy.showDpi && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#141821] border border-white/[0.08]">
            {[150, 200, 300].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setDpi(val)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium tabular-nums transition-colors ${
                  dpi === val
                    ? 'bg-[#8B5CF6] text-white'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {val} DPI
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Smart Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl studio-glass p-6 md:p-10 transition-colors ${
          dragging ? 'border-[#8B5CF6] bg-[#8B5CF6]/10' : 'border-dashed border-white/[0.14]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={copy.accept}
          onChange={(e) => {
            if (e.target.files) handleIncomingFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />

        <div className="flex flex-col items-center text-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD]">
            {processing ? <Loader2 className="h-6 w-6 animate-spin" /> : <Upload className="h-6 w-6" />}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#F8FAFC]">
              {processing ? 'Đang xử lý tệp của bạn…' : 'Kéo và thả nhiều tệp vào đây'}
            </p>
            <p className="text-xs text-[#94A3B8]">{copy.hint}</p>
          </div>
          <button
            type="button"
            disabled={processing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white transition-colors"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Chọn tệp từ máy</span>
          </button>
        </div>

        {mode === 'auto' && (
          <form
            onSubmit={handleQuickGdoc}
            className="mt-8 pt-6 border-t border-white/[0.08] flex flex-col sm:flex-row gap-2.5 max-w-2xl mx-auto"
          >
            <div className="relative flex-1">
              <Globe className="h-4 w-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                value={quickGdocUrl}
                onChange={(e) => setQuickGdocUrl(e.target.value)}
                placeholder="Hoặc dán link Google Docs để tách tab thành PNG…"
                className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] pl-9 pr-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#8B5CF6]"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.10] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors shrink-0"
            >
              <span>Mở Google Docs</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        )}
      </div>

      <DesktopUpsellBanner
        oversizedFiles={oversizedFiles}
        maxFileMb={maxFileMb}
        onDismiss={() => setOversizedFiles([])}
        onOpenImageStudio={onOpenImageStudio}
      />

      {detectedUtilityFiles.length > 0 && detectedUtilityTab && (
        <div className="rounded-2xl bg-[#8B5CF6]/[0.08] border border-[#8B5CF6]/30 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD] shrink-0 mt-0.5">
                <Package className="h-4 w-4" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3 className="text-sm font-semibold text-[#F8FAFC]">
                  Phát hiện {detectedUtilityFiles.length} tệp{' '}
                  {UTILITY_TAB_COPY[detectedUtilityTab].title}
                </h3>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  Mở <span className="font-medium text-[#E2E8F0]">Tiện ích &amp; Dữ liệu</span>{' '}
                  để chuyển đổi {UTILITY_TAB_COPY[detectedUtilityTab].hint}.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {detectedUtilityFiles.slice(0, 4).map((name, idx) => (
                    <span
                      key={`${name}-${idx}`}
                      className="max-w-[220px] truncate rounded-lg bg-[#0F1219] border border-white/[0.08] px-2 py-1 text-[11px] text-[#CBD5E1]"
                    >
                      {name}
                    </span>
                  ))}
                  {detectedUtilityFiles.length > 4 && (
                    <span className="text-[11px] text-[#94A3B8]">
                      +{detectedUtilityFiles.length - 4} tệp khác
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setDetectedUtilityFiles([]);
                setDetectedUtilityTab(null);
              }}
              aria-label="Đóng gợi ý Tiện ích & Dữ liệu"
              className="p-1 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {onOpenUtilityHub && (
            <div className="sm:pl-12">
              <button
                type="button"
                onClick={() => onOpenUtilityHub(detectedUtilityTab)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
              >
                <Package className="h-3.5 w-3.5" />
                <span>Mở {UTILITY_TAB_COPY[detectedUtilityTab].button}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {detectedVideoFiles.length > 0 && (
        <div className="rounded-2xl bg-[#8B5CF6]/[0.08] border border-[#8B5CF6]/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD] shrink-0">
              <Clapperboard className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#F8FAFC]">
                Phát hiện {detectedVideoFiles.length} tệp video
              </h3>
              <p className="text-xs text-[#94A3B8]">
                Mở trong <span className="text-[#E2E8F0] font-medium">Video &amp; GIF Studio</span> để chuyển đổi, nén Target MB, xuất GIF hoặc trích xuất phụ đề.
              </p>
            </div>
          </div>
          {onOpenVideoStudio && (
            <button
              type="button"
              onClick={onOpenVideoStudio}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors shrink-0"
            >
              <span>Mở Video &amp; GIF Studio</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {detectedAudioFiles.length > 0 && (
        <div className="rounded-2xl bg-[#10B981]/[0.07] border border-[#10B981]/25 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-[#10B981]/15 border border-[#10B981]/30 flex items-center justify-center text-[#6EE7B7] shrink-0 mt-0.5">
                <AudioLines className="h-4 w-4" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3 className="text-sm font-semibold text-[#F8FAFC]">
                  Phát hiện {detectedAudioFiles.length} tệp âm thanh
                </h3>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  Chuyển các tệp này sang{' '}
                  <span className="font-medium text-[#E2E8F0]">Audio Studio</span> để chuyển đổi 10
                  định dạng, tách âm thanh từ video, cắt hoặc ghép với chất lượng tốt hơn.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {detectedAudioFiles.slice(0, 4).map((name, idx) => (
                    <span
                      key={`${name}-${idx}`}
                      className="max-w-[220px] truncate rounded-lg bg-[#0F1219] border border-white/[0.08] px-2 py-1 text-[11px] text-[#CBD5E1]"
                    >
                      {name}
                    </span>
                  ))}
                  {detectedAudioFiles.length > 4 && (
                    <span className="text-[11px] text-[#94A3B8]">
                      +{detectedAudioFiles.length - 4} tệp khác
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDetectedAudioFiles([])}
              aria-label="Đóng gợi ý Audio Studio"
              className="p-1 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {onOpenAudioStudio && (
            <div className="sm:pl-12">
              <button
                type="button"
                onClick={onOpenAudioStudio}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#10B981] hover:bg-[#059669] text-white transition-colors"
              >
                <AudioLines className="h-3.5 w-3.5" />
                <span>Mở Audio Studio</span>
              </button>
            </div>
          )}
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

      {/* Results Queue */}
      {batch && (
        <div className="rounded-2xl studio-glass overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
            <div className="text-xs font-medium text-[#F8FAFC] tabular-nums">
              Kết quả: {batch.success_count}/{batch.total} tệp thành công
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isLocal && (
                <button
                  type="button"
                  onClick={handleOpenFolder}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.08] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Mở thư mục</span>
                </button>
              )}
              {batch.has_outputs && (
                <a
                  href={resolveApiUrl(`/api/download-batch-zip/${batch.batch_id}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Tải tất cả .ZIP</span>
                </a>
              )}
            </div>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {batch.results.map((item, idx) => (
              <div key={`${item.original_name}-${idx}`} className="relative px-4 py-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {item.success ? (
                      <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-[#EF4444] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F8FAFC] truncate">
                        {item.original_name}
                      </div>
                      <div
                        className={`text-xs mt-0.5 ${
                          item.success ? 'text-[#94A3B8]' : 'text-[#FCA5A5]'
                        }`}
                      >
                        {item.success ? item.message || `${item.output_files.length} tệp xuất` : item.error}
                      </div>
                    </div>
                  </div>
                </div>

                {item.output_files.length > 0 && (
                  <div className="flex flex-wrap gap-2 pl-6">
                    {item.output_files.map((out) => (
                      <div
                        key={out.filename}
                        className="flex items-center gap-2 rounded-lg bg-[#0F1219] border border-white/[0.08] px-2.5 py-1.5 text-xs"
                      >
                        {out.is_image && out.preview_url && (
                          <button
                            type="button"
                            onClick={() => setPreviewUrl(out.preview_url)}
                            className="h-6 w-6 rounded overflow-hidden border border-white/10 shrink-0 hover:border-[#8B5CF6]"
                            title="Xem trước ảnh"
                          >
                            <img
                              src={resolveApiUrl(out.preview_url)}
                              alt={out.filename}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        )}
                        <span className="max-w-[180px] truncate text-[#E2E8F0]">{out.filename}</span>
                        <span className="text-[#94A3B8] tabular-nums">{formatBytes(out.size_bytes)}</span>
                        <a
                          href={resolveApiUrl(out.download_url)}
                          download
                          aria-label={`Tải ${out.filename}`}
                          className="p-1 rounded text-[#C4B5FD] hover:bg-[#8B5CF6]/20 transition-colors"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  className={`absolute bottom-0 left-0 right-0 h-[2px] ${
                    item.success ? 'bg-[#10B981]/50' : 'bg-[#EF4444]/50'
                  }`}
                />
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
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Mở tab mới</span>
              </a>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                aria-label="Đóng"
                className="p-1 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={resolveApiUrl(previewUrl)}
              alt="Xem trước kết quả"
              className="max-h-[72vh] w-auto object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
}
