import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Cpu,
  DownloadCloud,
  Menu,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { AdminDashboardPanel } from './components/AdminDashboardPanel';
import { AudioStudioPanel } from './components/AudioStudioPanel';
import { AutomationPanel } from './components/AutomationPanel';
import { VideoStudioPanel } from './components/VideoStudioPanel';
import { AuthModal } from './components/AuthModal';
import { DocumentHubPanel } from './components/DocumentHubPanel';
import { GDocPanel } from './components/GDocPanel';
import { ImageStudioPanel } from './components/ImageStudioPanel';
import { PdfSplitPanel } from './components/PdfSplitPanel';
import { PdfToolkitPanel } from './components/PdfToolkitPanel';
import { PdfUnlockPanel } from './components/PdfUnlockPanel';
import { SidebarRail, type WorkspaceToolId } from './components/SidebarRail';
import { SmartConvertPanel } from './components/SmartConvertPanel';
import { UpdateModal } from './components/UpdateModal';
import { UtilityHubPanel } from './components/UtilityHubPanel';
import {
  APP_VERSION,
  checkDesktopUpdate,
  checkWebVersionDrift,
  detectRuntime,
  fetchPlans,
  fetchUsage,
  getDesktopUpdateProgress,
  installDesktopUpdate,
  isTauriDesktop,
  logoutCookie,
  type PlanInfo,
  type RuntimeStatus,
  type UpdateCheckResult,
  type UpdateProgressInfo,
  type UsageInfo,
} from './lib/engineClient';

const SKIPPED_UPDATE_KEY = 'verta_skipped_update_version';

export default function App() {
  const [activeTool, setActiveTool] = useState<WorkspaceToolId>('auto');
  const [utilityTab, setUtilityTab] = useState<'data' | 'archives' | 'ebooks' | 'fonts'>('data');
  const [gdocPrefillUrl, setGdocPrefillUrl] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [proOpen, setProOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [plans, setPlans] = useState<PlanInfo[]>([]);

  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressInfo | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [webUpdateVersion, setWebUpdateVersion] = useState<string | null>(null);
  const updateProgressTimerRef = useRef<number | null>(null);
  const lastDesktopCheckAtRef = useRef<number>(0);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshUsage = useCallback(async () => {
    const info = await fetchUsage();
    if (info) setUsage(info);
  }, []);

  const refreshPlans = useCallback(async () => {
    const [list, info] = await Promise.all([fetchPlans(), fetchUsage()]);
    setPlans(list);
    if (info) setUsage(info);
  }, []);

  useEffect(() => {
    let active = true;
    void detectRuntime().then((status) => {
      if (active) setRuntime(status);
    });
    void fetchUsage().then((info) => {
      if (active) setUsage(info);
    });
    void fetchPlans().then((list) => {
      if (active) setPlans(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const isDesktopApp = runtime?.mode === 'tauri-native' || isTauriDesktop();
  const isLocal = isDesktopApp || runtime?.mode === 'local-agent';
  const proPlan = plans.find((p) => p.code === 'pro');

  // Desktop: silent live update check (on startup, every 10m, and on window focus/visibility)
  useEffect(() => {
    if (!isDesktopApp) return;
    let active = true;

    const runSilentDesktopUpdateCheck = (force = false) => {
      const now = Date.now();
      if (!force && now - lastDesktopCheckAtRef.current < 60_000) return;
      lastDesktopCheckAtRef.current = now;
      void checkDesktopUpdate()
        .then((res) => {
          if (!active) return;
          if (res.available) {
            setUpdateInfo(res);
          }
        })
        .catch(() => {
          // Silent auto-check failure
        });
    };

    const initialTimer = window.setTimeout(() => runSilentDesktopUpdateCheck(true), 2000);
    const interval = window.setInterval(() => runSilentDesktopUpdateCheck(false), 10 * 60 * 1000);
    const handleFocus = () => runSilentDesktopUpdateCheck(false);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        runSilentDesktopUpdateCheck(false);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isDesktopApp]);

  // Web: check version drift 5s after mount, every 15 minutes, and on visibility change
  useEffect(() => {
    if (isDesktopApp) return;
    let active = true;
    const runDriftCheck = () => {
      void checkWebVersionDrift()
        .then((res) => {
          if (!active) return;
          if (res.hasNewVersion && res.serverVersion) {
            setWebUpdateVersion(res.serverVersion);
          }
        })
        .catch(() => {
          // Ignore drift check failure
        });
    };

    const initialTimer = window.setTimeout(runDriftCheck, 5000);
    const interval = window.setInterval(runDriftCheck, 15 * 60 * 1000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        runDriftCheck();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isDesktopApp]);

  // Cleanup update progress polling interval on unmount
  useEffect(() => {
    return () => {
      if (updateProgressTimerRef.current !== null) {
        window.clearInterval(updateProgressTimerRef.current);
        updateProgressTimerRef.current = null;
      }
    };
  }, []);

  const handleManualCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const res = await checkDesktopUpdate();
      if (res.available) {
        setUpdateInfo(res);
        setUpdateError(null);
        setUpdateModalOpen(true);
      } else {
        showToast(`Verta đang ở phiên bản mới nhất (v${res.current_version}).`);
      }
    } catch {
      showToast('Không thể kiểm tra cập nhật lúc này.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleSkipUpdateVersion = (version: string) => {
    try {
      window.localStorage.setItem(SKIPPED_UPDATE_KEY, version);
    } catch {
      // Ignore storage access error
    }
    setUpdateModalOpen(false);
    showToast(`Đã bỏ qua thông báo tự động cho v${version}.`);
  };

  const handleStartUpdateInstall = async () => {
    if (installingUpdate) return;
    setInstallingUpdate(true);
    setUpdateError(null);
    setUpdateProgress({
      status: 'downloading',
      downloaded_bytes: 0,
      total_bytes: null,
      percent: 0,
      error: null,
    });

    if (updateProgressTimerRef.current !== null) {
      window.clearInterval(updateProgressTimerRef.current);
    }
    updateProgressTimerRef.current = window.setInterval(() => {
      void getDesktopUpdateProgress()
        .then((info) => {
          setUpdateProgress(info);
        })
        .catch(() => {
          // Ignore polling errors
        });
    }, 250);

    try {
      await installDesktopUpdate();
    } catch (err) {
      if (updateProgressTimerRef.current !== null) {
        window.clearInterval(updateProgressTimerRef.current);
        updateProgressTimerRef.current = null;
      }
      setUpdateError(
        err instanceof Error && err.message
          ? err.message
          : 'Không thể cài đặt bản cập nhật lúc này.',
      );
      setInstallingUpdate(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutCookie();
      await refreshUsage();
      showToast('Đã đăng xuất về chế độ Khách.');
    } catch {
      showToast('Không thể đăng xuất lúc này.');
    }
  };

  const handleJumpToGDoc = (url: string) => {
    setGdocPrefillUrl(url);
    setActiveTool('gdocs');
  };

  return (
    <div className="min-h-screen bg-[#0B0D12] text-[#F8FAFC] flex">
      <SidebarRail
        activeTool={activeTool}
        onSelectTool={setActiveTool}
        usage={usage}
        isOpen={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
        onOpenProInfo={() => setProOpen(true)}
        isDesktopApp={isDesktopApp}
        appVersion={APP_VERSION}
        updateAvailableVersion={updateInfo?.available ? updateInfo.latest_version : null}
        checkingUpdate={checkingUpdate}
        onCheckUpdate={() => void handleManualCheckUpdate()}
        onOpenUpdateModal={() => {
          setUpdateError(null);
          setUpdateModalOpen(true);
        }}
      />

      <main className="flex-1 flex flex-col min-w-0">
        {/* Top Engine Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 px-4 md:px-6 py-3.5 bg-[#0B0D12]/85 backdrop-blur-md border-b border-white/[0.06]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Mở menu công cụ"
              className="md:hidden p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors"
            >
              <Menu className="h-5 w-5" />
            </button>

            <span
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border whitespace-nowrap ${
                isLocal
                  ? 'bg-[#10B981]/10 text-[#6EE7B7] border-[#10B981]/30'
                  : 'bg-[#F59E0B]/10 text-[#FCD34D] border-[#F59E0B]/25'
              }`}
            >
              {isLocal ? <Cpu className="h-3.5 w-3.5" /> : <Cloud className="h-3.5 w-3.5" />}
              <span>{runtime?.label ?? 'Đang kiểm tra engine…'}</span>
            </span>

            {usage && (
              <span className="hidden sm:inline text-xs text-[#94A3B8] tabular-nums truncate">
                {usage.max_file_mb === 0
                  ? 'Cloud: Không giới hạn'
                  : `Giới hạn Cloud: ${usage.max_file_mb} MB / tệp`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isDesktopApp && updateInfo?.available && (
              <button
                type="button"
                onClick={() => {
                  setUpdateError(null);
                  setUpdateModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] shadow-sm shadow-[#8B5CF6]/30 transition-colors whitespace-nowrap"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                <DownloadCloud className="h-3.5 w-3.5" />
                <span>Cập nhật v{updateInfo.latest_version}</span>
              </button>
            )}

            {!isDesktopApp && webUpdateVersion && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[#10B981]/12 text-[#6EE7B7] border border-[#10B981]/30 hover:bg-[#10B981]/20 transition-colors whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Có bản Web mới (v{webUpdateVersion}) — Tải lại</span>
              </button>
            )}

            {!isDesktopApp && (
              <a
                href="/classic"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-[#CBD5E1] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] hover:text-[#F8FAFC] transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Quay lại bản cổ điển</span>
                <span className="sm:hidden">Bản cũ</span>
              </a>
            )}
          </div>
        </header>

        {/* Workspace Canvas */}
        <div className="flex-1 w-full max-w-5xl mx-auto p-4 md:p-6">
          {(activeTool === 'auto' || activeTool === 'word-png' || activeTool === 'txt-word') && (
            <SmartConvertPanel
              mode={activeTool}
              isLocal={isLocal}
              isDesktopApp={isDesktopApp}
              maxFileMb={usage?.max_file_mb ?? 50}
              onJumpToGDoc={handleJumpToGDoc}
              onOpenImageStudio={() => setActiveTool('image-studio')}
              onOpenAudioStudio={() => setActiveTool('audio-studio')}
              onOpenVideoStudio={() => setActiveTool('video-studio')}
              onOpenUtilityHub={(tab) => {
                setUtilityTab(tab);
                setActiveTool('utility-hub');
              }}
              onCloudCompleted={() => void refreshUsage()}
              onNotify={showToast}
            />
          )}

          {activeTool === 'utility-hub' && (
            <UtilityHubPanel
              initialTab={utilityTab}
              onUsageRefresh={refreshUsage}
              onToast={showToast}
            />
          )}

          {activeTool === 'image-studio' && <ImageStudioPanel isDesktopApp={isDesktopApp} />}

          {activeTool === 'audio-studio' && (
            <AudioStudioPanel
              isDesktopApp={isDesktopApp}
              maxFileMb={usage?.max_file_mb ?? 50}
              onCloudCompleted={() => void refreshUsage()}
              onNotify={showToast}
            />
          )}

          {activeTool === 'video-studio' && (
            <VideoStudioPanel
              isDesktopApp={isDesktopApp}
              maxFileMb={usage?.max_file_mb ?? 50}
              onCloudCompleted={() => void refreshUsage()}
              onNotify={showToast}
            />
          )}

          {activeTool === 'document-hub' && (
            <DocumentHubPanel
              isDesktopApp={isDesktopApp}
              maxFileMb={usage?.max_file_mb ?? 50}
              onCloudCompleted={() => void refreshUsage()}
              onNotify={showToast}
            />
          )}

          {activeTool === 'automation' && (
            <AutomationPanel
              isDesktopApp={isDesktopApp}
              usage={usage}
              onOpenAuth={() => setAuthOpen(true)}
              onToast={showToast}
            />
          )}

          {activeTool === 'admin' && usage?.plan_tier === 'admin' && (
            <AdminDashboardPanel
              plans={plans}
              onPlansChanged={() => void refreshPlans()}
              onToast={showToast}
            />
          )}

          {activeTool === 'gdocs' && (
            <GDocPanel
              initialUrl={gdocPrefillUrl}
              onCloudCompleted={() => void refreshUsage()}
              onNotify={showToast}
            />
          )}

          {activeTool === 'pdf-split' && (
            <PdfSplitPanel
              onCloudCompleted={() => void refreshUsage()}
              onNotify={showToast}
            />
          )}

          {activeTool === 'pdf-toolkit' && (
            <PdfToolkitPanel
              isDesktopApp={isDesktopApp}
              maxFileMb={usage?.max_file_mb ?? 50}
              onCloudCompleted={() => void refreshUsage()}
              onNotify={showToast}
            />
          )}

          {activeTool === 'pdf-unlock' && (
            <PdfUnlockPanel
              onCloudCompleted={() => void refreshUsage()}
              onNotify={showToast}
            />
          )}
        </div>
      </main>

      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={(msg) => {
          void refreshUsage();
          showToast(msg);
        }}
      />

      {/* Pro Roadmap Modal (read-only, no payment flow yet) */}
      {proOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Đóng thông tin gói Pro"
            onClick={() => setProOpen(false)}
            className="fixed inset-0 bg-[#0B0D12]/80 backdrop-blur-md"
          />
          <div
            role="dialog"
            aria-modal="true"
            className="relative z-10 w-full max-w-md rounded-2xl bg-[#141821]/95 backdrop-blur-xl border border-white/[0.10] p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/30 flex items-center justify-center text-[#FCD34D]">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    className="text-base font-semibold text-[#F8FAFC]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Gói Pro • Sắp ra mắt
                  </h2>
                  <p className="text-xs text-[#94A3B8]">Chưa mở nâng cấp & thanh toán</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProOpen(false)}
                aria-label="Đóng"
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-[#CBD5E1] leading-relaxed">
              Trong giai đoạn hiện tại, mọi tính năng Local / WASM đều miễn phí không giới hạn, và gói Free hỗ
              trợ đầy đủ không cần đăng nhập.
            </p>

            {proPlan && proPlan.features.length > 0 && (
              <ul className="space-y-2 pt-1">
                {proPlan.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2 text-xs text-[#E2E8F0]">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#F59E0B] mt-0.5 shrink-0" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            )}

            <button
              type="button"
              onClick={() => setProOpen(false)}
              className="w-full rounded-lg bg-white/[0.06] hover:bg-white/[0.10] border border-white/[0.10] px-4 py-2 text-xs font-medium text-[#F8FAFC] transition-colors"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}

      <UpdateModal
        isOpen={updateModalOpen}
        updateInfo={updateInfo}
        progress={updateProgress}
        installing={installingUpdate}
        error={updateError}
        onClose={() => setUpdateModalOpen(false)}
        onSkipVersion={handleSkipUpdateVersion}
        onStartInstall={() => void handleStartUpdateInstall()}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-[#1A1F2B] border border-white/[0.12] px-4 py-2.5 text-xs font-medium text-[#F8FAFC] shadow-lg"
        >
          <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
