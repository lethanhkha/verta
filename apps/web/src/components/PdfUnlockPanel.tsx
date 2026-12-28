import { useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  LockOpen,
  Upload,
} from 'lucide-react';
import { formatBytes, resolveApiUrl, unlockPdf, type PdfUnlockResponse } from '../lib/engineClient';

interface PdfUnlockPanelProps {
  onCloudCompleted: () => void;
  onNotify: (message: string) => void;
}

export function PdfUnlockPanel({ onCloudCompleted, onNotify }: PdfUnlockPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PdfUnlockResponse | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (files.length === 0) return;
    setError(null);
    setProcessing(true);
    try {
      const res = await unlockPdf(files, password);
      setResult(res);
      onCloudCompleted();
      if (res.success_count > 0) {
        onNotify(`Đã mở khóa thành công ${res.success_count}/${res.total} file PDF.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mở khóa PDF thất bại.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Mở khóa PDF
        </h1>
        <p className="text-sm text-[#94A3B8]">
          Gỡ bỏ mật khẩu bảo vệ cho một hoặc nhiều tệp PDF khi bạn đã biết mật khẩu.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-2xl studio-glass p-5 space-y-4">
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,application/pdf"
          onChange={(e) => {
            if (e.target.files) setFiles(Array.from(e.target.files));
            setResult(null);
          }}
          className="hidden"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-[#CBD5E1] tabular-nums">
            {files.length > 0 ? `Đã chọn ${files.length} tệp PDF` : 'Chưa chọn tệp PDF nào'}
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.10] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Chọn tệp PDF</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="pdf-password" className="block text-xs font-medium text-[#CBD5E1]">
            Mật khẩu PDF (để trống nếu chỉ gỡ quyền in/copy)
          </label>
          <div className="relative max-w-sm">
            <input
              id="pdf-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu PDF"
              className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3.5 py-2 pr-10 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#8B5CF6]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#94A3B8] hover:text-[#F8FAFC]"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={files.length === 0 || processing}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white transition-colors"
        >
          {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockOpen className="h-4 w-4" />}
          <span>{processing ? 'Đang mở khóa…' : 'Mở khóa PDF'}</span>
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#FCA5A5] flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="rounded-2xl studio-glass overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
            <div className="text-xs font-medium text-[#F8FAFC] tabular-nums">
              Kết quả: {result.success_count}/{result.total} tệp thành công
            </div>
            {result.has_outputs && (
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
            {result.results.map((item, idx) => (
              <div
                key={`${item.original_name}-${idx}`}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.success ? (
                    <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-[#EF4444] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#F8FAFC] truncate">{item.original_name}</div>
                    <div
                      className={`text-xs mt-0.5 tabular-nums ${
                        item.success ? 'text-[#94A3B8]' : 'text-[#FCA5A5]'
                      }`}
                    >
                      {item.success
                        ? `${item.page_count} trang • ${item.output_file ? formatBytes(item.output_file.size_bytes) : ''}`
                        : item.error}
                    </div>
                  </div>
                </div>
                {item.output_file && (
                  <a
                    href={resolveApiUrl(item.output_file.download_url)}
                    download
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.08] text-[#F8FAFC] hover:bg-[#8B5CF6]/20 transition-colors shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Tải về</span>
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
