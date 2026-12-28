import { Download, HardDrive, Image as ImageIcon, X } from 'lucide-react';
import { formatBytes } from '../lib/engineClient';

export interface OversizedFileInfo {
  name: string;
  size: number;
}

interface DesktopUpsellBannerProps {
  oversizedFiles: OversizedFileInfo[];
  maxFileMb: number;
  onDismiss: () => void;
  onOpenImageStudio?: () => void;
}

const DESKTOP_RELEASE_URL = 'https://github.com/lethanhkha/verta/releases/latest';

export function DesktopUpsellBanner({
  oversizedFiles,
  maxFileMb,
  onDismiss,
  onOpenImageStudio,
}: DesktopUpsellBannerProps) {
  if (oversizedFiles.length === 0) return null;

  return (
    <div
      role="alert"
      className="rounded-2xl bg-[#F59E0B]/[0.08] border border-[#F59E0B]/30 p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/30 flex items-center justify-center text-[#FCD34D] shrink-0 mt-0.5">
            <HardDrive className="h-4 w-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-semibold text-[#FEF3C7]">
              Tệp vượt quá giới hạn {maxFileMb} MB trên Web Cloud
            </h3>
            <p className="text-xs text-[#FDE68A]/90 leading-relaxed">
              Dùng <span className="font-medium text-[#FEF3C7]">Verta Desktop</span> để xử lý trực tiếp trên máy
              bạn — không giới hạn dung lượng, không tốn quota Cloud, bảo mật tuyệt đối.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Đóng thông báo"
          className="p-1 rounded-lg text-[#FCD34D]/80 hover:text-[#FEF3C7] hover:bg-white/[0.06] transition-colors shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <ul className="space-y-1 pl-12 text-xs text-[#FDE68A]/85 tabular-nums">
        {oversizedFiles.slice(0, 4).map((f, idx) => (
          <li key={`${f.name}-${idx}`} className="flex items-center justify-between gap-3">
            <span className="truncate">{f.name}</span>
            <span className="text-[#FCD34D] font-medium shrink-0">{formatBytes(f.size)}</span>
          </li>
        ))}
        {oversizedFiles.length > 4 && (
          <li className="text-[#FCD34D]/80">… và {oversizedFiles.length - 4} tệp khác</li>
        )}
      </ul>

      <div className="flex flex-wrap items-center gap-2 pl-12 pt-0.5">
        <a
          href={DESKTOP_RELEASE_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Tải Verta Desktop (Windows)</span>
        </a>
        {onOpenImageStudio && (
          <button
            type="button"
            onClick={onOpenImageStudio}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white/[0.06] border border-white/[0.12] text-[#FEF3C7] hover:bg-white/[0.10] transition-colors"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>Mở Image Studio (0 upload)</span>
          </button>
        )}
      </div>
    </div>
  );
}
