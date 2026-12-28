import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, Layers, Loader2, Upload } from 'lucide-react';
import {
  formatBytes,
  getPdfInfo,
  parsePdfRanges,
  resolveApiUrl,
  splitPdf,
  type PdfInfoResponse,
  type PdfParsedRange,
  type PdfSplitResponse,
} from '../lib/engineClient';

interface PdfSplitPanelProps {
  onCloudCompleted: () => void;
  onNotify: (message: string) => void;
}

export function PdfSplitPanel({ onCloudCompleted, onNotify }: PdfSplitPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [pdfInfo, setPdfInfo] = useState<PdfInfoResponse | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [splitMode, setSplitMode] = useState<'ranges' | 'fixed' | 'all'>('ranges');
  const [rangeText, setRangeText] = useState('1-5 | Phần 1\n6-10 | Phần 2');
  const [fixedCount, setFixedCount] = useState(10);
  const [parsedRanges, setParsedRanges] = useState<PdfParsedRange[]>([]);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [splitting, setSplitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PdfSplitResponse | null>(null);

  useEffect(() => {
    if (splitMode !== 'ranges' || !rangeText.trim()) {
      setParsedRanges([]);
      setRangeError(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void parsePdfRanges(rangeText, pdfInfo?.total_pages)
        .then((res) => {
          if (res.success && res.items) {
            setParsedRanges(res.items);
            setRangeError(null);
          } else {
            setParsedRanges([]);
            setRangeError(res.error || 'Cú pháp khoảng trang chưa hợp lệ.');
          }
        })
        .catch(() => {
          setRangeError(null);
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [rangeText, splitMode, pdfInfo?.total_pages]);

  const handleSelectFile = async (selected: File | undefined) => {
    if (!selected) return;
    setFile(selected);
    setPdfInfo(null);
    setResult(null);
    setError(null);
    setInspecting(true);
    try {
      const info = await getPdfInfo(selected);
      if (info.success) {
        setPdfInfo(info);
      } else {
        setError(info.error || 'Không thể đọc thông tin PDF.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi đọc file PDF.');
    } finally {
      setInspecting(false);
    }
  };

  const handleSplit = async () => {
    if (!file) return;
    setError(null);
    setSplitting(true);
    try {
      const res = await splitPdf({
        file,
        range_text: rangeText,
        split_mode: splitMode,
        fixed_count: fixedCount,
      });
      if (!res.success) {
        setError(res.error || 'Cắt PDF thất bại.');
        return;
      }
      setResult(res);
      onCloudCompleted();
      onNotify(`Đã tách thành công ${res.split_count ?? res.items?.length ?? 0} file PDF.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cắt PDF thất bại.');
    } finally {
      setSplitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1
            className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Tách PDF dung lượng lớn
          </h1>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F59E0B]/12 text-[#FCD34D] border border-[#F59E0B]/25">
            Tối ưu streaming • Tới 1GB (Local)
          </span>
        </div>
        <p className="text-sm text-[#94A3B8]">
          Cắt PDF theo nhiều khoảng trang kèm nhãn tùy chỉnh, xem trước live pill trước khi xuất ZIP.
        </p>
      </div>

      {/* File picker */}
      <div className="rounded-2xl studio-glass p-5 space-y-5">
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          onChange={(e) => {
            void handleSelectFile(e.target.files?.[0]);
            e.target.value = '';
          }}
          className="hidden"
        />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-[#F59E0B]/12 border border-[#F59E0B]/25 flex items-center justify-center text-[#FCD34D] shrink-0">
              {inspecting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Layers className="h-5 w-5" />}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#F8FAFC] truncate">
                {file ? file.name : 'Chưa chọn tệp PDF'}
              </div>
              <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5">
                {file ? formatBytes(file.size) : 'Chọn 1 tệp .pdf để bắt đầu'}
                {pdfInfo?.total_pages ? ` • ${pdfInfo.total_pages} trang` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.10] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{file ? 'Đổi tệp PDF' : 'Chọn tệp PDF'}</span>
          </button>
        </div>

        {/* Mode selector */}
        <div className="space-y-3 pt-4 border-t border-white/[0.08]">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'ranges', label: 'Theo khoảng trang' },
                { id: 'fixed', label: 'Chia đều N trang' },
                { id: 'all', label: 'Tách từng trang' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSplitMode(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  splitMode === opt.id
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#0F1219] text-[#94A3B8] border border-white/[0.08] hover:text-[#F8FAFC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {splitMode === 'ranges' && (
            <div className="space-y-2.5">
              <label htmlFor="pdf-ranges" className="block text-xs text-[#94A3B8]">
                Mỗi dòng một phần cắt, hỗ trợ đặt nhãn sau dấu <code className="text-[#E2E8F0]">|</code>:
              </label>
              <textarea
                id="pdf-ranges"
                rows={4}
                value={rangeText}
                onChange={(e) => setRangeText(e.target.value)}
                className="w-full rounded-xl bg-[#0F1219] border border-white/[0.10] p-3 text-xs text-[#F8FAFC] font-mono focus:outline-none focus:border-[#8B5CF6]"
              />
              {rangeError && <p className="text-xs text-[#FCA5A5]">{rangeError}</p>}
              {parsedRanges.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {parsedRanges.map((item, idx) => (
                    <span
                      key={`${item.display_text}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] bg-[#8B5CF6]/15 text-[#E9D5FF] border border-[#8B5CF6]/30 tabular-nums"
                    >
                      <span>{item.display_text}</span>
                      <span className="text-[#C4B5FD]">({item.page_count} tr)</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {splitMode === 'fixed' && (
            <div className="flex items-center gap-3">
              <label htmlFor="pdf-fixed" className="text-xs text-[#CBD5E1]">
                Số trang mỗi tệp:
              </label>
              <input
                id="pdf-fixed"
                type="number"
                min={1}
                max={500}
                value={fixedCount}
                onChange={(e) => setFixedCount(Math.max(1, Number(e.target.value) || 1))}
                className="w-24 rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-1.5 text-xs text-[#F8FAFC] tabular-nums focus:outline-none focus:border-[#8B5CF6]"
              />
            </div>
          )}

          <button
            type="button"
            disabled={!file || splitting}
            onClick={handleSplit}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white transition-colors"
          >
            {splitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{splitting ? 'Đang tách PDF…' : 'Bắt đầu tách PDF'}</span>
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

      {result && result.items && (
        <div className="rounded-2xl studio-glass overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
            <div className="text-xs font-medium text-[#F8FAFC] tabular-nums">
              Đã tạo {result.items.length} tệp PDF con từ {result.total_pages} trang
            </div>
            {result.batch_id && result.has_outputs && (
              <a
                href={resolveApiUrl(`/api/download-batch-zip/${result.batch_id}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải tất cả .ZIP</span>
              </a>
            )}
          </div>
          <div className="divide-y divide-white/[0.06]">
            {result.items.map((item) => (
              <div key={item.filename} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#F8FAFC] truncate">{item.filename}</div>
                  <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5">
                    {item.page_count} trang • {formatBytes(item.size_bytes)}
                  </div>
                </div>
                <a
                  href={resolveApiUrl(item.download_url)}
                  download
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.08] text-[#F8FAFC] hover:bg-[#8B5CF6]/20 transition-colors shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Tải về</span>
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
