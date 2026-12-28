import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  Folder,
  Globe,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import {
  convertGDoc,
  formatBytes,
  getGDocInfo,
  resolveApiUrl,
  type GDocConvertResponse,
  type GDocInfoResponse,
} from '../lib/engineClient';

interface GDocPanelProps {
  initialUrl?: string;
  onCloudCompleted: () => void;
  onNotify: (message: string) => void;
}

export function GDocPanel({ initialUrl = '', onCloudCompleted, onNotify }: GDocPanelProps) {
  const [url, setUrl] = useState(initialUrl);
  const [dpi, setDpi] = useState(150);
  const [tabMode, setTabMode] = useState<'all' | 'single'>('all');
  const [selectedTabId, setSelectedTabId] = useState<string>('');
  const [scanning, setScanning] = useState(false);
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [docInfo, setDocInfo] = useState<GDocInfoResponse | null>(null);
  const [result, setResult] = useState<GDocConvertResponse | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (initialUrl && initialUrl !== url) {
      setUrl(initialUrl);
    }
  }, [initialUrl]);

  const handleScan = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setError(null);
    setDocInfo(null);
    setResult(null);
    setScanning(true);
    try {
      const info = await getGDocInfo(url.trim());
      if (!info.success) {
        setError(info.error || 'Không thể quét tài liệu Google Docs.');
        return;
      }
      setDocInfo(info);
      if (info.detected_tab_id) {
        setTabMode('single');
        setSelectedTabId(info.detected_tab_id);
      } else if (info.tabs && info.tabs.length > 0) {
        setTabMode('all');
        setSelectedTabId(info.tabs[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi quét tài liệu Google Docs.');
    } finally {
      setScanning(false);
    }
  };

  const handleConvert = async () => {
    if (!url.trim()) return;
    setError(null);
    setConverting(true);
    try {
      const res = await convertGDoc({
        url: url.trim(),
        tab_mode: tabMode,
        tab_id: tabMode === 'single' ? selectedTabId || null : null,
        dpi,
      });
      if (!res.success) {
        setError(res.error || 'Chuyển đổi Google Docs thất bại.');
        return;
      }
      setResult(res);
      onCloudCompleted();
      onNotify(`Đã chuyển đổi xong ${res.total_pages ?? 0} trang Google Docs.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chuyển đổi Google Docs thất bại.');
    } finally {
      setConverting(false);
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
            Google Docs Multi-Tab → PNG
          </h1>
          <p className="text-sm text-[#94A3B8] max-w-2xl">
            Quét toàn bộ các tab trong tài liệu Google Docs và xuất ảnh PNG gom sẵn theo từng thư mục trong file ZIP.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#141821] border border-white/[0.08]">
          {[150, 200, 300].map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => setDpi(val)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium tabular-nums transition-colors ${
                dpi === val ? 'bg-[#8B5CF6] text-white' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              {val} DPI
            </button>
          ))}
        </div>
      </div>

      {/* URL Input Card */}
      <form onSubmit={handleScan} className="rounded-2xl studio-glass p-5 space-y-4">
        <label htmlFor="gdoc-url" className="block text-xs font-medium text-[#CBD5E1]">
          Liên kết Google Docs (chế độ chia sẻ xem công khai)
        </label>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Globe className="h-4 w-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="gdoc-url"
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://docs.google.com/document/d/..."
              className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] pl-9 pr-3 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
          <button
            type="submit"
            disabled={scanning}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white transition-colors shrink-0"
          >
            {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span>Quét tài liệu</span>
          </button>
        </div>

        {docInfo?.success && (
          <div className="pt-4 border-t border-white/[0.08] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-medium text-[#F8FAFC]">{docInfo.title}</div>
                <div className="text-xs text-[#94A3B8] tabular-nums mt-0.5">
                  Phát hiện {docInfo.tab_count ?? 1} tab trong tài liệu
                </div>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0F1219] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setTabMode('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    tabMode === 'all' ? 'bg-[#8B5CF6] text-white' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Toàn bộ tabs
                </button>
                <button
                  type="button"
                  onClick={() => setTabMode('single')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    tabMode === 'single' ? 'bg-[#8B5CF6] text-white' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  1 tab cụ thể
                </button>
              </div>
            </div>

            {tabMode === 'single' && docInfo.tabs && docInfo.tabs.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {docInfo.tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedTabId(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      selectedTabId === tab.id
                        ? 'bg-[#8B5CF6]/20 text-[#E9D5FF] border-[#8B5CF6]/50'
                        : 'bg-[#0F1219] text-[#94A3B8] border-white/[0.08] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {tab.title}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={converting}
              onClick={handleConvert}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#10B981] hover:bg-[#059669] disabled:opacity-60 text-[#0B0D12] transition-colors"
            >
              {converting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{converting ? 'Đang xuất ảnh PNG…' : 'Chuyển đổi sang PNG'}</span>
            </button>
          </div>
        )}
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

      {result && result.tabs && (
        <div className="rounded-2xl studio-glass overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
            <div className="text-xs font-medium text-[#F8FAFC] tabular-nums">
              {result.doc_title} • {result.total_tabs} tab • {result.total_pages} trang PNG
            </div>
            {result.batch_id && result.has_outputs && (
              <a
                href={resolveApiUrl(`/api/download-batch-zip/${result.batch_id}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải ZIP theo thư mục</span>
              </a>
            )}
          </div>

          <div className="divide-y divide-white/[0.06]">
            {result.tabs.map((tab) => (
              <div key={tab.tab_id} className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#F8FAFC]">
                    <Folder className="h-4 w-4 text-[#F59E0B]" />
                    <span>{tab.tab_title}</span>
                  </div>
                  <span className="text-xs text-[#94A3B8] tabular-nums">{tab.page_count} trang</span>
                </div>
                {tab.error ? (
                  <p className="text-xs text-[#FCA5A5]">{tab.error}</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                    {tab.output_files.map((file) => (
                      <div
                        key={file.relative_path}
                        className="rounded-lg bg-[#0F1219] border border-white/[0.08] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewUrl(file.preview_url)}
                          className="block w-full aspect-[4/3] bg-[#0B0D12] overflow-hidden"
                        >
                          <img
                            src={resolveApiUrl(file.preview_url)}
                            alt={file.filename}
                            className="w-full h-full object-cover hover:scale-[1.03] transition-transform"
                          />
                        </button>
                        <div className="flex items-center justify-between gap-1.5 px-2.5 py-2 text-[11px]">
                          <span className="truncate text-[#CBD5E1]">{file.filename}</span>
                          <a
                            href={resolveApiUrl(file.download_url)}
                            download
                            title={formatBytes(file.size_bytes)}
                            className="p-1 rounded text-[#C4B5FD] hover:bg-[#8B5CF6]/20 shrink-0"
                          >
                            <Download className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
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
              alt="Xem trước trang Google Docs"
              className="max-h-[72vh] w-auto object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
}
