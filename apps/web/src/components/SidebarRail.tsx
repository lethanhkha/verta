import {
  AudioLines,
  Clapperboard,
  FileImage,
  FileSpreadsheet,
  FileStack,
  FileText,
  FileType2,
  Globe,
  Layers,
  Lock,
  LogIn,
  LogOut,
  MonitorDown,
  Package,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { detectClientOS, type UsageInfo } from '../lib/engineClient';
import { VertaLogo } from './VertaLogo';

export type WorkspaceToolId =
  | 'auto'
  | 'image-studio'
  | 'audio-studio'
  | 'video-studio'
  | 'utility-hub'
  | 'document-hub'
  | 'automation'
  | 'admin'
  | 'word-png'
  | 'gdocs'
  | 'pdf-split'
  | 'pdf-toolkit'
  | 'pdf-unlock'
  | 'txt-word';

interface NavItem {
  id: WorkspaceToolId;
  label: string;
  icon: LucideIcon;
  badge?: string;
  badgeTone?: 'emerald' | 'amber';
}

interface SidebarRailProps {
  activeTool: WorkspaceToolId;
  onSelectTool: (tool: WorkspaceToolId) => void;
  usage: UsageInfo | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onOpenProInfo: () => void;
  isDesktopApp?: boolean;
  appVersion?: string;
  updateAvailableVersion?: string | null;
  checkingUpdate?: boolean;
  onCheckUpdate?: () => void;
  onOpenUpdateModal?: () => void;
}

export function SidebarRail({
  activeTool,
  onSelectTool,
  usage,
  isOpen,
  onClose,
  onOpenAuth,
  onLogout,
  onOpenProInfo,
  isDesktopApp = false,
  appVersion,
  updateAvailableVersion,
  checkingUpdate = false,
  onCheckUpdate,
  onOpenUpdateModal,
}: SidebarRailProps) {
  const isAdmin = usage?.plan_tier === 'admin';
  const isUnlimited = isAdmin || (usage !== null && usage.daily_limit === 0);
  const quotaLimit = usage?.daily_limit ?? 20;
  const quotaUsed = usage?.daily_used ?? 0;
  const quotaPercent = isUnlimited
    ? 100
    : quotaLimit > 0
      ? Math.min(100, Math.round((quotaUsed / quotaLimit) * 100))
      : 0;

  const navItems: NavItem[] = [
    { id: 'auto', label: 'Tự động nhận diện', icon: Sparkles },
    { id: 'image-studio', label: 'Image Studio', icon: FileImage, badge: 'LOCAL', badgeTone: 'emerald' },
    {
      id: 'audio-studio',
      label: 'Audio Studio',
      icon: AudioLines,
      badge: isDesktopApp ? 'LOCAL' : 'NEW',
      badgeTone: 'emerald',
    },
    {
      id: 'video-studio',
      label: 'Video & GIF Studio',
      icon: Clapperboard,
      badge: isDesktopApp ? 'LOCAL' : 'NEW',
      badgeTone: 'emerald',
    },
    { id: 'utility-hub', label: 'Tiện ích & Dữ liệu', icon: Package, badge: 'NEW', badgeTone: 'emerald' },
    { id: 'document-hub', label: 'Tài liệu & Office', icon: FileSpreadsheet, badge: 'NEW', badgeTone: 'emerald' },
    { id: 'automation', label: 'Tự động & Lịch sử', icon: Workflow },
    { id: 'word-png', label: 'Word → PNG', icon: FileText },
    { id: 'gdocs', label: 'Google Docs', icon: Globe },
    { id: 'pdf-split', label: 'Tách PDF', icon: Layers, badge: '1GB', badgeTone: 'amber' },
    { id: 'pdf-toolkit', label: 'PDF Studio', icon: FileStack },
    { id: 'pdf-unlock', label: 'Mở khóa PDF', icon: Lock },
    { id: 'txt-word', label: 'TXT → Word', icon: FileType2 },
  ];

  if (isAdmin) {
    navItems.push({
      id: 'admin',
      label: 'Quản trị',
      icon: Shield,
      badge: 'ADMIN',
      badgeTone: 'amber',
    });
  }

  const detectedOS = detectClientOS();
  const desktopOSLabel =
    detectedOS === 'macos' ? 'macOS' : detectedOS === 'linux' ? 'Linux' : 'Windows';

  const content = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-1.5">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#0B0D12] border border-white/[0.10] flex items-center justify-center shrink-0">
              <VertaLogo className="h-6 w-6" />
            </div>
            <div>
              <div
                className="text-sm font-semibold tracking-[-0.02em] text-[#F8FAFC] leading-none"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Verta
              </div>
              <div className="text-[11px] text-[#94A3B8] mt-1 leading-none">Obsidian Studio</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thanh điều hướng"
            className="md:hidden p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-1" aria-label="Công cụ chuyển đổi">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeTool;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTool(item.id);
                  onClose();
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                  isActive
                    ? 'bg-[#8B5CF6]/15 text-[#F8FAFC] border border-[#8B5CF6]/35'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.05] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#C4B5FD]' : ''}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && (
                  <span
                    className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium tracking-[0.02em] ${
                      item.badgeTone === 'emerald'
                        ? 'bg-[#10B981]/12 text-[#6EE7B7] border border-[#10B981]/25'
                        : 'bg-[#F59E0B]/12 text-[#FCD34D] border border-[#F59E0B]/25'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Account & Quota Widget */}
      <div className="rounded-2xl bg-[#0F1219]/90 border border-white/[0.08] p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[#F8FAFC] truncate">
              {usage?.display_name || (usage?.authenticated ? 'Tài khoản' : 'Khách')}
            </div>
            <div className="text-[11px] text-[#94A3B8] truncate mt-0.5">
              {usage?.authenticated
                ? usage.user_email || 'Đã đăng nhập'
                : 'Dùng miễn phí không cần đăng nhập'}
            </div>
          </div>
          <span
            className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-[0.02em] border ${
              isAdmin
                ? 'bg-[#F59E0B]/20 text-[#FCD34D] border-[#F59E0B]/40'
                : 'bg-[#8B5CF6]/18 text-[#C4B5FD] border-[#8B5CF6]/30'
            }`}
          >
            {usage?.plan_tier ?? 'free'}
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
            <span>Cloud hôm nay</span>
            <span className={`tabular-nums ${isUnlimited ? 'text-[#10B981] font-medium' : 'text-[#F8FAFC]'}`}>
              {usage ? (isUnlimited ? 'Không giới hạn' : `${quotaUsed}/${quotaLimit}`) : '—/20'}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isUnlimited ? 'bg-[#10B981]' : quotaPercent >= 90 ? 'bg-[#EF4444]' : 'bg-[#8B5CF6]'
              }`}
              style={{ width: `${quotaPercent}%` }}
            />
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[#10B981]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Local / WASM không giới hạn</span>
          </div>
        </div>

        <div className="space-y-2 pt-0.5">
          {usage?.authenticated ? (
            <button
              type="button"
              onClick={onLogout}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#F8FAFC] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Đăng xuất</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#F8FAFC] bg-white/[0.04] border border-white/[0.10] hover:bg-[#8B5CF6]/15 hover:border-[#8B5CF6]/40 transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Đăng nhập / Đăng ký</span>
            </button>
          )}

          {!isAdmin && (
            <button
              type="button"
              onClick={onOpenProInfo}
              className="w-full flex items-center justify-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#F59E0B]/10 text-[#FCD34D] border border-[#F59E0B]/20 hover:bg-[#F59E0B]/15 transition-colors"
            >
              Gói Pro • Sắp ra mắt
            </button>
          )}

          {!isDesktopApp && (
            <a
              href="https://github.com/lethanhkha/verta/releases/latest"
              target="_blank"
              rel="noreferrer"
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.05] transition-colors"
            >
              <MonitorDown className="h-3.5 w-3.5 shrink-0" />
              <span>Tải Verta Desktop ({desktopOSLabel})</span>
            </a>
          )}

          {isDesktopApp && (
            <div className="space-y-2 pt-1.5 border-t border-white/[0.06]">
              {updateAvailableVersion ? (
                <button
                  type="button"
                  onClick={onOpenUpdateModal ?? onCheckUpdate}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] shadow-sm shadow-[#8B5CF6]/25 transition-colors"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse shrink-0" />
                  <span className="whitespace-nowrap">Cập nhật lên v{updateAvailableVersion}</span>
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#94A3B8] tabular-nums whitespace-nowrap">
                    Verta v{appVersion ?? '0.4.1'}
                  </span>
                  <button
                    type="button"
                    onClick={onCheckUpdate}
                    disabled={checkingUpdate}
                    title="Kiểm tra cập nhật"
                    aria-label="Kiểm tra cập nhật"
                    className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.05] transition-colors disabled:cursor-wait"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 shrink-0 ${checkingUpdate ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Rail */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col studio-glass border-y-0 border-l-0">
        {content}
      </aside>

      {/* Mobile Drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <button
            type="button"
            aria-label="Đóng menu"
            onClick={onClose}
            className="fixed inset-0 bg-[#0B0D12]/75 backdrop-blur-sm"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full bg-[#141821] border-r border-white/[0.08]">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
