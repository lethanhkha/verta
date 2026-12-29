import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DesktopUpsellBanner, type OversizedFileInfo } from './DesktopUpsellBanner';
import {
  comparePdfs,
  compressPdf,
  fetchPdfThumbnails,
  formatBytes,
  imagesToPdf,
  mergePdfs,
  ocrPdf,
  organizePdf,
  pdfToImages,
  protectPdf,
  resolveApiUrl,
  watermarkPdf,
  type PdfCompareResponse,
  type PdfSingleOutputResponse,
  type PdfToImagesResponse,
} from '../lib/engineClient';

type ToolkitTab =
  | 'merge'
  | 'compress'
  | 'pdf-to-img'
  | 'img-to-pdf'
  | 'organize'
  | 'watermark'
  | 'protect'
  | 'ocr-compare';

interface PdfToolkitPanelProps {
  isDesktopApp: boolean;
  maxFileMb: number;
  onCloudCompleted: () => void;
  onNotify: (message: string) => void;
}

interface OrganizePageItem {
  uid: string;
  page: number;
  baseRotation: number;
  rotate: number;
  previewUrl: string;
}

const TABS: { id: ToolkitTab; label: string; pro?: boolean }[] = [
  { id: 'merge', label: 'Gộp PDF' },
  { id: 'compress', label: 'Nén PDF' },
  { id: 'pdf-to-img', label: 'PDF → Ảnh' },
  { id: 'img-to-pdf', label: 'Ảnh → PDF' },
  { id: 'organize', label: 'Sắp xếp & Xoay', pro: true },
  { id: 'watermark', label: 'Watermark & Số trang', pro: true },
  { id: 'protect', label: 'Khóa mật khẩu', pro: true },
  { id: 'ocr-compare', label: 'OCR & So sánh', pro: true },
];

const INPUT_CLASS =
  'w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]';
const LABEL_CLASS = 'block text-xs font-medium text-[#CBD5E1]';

const formatPercent = (value?: number): string => {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return `${Math.round(value * 10) / 10}%`;
};

const pageStatusLabel = (status: string): string => {
  switch (status) {
    case 'unchanged':
      return 'Không đổi';
    case 'modified':
      return 'Thay đổi';
    case 'added':
      return 'Thêm mới';
    case 'removed':
      return 'Đã xóa';
    default:
      return status;
  }
};

const pageStatusClass = (status: string): string => {
  switch (status) {
    case 'unchanged':
      return 'bg-[#10B981]/12 text-[#6EE7B7] border-[#10B981]/25';
    case 'modified':
      return 'bg-[#F59E0B]/12 text-[#FCD34D] border-[#F59E0B]/25';
    case 'added':
      return 'bg-[#8B5CF6]/15 text-[#C4B5FD] border-[#8B5CF6]/30';
    case 'removed':
      return 'bg-[#EF4444]/12 text-[#FCA5A5] border-[#EF4444]/25';
    default:
      return 'bg-white/[0.06] text-[#CBD5E1] border-white/[0.10]';
  }
};

const diffLineClass = (line: string): string => {
  if (line.startsWith('@@')) return 'text-[#C4B5FD] bg-[#8B5CF6]/10';
  if (line.startsWith('+') && !line.startsWith('+++')) return 'text-[#6EE7B7] bg-[#10B981]/10';
  if (line.startsWith('-') && !line.startsWith('---')) return 'text-[#FCA5A5] bg-[#EF4444]/10';
  return 'text-[#94A3B8]';
};

export function PdfToolkitPanel({
  isDesktopApp,
  maxFileMb,
  onCloudCompleted,
  onNotify,
}: PdfToolkitPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const compareARef = useRef<HTMLInputElement>(null);
  const compareBRef = useRef<HTMLInputElement>(null);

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

  // Organize & rotate
  const [organizeOutputName, setOrganizeOutputName] = useState('organized.pdf');
  const [thumbLoading, setThumbLoading] = useState(false);
  const [organizePages, setOrganizePages] = useState<OrganizePageItem[]>([]);
  const [organizeOriginalPages, setOrganizeOriginalPages] = useState<OrganizePageItem[]>([]);
  const [thumbTruncated, setThumbTruncated] = useState(false);

  // Watermark & page numbers
  const [wmText, setWmText] = useState('');
  const [wmPosition, setWmPosition] = useState('center');
  const [wmAngle, setWmAngle] = useState(45);
  const [wmOpacity, setWmOpacity] = useState(0.3);
  const [wmFontSize, setWmFontSize] = useState(48);
  const [wmColor, setWmColor] = useState('#8B5CF6');
  const [addPageNumbers, setAddPageNumbers] = useState(false);
  const [pageNumberPosition, setPageNumberPosition] = useState('bottom-center');

  // Protect
  const [userPassword, setUserPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowCopy, setAllowCopy] = useState(false);

  // OCR & Compare
  const [ocrSubMode, setOcrSubMode] = useState<'ocr' | 'compare'>('ocr');
  const [ocrLanguages, setOcrLanguages] = useState<'vie+eng' | 'vie' | 'eng'>('vie+eng');
  const [ocrFormat, setOcrFormat] = useState<'searchable_pdf' | 'docx' | 'txt'>('searchable_pdf');
  const [ocrDpi, setOcrDpi] = useState(150);
  const [compareA, setCompareA] = useState<File | null>(null);
  const [compareB, setCompareB] = useState<File | null>(null);
  const [compareResult, setCompareResult] = useState<PdfCompareResponse | null>(null);
  const [expandedPages, setExpandedPages] = useState<Record<number, boolean>>({});

  const resetResults = () => {
    setError(null);
    setSingleResult(null);
    setImagesResult(null);
    setCompareResult(null);
    setExpandedPages({});
  };

  const switchTab = (next: ToolkitTab) => {
    setTab(next);
    setFiles([]);
    setOversizedFiles([]);
    setOrganizePages([]);
    setOrganizeOriginalPages([]);
    setThumbLoading(false);
    setThumbTruncated(false);
    setCompareA(null);
    setCompareB(null);
    resetResults();
    if (next === 'merge') setOutputName('merged.pdf');
    if (next === 'img-to-pdf') setOutputName('images.pdf');
    if (next === 'organize') setOrganizeOutputName('organized.pdf');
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
    if (tab === 'organize') {
      setOrganizePages([]);
      setOrganizeOriginalPages([]);
      setThumbTruncated(false);
    }
  };

  const loadThumbnails = async (file: File) => {
    setThumbLoading(true);
    setOrganizePages([]);
    setOrganizeOriginalPages([]);
    setThumbTruncated(false);
    try {
      const res = await fetchPdfThumbnails(file);
      if (!res.success) {
        setError(res.error || 'Không thể tạo ảnh xem trước PDF.');
        return;
      }
      const mapped: OrganizePageItem[] = (res.pages ?? []).map((p, idx) => ({
        uid: `${p.page}-${idx}`,
        page: p.page,
        baseRotation: p.rotation ?? 0,
        rotate: 0,
        previewUrl: p.preview_url,
      }));
      setOrganizePages(mapped);
      setOrganizeOriginalPages(mapped);
      setThumbTruncated(Boolean(res.truncated));
      if (res.message) onNotify(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo ảnh xem trước PDF.');
    } finally {
      setThumbLoading(false);
    }
  };

  const moveOrganizePage = (index: number, delta: -1 | 1) => {
    setOrganizePages((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const rotateOrganizePage = (index: number) => {
    setOrganizePages((prev) =>
      prev.map((p, i) => (i === index ? { ...p, rotate: (p.rotate + 90) % 360 } : p)),
    );
  };

  const deleteOrganizePage = (index: number) => {
    setOrganizePages((prev) => prev.filter((_, i) => i !== index));
  };

  const resetOrganizePages = () => {
    setOrganizePages(organizeOriginalPages.map((p) => ({ ...p })));
  };

  const handleComparePick = (slot: 'a' | 'b', picked: File | null) => {
    if (!picked) return;
    const maxBytes = !isDesktopApp && maxFileMb > 0 ? maxFileMb * 1024 * 1024 : 0;
    if (maxBytes > 0 && picked.size > maxBytes) {
      setOversizedFiles([{ name: picked.name, size: picked.size }]);
      return;
    }
    setOversizedFiles([]);
    setError(null);
    setCompareResult(null);
    setExpandedPages({});
    if (slot === 'a') setCompareA(picked);
    else setCompareB(picked);
  };

  const clearCompareSlot = (slot: 'a' | 'b') => {
    if (slot === 'a') setCompareA(null);
    else setCompareB(null);
    setCompareResult(null);
    setExpandedPages({});
    setError(null);
  };

  const handleRun = async () => {
    const maxBytes = !isDesktopApp && maxFileMb > 0 ? maxFileMb * 1024 * 1024 : 0;

    if (tab === 'ocr-compare' && ocrSubMode === 'compare') {
      if (!compareA || !compareB) return;
      const tooLarge = maxBytes > 0 ? [compareA, compareB].filter((f) => f.size > maxBytes) : [];
      if (tooLarge.length > 0) {
        setOversizedFiles(tooLarge.map((f) => ({ name: f.name, size: f.size })));
        resetResults();
        return;
      }
      setOversizedFiles([]);
      resetResults();
      setProcessing(true);
      try {
        const res = await comparePdfs(compareA, compareB);
        if (!res.success) {
          setError(res.error || 'So sánh PDF thất bại.');
          return;
        }
        setCompareResult(res);
        onCloudCompleted();
        onNotify(res.message || 'So sánh PDF thành công.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'So sánh PDF thất bại.');
      } finally {
        setProcessing(false);
      }
      return;
    }

    if (files.length === 0) return;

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
      } else if (tab === 'organize') {
        if (organizePages.length === 0) {
          setError('Chưa có trang PDF nào để sắp xếp.');
          return;
        }
        const operations = organizePages.map((p) => ({
          page: p.page,
          rotate: (((p.baseRotation + p.rotate) % 360) + 360) % 360,
        }));
        const res = await organizePdf(
          files[0],
          operations,
          organizeOutputName.trim() || 'organized.pdf',
        );
        setSingleResult(res);
        onCloudCompleted();
        onNotify(res.message || 'Sắp xếp PDF thành công.');
      } else if (tab === 'watermark') {
        if (!wmText.trim() && !addPageNumbers) {
          setError('Nhập nội dung watermark hoặc bật đánh số trang.');
          return;
        }
        const res = await watermarkPdf(files[0], {
          text: wmText.trim(),
          position: wmPosition,
          opacity: wmOpacity,
          fontSize: wmFontSize,
          angle: wmAngle,
          colorHex: wmColor,
          addPageNumbers,
          pageNumberPosition,
        });
        setSingleResult(res);
        onCloudCompleted();
        onNotify(res.message || 'Thêm watermark PDF thành công.');
      } else if (tab === 'protect') {
        if (!userPassword.trim()) {
          setError('Nhập mật khẩu người dùng để khóa PDF.');
          return;
        }
        const res = await protectPdf(files[0], {
          userPassword: userPassword.trim(),
          ownerPassword: ownerPassword.trim() || undefined,
          allowPrint,
          allowCopy,
        });
        setSingleResult(res);
        onCloudCompleted();
        onNotify(res.message || 'Khóa mật khẩu PDF thành công.');
      } else if (tab === 'ocr-compare') {
        const res = await ocrPdf(files[0], {
          languages: ocrLanguages,
          outputFormat: ocrFormat,
          dpi: ocrDpi,
        });
        setSingleResult(res);
        onCloudCompleted();
        onNotify(res.message || 'OCR PDF thành công.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xử lý thất bại.');
    } finally {
      setProcessing(false);
    }
  };

  const isCompareMode = tab === 'ocr-compare' && ocrSubMode === 'compare';
  const accept = tab === 'img-to-pdf' ? 'image/*' : '.pdf,application/pdf';
  const multiple = tab === 'merge' || tab === 'img-to-pdf';
  const runDisabled =
    processing ||
    (isCompareMode
      ? !compareA || !compareB
      : files.length === 0 ||
        (tab === 'organize' && (thumbLoading || organizePages.length === 0)));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          PDF Studio
        </h1>
        <p className="text-sm text-[#94A3B8]">
          Gộp, nén, chuyển đổi PDF ↔ Ảnh, sắp xếp & xoay trang, watermark, khóa mật khẩu, OCR và so sánh PDF.
        </p>
      </div>

      {/* Sub-tab Switcher */}
      <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-[#141821] border border-white/[0.08]">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => switchTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              tab === t.id ? 'bg-[#8B5CF6] text-white' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <span>{t.label}</span>
            {t.pro && (
              <span
                className={`px-1 py-0.5 rounded text-[9px] font-semibold uppercase tracking-[0.04em] ${
                  tab === t.id
                    ? 'bg-white/20 text-white'
                    : 'bg-[#F59E0B]/12 text-[#FCD34D] border border-[#F59E0B]/25'
                }`}
              >
                Pro
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Workspace Card */}
      <div className="rounded-2xl studio-glass p-5 space-y-4">
        {tab === 'ocr-compare' && (
          <div className="inline-flex gap-1 p-1 rounded-xl bg-[#0F1219] border border-white/[0.08]">
            {(
              [
                { id: 'ocr', label: 'OCR PDF' },
                { id: 'compare', label: 'So sánh 2 PDF' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  setOcrSubMode(mode.id);
                  resetResults();
                }}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  ocrSubMode === mode.id
                    ? 'bg-[#8B5CF6] text-white'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        )}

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
                if (tab === 'organize') {
                  void loadThumbnails(allowed[0]);
                }
              }
              resetResults();
            }
            e.target.value = '';
          }}
          className="hidden"
        />

        <input
          ref={compareARef}
          type="file"
          accept=".pdf,application/pdf"
          onChange={(e) => {
            const picked = e.target.files?.[0] ?? null;
            handleComparePick('a', picked);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={compareBRef}
          type="file"
          accept=".pdf,application/pdf"
          onChange={(e) => {
            const picked = e.target.files?.[0] ?? null;
            handleComparePick('b', picked);
            e.target.value = '';
          }}
          className="hidden"
        />

        {isCompareMode ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { key: 'a' as const, label: 'Tệp A (bản gốc)', file: compareA, inputRef: compareARef },
                { key: 'b' as const, label: 'Tệp B (bản so sánh)', file: compareB, inputRef: compareBRef },
              ]
            ).map((slot) => (
              <div
                key={slot.key}
                className="rounded-xl bg-[#0F1219] border border-white/[0.08] p-3 space-y-2.5"
              >
                <div className="text-xs font-medium text-[#CBD5E1]">{slot.label}</div>
                {slot.file ? (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-[#F8FAFC] truncate">{slot.file.name}</div>
                      <div className="text-[#94A3B8] tabular-nums mt-0.5">
                        {formatBytes(slot.file.size)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => clearCompareSlot(slot.key)}
                      aria-label="Bỏ tệp đã chọn"
                      className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#FCA5A5] hover:bg-[#EF4444]/15 transition-colors shrink-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B]">Chưa chọn tệp PDF</p>
                )}
                <button
                  type="button"
                  onClick={() => slot.inputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.10] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{slot.file ? 'Đổi tệp' : 'Chọn tệp PDF'}</span>
                </button>
              </div>
            ))}
          </div>
        ) : (
          <>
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
                  <div
                    key={`${f.name}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[#64748B] tabular-nums w-5">{idx + 1}.</span>
                      <span className="text-[#F8FAFC] truncate">{f.name}</span>
                      <span className="text-[#94A3B8] tabular-nums shrink-0">
                        {formatBytes(f.size)}
                      </span>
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
          </>
        )}

        {/* Options per tab */}
        {(tab === 'merge' || tab === 'img-to-pdf') && (
          <div className="space-y-1.5 max-w-sm">
            <label htmlFor="toolkit-output-name" className={LABEL_CLASS}>
              Tên tệp xuất
            </label>
            <input
              id="toolkit-output-name"
              type="text"
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
              className={INPUT_CLASS}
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
                    imageFormat === fmt
                      ? 'bg-[#8B5CF6] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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

        {tab === 'organize' && (
          <div className="space-y-4">
            {files.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">
                Chọn 1 tệp PDF để tải ảnh xem trước và sắp xếp trang.
              </p>
            ) : thumbLoading ? (
              <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#8B5CF6]" />
                <span>Đang tạo ảnh xem trước các trang…</span>
              </div>
            ) : organizePages.length > 0 ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-[#CBD5E1] tabular-nums">
                    {organizePages.length} trang
                    {organizePages.length !== organizeOriginalPages.length &&
                      ` / ${organizeOriginalPages.length} gốc`}
                    {thumbTruncated && (
                      <span className="ml-2 text-[#FCD34D]">Chỉ hiển thị tối đa 80 trang đầu</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={resetOrganizePages}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.10] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Đặt lại</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {organizePages.map((p, idx) => {
                    const totalRot = (((p.baseRotation + p.rotate) % 360) + 360) % 360;
                    return (
                      <div
                        key={p.uid}
                        className="rounded-xl bg-[#0F1219] border border-white/[0.08] overflow-hidden flex flex-col"
                      >
                        <div className="relative aspect-[3/4] bg-[#0B0D12] flex items-center justify-center overflow-hidden">
                          <img
                            src={resolveApiUrl(p.previewUrl)}
                            alt={`Trang ${p.page}`}
                            className="max-w-full max-h-full object-contain transition-transform duration-200"
                            style={{ transform: `rotate(${totalRot}deg)` }}
                          />
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#0B0D12]/85 border border-white/[0.10] text-[10px] font-medium text-[#CBD5E1] tabular-nums">
                            {idx + 1}
                          </span>
                          {totalRot !== 0 && (
                            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#8B5CF6]/25 border border-[#8B5CF6]/40 text-[10px] font-medium text-[#E9D5FF] tabular-nums">
                              {totalRot}°
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-0.5 px-1.5 py-1.5 border-t border-white/[0.06]">
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => moveOrganizePage(idx, -1)}
                              disabled={idx === 0}
                              aria-label="Chuyển sang trái"
                              title="Chuyển sang trái"
                              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                            >
                              <ChevronLeft className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveOrganizePage(idx, 1)}
                              disabled={idx === organizePages.length - 1}
                              aria-label="Chuyển sang phải"
                              title="Chuyển sang phải"
                              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                            >
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => rotateOrganizePage(idx)}
                              aria-label="Xoay thêm 90 độ"
                              title="Xoay +90°"
                              className="p-1.5 rounded-lg text-[#C4B5FD] hover:bg-[#8B5CF6]/20 transition-colors"
                            >
                              <RotateCw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteOrganizePage(idx)}
                              aria-label="Xóa trang"
                              title="Xóa trang"
                              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#FCA5A5] hover:bg-[#EF4444]/15 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="text-xs text-[#94A3B8]">Không có ảnh xem trước trang nào.</p>
            )}

            <div className="space-y-1.5 max-w-sm">
              <label htmlFor="organize-output-name" className={LABEL_CLASS}>
                Tên tệp xuất
              </label>
              <input
                id="organize-output-name"
                type="text"
                value={organizeOutputName}
                onChange={(e) => setOrganizeOutputName(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
        )}

        {tab === 'watermark' && (
          <div className="space-y-4">
            <div className="space-y-1.5 max-w-md">
              <label htmlFor="wm-text" className={LABEL_CLASS}>
                Nội dung watermark
              </label>
              <input
                id="wm-text"
                type="text"
                value={wmText}
                onChange={(e) => setWmText(e.target.value)}
                placeholder="Ví dụ: BẢN NHÁP / CONFIDENTIAL"
                className={INPUT_CLASS}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="wm-position" className={LABEL_CLASS}>
                  Vị trí
                </label>
                <select
                  id="wm-position"
                  value={wmPosition}
                  onChange={(e) => setWmPosition(e.target.value)}
                  className={INPUT_CLASS}
                >
                  <option value="center">Giữa trang</option>
                  <option value="top-left">Trên trái</option>
                  <option value="top-right">Trên phải</option>
                  <option value="bottom-left">Dưới trái</option>
                  <option value="bottom-right">Dưới phải</option>
                  <option value="tile">Lặp toàn trang</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="wm-angle" className={LABEL_CLASS}>
                  Góc xoay
                </label>
                <select
                  id="wm-angle"
                  value={wmAngle}
                  onChange={(e) => setWmAngle(Number(e.target.value))}
                  className={INPUT_CLASS}
                >
                  {[0, 30, 45, -45].map((deg) => (
                    <option key={deg} value={deg}>
                      {deg}°
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="wm-font-size" className={LABEL_CLASS}>
                  Cỡ chữ
                </label>
                <input
                  id="wm-font-size"
                  type="number"
                  min={8}
                  max={200}
                  value={wmFontSize}
                  onChange={(e) => setWmFontSize(Math.max(8, Number(e.target.value) || 8))}
                  className={`${INPUT_CLASS} tabular-nums`}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="wm-opacity" className={LABEL_CLASS}>
                  Độ mờ <span className="tabular-nums text-[#94A3B8]">{wmOpacity.toFixed(2)}</span>
                </label>
                <input
                  id="wm-opacity"
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={wmOpacity}
                  onChange={(e) => setWmOpacity(Number(e.target.value))}
                  className="w-full accent-[#8B5CF6]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="wm-color" className={LABEL_CLASS}>
                  Màu sắc
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="wm-color"
                    type="color"
                    value={wmColor}
                    onChange={(e) => setWmColor(e.target.value)}
                    className="h-9 w-12 rounded-lg bg-[#0F1219] border border-white/[0.10] cursor-pointer"
                  />
                  <span className="text-xs text-[#CBD5E1] font-mono uppercase tabular-nums">
                    {wmColor}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={addPageNumbers}
                  onChange={(e) => setAddPageNumbers(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#8B5CF6]"
                />
                <span>Đánh số trang (Trang 1/N)</span>
              </label>
              <div className="flex items-center gap-2">
                <label htmlFor="wm-page-num-pos" className="text-xs text-[#94A3B8]">
                  Vị trí số trang
                </label>
                <select
                  id="wm-page-num-pos"
                  value={pageNumberPosition}
                  onChange={(e) => setPageNumberPosition(e.target.value)}
                  className="rounded-lg bg-[#0F1219] border border-white/[0.10] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
                >
                  <option value="bottom-center">Dưới giữa</option>
                  <option value="bottom-right">Dưới phải</option>
                  <option value="top-right">Trên phải</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {tab === 'protect' && (
          <div className="space-y-4 max-w-md">
            <div className="space-y-1.5">
              <label htmlFor="protect-user-password" className={LABEL_CLASS}>
                Mật khẩu người dùng <span className="text-[#EF4444]">*</span>
              </label>
              <input
                id="protect-user-password"
                type="password"
                autoComplete="new-password"
                value={userPassword}
                onChange={(e) => setUserPassword(e.target.value)}
                placeholder="Mật khẩu để mở tài liệu"
                className={INPUT_CLASS}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="protect-owner-password" className={LABEL_CLASS}>
                Mật khẩu chủ sở hữu <span className="text-[#64748B]">(tùy chọn)</span>
              </label>
              <input
                id="protect-owner-password"
                type="password"
                autoComplete="new-password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                placeholder="Mật khẩu quản trị quyền PDF"
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowPrint}
                  onChange={(e) => setAllowPrint(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#8B5CF6]"
                />
                <span>Cho phép in</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowCopy}
                  onChange={(e) => setAllowCopy(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#8B5CF6]"
                />
                <span>Cho phép sao chép</span>
              </label>
            </div>
          </div>
        )}

        {tab === 'ocr-compare' && ocrSubMode === 'ocr' && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 max-w-2xl">
              <div className="space-y-1.5">
                <label htmlFor="ocr-languages" className={LABEL_CLASS}>
                  Ngôn ngữ
                </label>
                <select
                  id="ocr-languages"
                  value={ocrLanguages}
                  onChange={(e) =>
                    setOcrLanguages(e.target.value as 'vie+eng' | 'vie' | 'eng')
                  }
                  className={INPUT_CLASS}
                >
                  <option value="vie+eng">Tiếng Việt + English</option>
                  <option value="vie">Tiếng Việt</option>
                  <option value="eng">English</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="ocr-format" className={LABEL_CLASS}>
                  Định dạng xuất
                </label>
                <select
                  id="ocr-format"
                  value={ocrFormat}
                  onChange={(e) =>
                    setOcrFormat(e.target.value as 'searchable_pdf' | 'docx' | 'txt')
                  }
                  className={INPUT_CLASS}
                >
                  <option value="searchable_pdf">PDF có thể tìm kiếm</option>
                  <option value="docx">Word (.docx)</option>
                  <option value="txt">Văn bản (.txt)</option>
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#CBD5E1]">Độ phân giải (DPI)</div>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0F1219] border border-white/[0.08] w-fit">
                {[150, 200, 300].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setOcrDpi(val)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium tabular-nums ${
                      ocrDpi === val
                        ? 'bg-[#8B5CF6] text-white'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {val} DPI
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={runDisabled}
          onClick={handleRun}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white transition-colors"
        >
          {processing && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>
            {processing
              ? 'Đang xử lý…'
              : tab === 'organize'
                ? 'Áp dụng & Xuất PDF'
                : 'Thực hiện ngay'}
          </span>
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

      {compareResult && compareResult.success && (
        <div className="rounded-2xl studio-glass overflow-hidden">
          <div className="p-4 space-y-3 border-b border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="h-5 w-5 text-[#10B981] shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#F8FAFC] truncate">
                    {compareResult.name_a ?? 'Tệp A'} ↔ {compareResult.name_b ?? 'Tệp B'}
                  </div>
                  <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5">
                    {compareResult.total_pages_a ?? 0} trang ↔ {compareResult.total_pages_b ?? 0}{' '}
                    trang
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold tabular-nums bg-[#8B5CF6]/15 text-[#C4B5FD] border border-[#8B5CF6]/35">
                  Tương đồng {formatPercent(compareResult.similarity_percent)}
                </span>
                {compareResult.download_url && (
                  <a
                    href={resolveApiUrl(compareResult.download_url)}
                    download
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Tải báo cáo HTML</span>
                  </a>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                {
                  label: 'Không đổi',
                  value: compareResult.unchanged_pages ?? 0,
                  cls: 'text-[#6EE7B7] border-[#10B981]/25 bg-[#10B981]/10',
                },
                {
                  label: 'Thay đổi',
                  value: compareResult.modified_pages ?? 0,
                  cls: 'text-[#FCD34D] border-[#F59E0B]/25 bg-[#F59E0B]/10',
                },
                {
                  label: 'Thêm mới',
                  value: compareResult.added_pages ?? 0,
                  cls: 'text-[#C4B5FD] border-[#8B5CF6]/30 bg-[#8B5CF6]/12',
                },
                {
                  label: 'Đã xóa',
                  value: compareResult.removed_pages ?? 0,
                  cls: 'text-[#FCA5A5] border-[#EF4444]/25 bg-[#EF4444]/10',
                },
              ].map((stat) => (
                <div key={stat.label} className={`rounded-xl border px-3 py-2 ${stat.cls}`}>
                  <div className="text-[11px] opacity-90">{stat.label}</div>
                  <div className="text-lg font-semibold tabular-nums leading-tight mt-0.5">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {compareResult.pages && compareResult.pages.length > 0 && (
            <div className="divide-y divide-white/[0.06] max-h-[28rem] overflow-y-auto">
              {compareResult.pages.map((pg) => {
                const expanded = Boolean(expandedPages[pg.page]);
                return (
                  <div key={pg.page}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPages((prev) => ({ ...prev, [pg.page]: !prev[pg.page] }))
                      }
                      aria-expanded={expanded}
                      className="w-full flex items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-white/[0.03] transition-colors"
                    >
                      <span className="flex items-center gap-2 text-xs min-w-0">
                        {expanded ? (
                          <ChevronDown className="h-3.5 w-3.5 text-[#94A3B8] shrink-0" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8] shrink-0" />
                        )}
                        <span className="font-medium text-[#F8FAFC] tabular-nums">
                          Trang {pg.page}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${pageStatusClass(pg.status)}`}
                        >
                          {pageStatusLabel(pg.status)}
                        </span>
                      </span>
                      <span className="text-[11px] text-[#94A3B8] tabular-nums shrink-0">
                        {formatPercent(pg.similarity_percent)} tương đồng · {pg.diff_lines.length}{' '}
                        dòng khác
                      </span>
                    </button>
                    {expanded && (
                      <div className="px-4 pb-3">
                        <div className="rounded-lg bg-[#0B0D12] border border-white/[0.08] overflow-auto max-h-72 py-1.5 font-mono text-[11px] leading-relaxed">
                          {pg.diff_lines.length === 0 ? (
                            <div className="px-3 py-1.5 text-[#64748B]">
                              Không có khác biệt văn bản.
                            </div>
                          ) : (
                            pg.diff_lines.map((line, i) => (
                              <div
                                key={i}
                                className={`px-3 py-0.5 whitespace-pre-wrap break-words ${diffLineClass(line)}`}
                              >
                                {line || ' '}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {singleResult && singleResult.success && singleResult.download_url && (
        <div className="rounded-2xl studio-glass p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="h-5 w-5 text-[#10B981] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#F8FAFC] truncate">
                {singleResult.filename}
              </div>
              <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5 flex flex-wrap items-center gap-2">
                {singleResult.page_count !== undefined && (
                  <span>{singleResult.page_count} trang</span>
                )}
                {singleResult.original_size !== undefined &&
                singleResult.output_size !== undefined ? (
                  <span>
                    {formatBytes(singleResult.original_size)} →{' '}
                    {formatBytes(singleResult.output_size)}
                  </span>
                ) : (
                  singleResult.size_bytes !== undefined && (
                    <span>{formatBytes(singleResult.size_bytes)}</span>
                  )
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
