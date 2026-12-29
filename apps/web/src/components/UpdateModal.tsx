import { AlertTriangle, DownloadCloud, ExternalLink, RefreshCw, X } from 'lucide-react';
import {
  formatBytes,
  type UpdateCheckResult,
  type UpdateProgressInfo,
} from '../lib/engineClient';

export interface UpdateModalProps {
  isOpen: boolean;
  updateInfo: UpdateCheckResult | null;
  progress: UpdateProgressInfo | null;
  installing: boolean;
  error: string | null;
  onClose: () => void;
  onSkipVersion: (version: string) => void;
  onStartInstall: () => void;
}

function formatPubDate(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function UpdateModal({
  isOpen,
  updateInfo,
  progress,
  installing,
  error,
  onClose,
  onSkipVersion,
  onStartInstall,
}: UpdateModalProps) {
  if (!isOpen || !updateInfo) return null;

  const pubDate = formatPubDate(updateInfo.pub_date);
  const releaseNotes = updateInfo.release_notes?.trim()
    ? updateInfo.release_notes
    : 'Bản cập nhật cải thiện hiệu năng và sửa lỗi.';

  const progressStatus = progress?.status;
  const showProgress =
    installing || progressStatus === 'downloading' || progressStatus === 'installing';
  const isInstallingPhase = progressStatus === 'installing';
  const rawPercent = progress?.percent ?? 0;
  const percent = Math.max(0, Math.min(100, Math.round(rawPercent)));
  const downloadedBytes = progress?.downloaded_bytes ?? 0;
  const totalBytes = progress?.total_bytes ?? null;
  const hasTotal = typeof totalBytes === 'number' && totalBytes > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Đóng thông báo cập nhật"
        disabled={installing}
        onClick={() => {
          if (!installing) onClose();
        }}
        className="fixed inset-0 bg-[#0B0D12]/80 backdrop-blur-md disabled:cursor-not-allowed"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-modal-title"
        className="relative z-10 w-full max-w-md rounded-2xl bg-[#141821]/95 backdrop-blur-xl border border-white/[0.10] p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD] shrink-0">
              <DownloadCloud className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="update-modal-title"
                className="text-base font-semibold text-[#F8FAFC]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Có bản cập nhật mới
              </h2>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#8B5CF6]/15 text-[#C4B5FD] border border-[#8B5CF6]/30 tabular-nums">
                  v{updateInfo.current_version} → v{updateInfo.latest_version}
                </span>
                {pubDate && (
                  <span className="text-[11px] text-[#94A3B8]">{pubDate}</span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={installing}
            aria-label="Đóng"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Portable notice */}
        {updateInfo.is_portable && (
          <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/25 p-3 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-[#FCD34D] mt-0.5 shrink-0" />
              <p className="text-xs text-[#FCD34D] leading-relaxed">
                Ứng dụng đang chạy ở chế độ Portable. Nếu muốn cập nhật thủ công, hãy tải bản
                Portable (.zip) bên dưới. Khi bấm nút cập nhật chính, Verta sẽ tự động tải và cài
                bộ cài NSIS.
              </p>
            </div>
            <a
              href={updateInfo.portable_download_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#F59E0B]/15 text-[#FCD34D] border border-[#F59E0B]/30 hover:bg-[#F59E0B]/20 transition-colors"
            >
              <DownloadCloud className="h-3.5 w-3.5" />
              <span>Tải bản Portable (.zip)</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          </div>
        )}

        {/* Release notes */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#94A3B8]">
            Chi tiết thay đổi
          </div>
          <div className="max-h-40 overflow-y-auto rounded-xl bg-[#0B0D12]/70 border border-white/[0.06] p-3 text-xs text-[#CBD5E1] whitespace-pre-wrap">
            {releaseNotes}
          </div>
        </div>

        {/* Progress */}
        {showProgress && (
          <div className="rounded-xl bg-[#0B0D12]/60 border border-white/[0.08] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 text-[#CBD5E1]">
                {isInstallingPhase ? (
                  <RefreshCw className="h-3.5 w-3.5 text-[#10B981] animate-spin shrink-0" />
                ) : (
                  <DownloadCloud className="h-3.5 w-3.5 text-[#C4B5FD] shrink-0" />
                )}
                <span>
                  {isInstallingPhase
                    ? 'Đang xác thực chữ ký & cài đặt…'
                    : 'Đang tải gói cập nhật…'}
                </span>
              </span>
              <span className="text-[#F8FAFC] font-medium tabular-nums">{percent}%</span>
            </div>

            <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#10B981] transition-all duration-300 ease-out"
                style={{ width: `${percent}%` }}
              />
            </div>

            {(downloadedBytes > 0 || hasTotal) && (
              <div className="text-[11px] text-[#94A3B8] tabular-nums text-right">
                {formatBytes(downloadedBytes)}
                {hasTotal ? ` / ${formatBytes(totalBytes as number)}` : ''}
              </div>
            )}
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 p-3 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-[#FCA5A5] mt-0.5 shrink-0" />
              <p className="text-xs text-[#FCA5A5] leading-relaxed break-words">{error}</p>
            </div>
            <a
              href={updateInfo.release_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] underline underline-offset-2 transition-colors"
            >
              <span>Mở trang tải thủ công (GitHub Releases)</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        {/* Footer actions */}
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={onStartInstall}
            disabled={installing}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C4DF2] disabled:opacity-60 disabled:cursor-not-allowed px-4 py-2.5 text-sm font-semibold text-white transition-colors"
          >
            {installing ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>Đang cập nhật…</span>
              </>
            ) : (
              <>
                <DownloadCloud className="h-4 w-4" />
                <span>Cập nhật &amp; Khởi động lại</span>
              </>
            )}
          </button>

          {!installing && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#CBD5E1] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] hover:text-[#F8FAFC] transition-colors"
              >
                Để sau
              </button>
              <button
                type="button"
                onClick={() => onSkipVersion(updateInfo.latest_version)}
                className="text-[11px] text-[#94A3B8] hover:text-[#CBD5E1] underline underline-offset-2 transition-colors"
              >
                Bỏ qua phiên bản này
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
