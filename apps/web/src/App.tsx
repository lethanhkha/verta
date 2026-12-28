import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Cloud,
  Cpu,
  FileImage,
  FileText,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { detectRuntime, fetchUsage, type RuntimeStatus, type UsageInfo } from './lib/engineClient';

const NAV_ITEMS = [
  { id: 'auto', label: 'Tự động nhận diện', icon: Sparkles, active: true },
  { id: 'image', label: 'Image Studio', icon: FileImage, active: false },
  { id: 'word', label: 'Word → PNG', icon: FileText, active: false },
  { id: 'pdf', label: 'Tách / Nén PDF', icon: Layers, active: false },
  { id: 'unlock', label: 'Mở khóa PDF', icon: Lock, active: false },
];

export default function App() {
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const [usage, setUsage] = useState<UsageInfo | null>(null);

  useEffect(() => {
    let active = true;
    void detectRuntime().then((status) => {
      if (active) setRuntime(status);
    });
    void fetchUsage().then((info) => {
      if (active) setUsage(info);
    });
    return () => {
      active = false;
    };
  }, []);

  const isLocal = runtime?.mode === 'tauri-native' || runtime?.mode === 'local-agent';
  const quotaPercent =
    usage && usage.daily_limit > 0
      ? Math.min(100, Math.round((usage.daily_used / usage.daily_limit) * 100))
      : 0;

  return (
    <div className="min-h-screen bg-[#0B0D12] text-[#F8FAFC] flex">
      {/* Sidebar Rail */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col justify-between studio-glass border-y-0 border-l-0 p-4">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2">
            <div className="h-8 w-8 rounded-lg bg-[#8B5CF6] flex items-center justify-center font-bold text-white shadow-[0_0_20px_rgba(139,92,246,0.35)]">
              V
            </div>
            <div>
              <div className="font-semibold tracking-tight text-[#F8FAFC] leading-none">Verta</div>
              <div className="text-[11px] text-[#94A3B8] mt-1">Obsidian Studio v2</div>
            </div>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    item.active
                      ? 'bg-[#8B5CF6]/15 text-[#F8FAFC] border border-[#8B5CF6]/30'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Account & Quota Widget */}
        <div className="rounded-2xl bg-[#0F1219]/90 border border-white/10 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">
                {usage?.display_name ?? 'Khách'}
              </div>
              <div className="text-[11px] text-[#94A3B8]">
                {usage?.authenticated ? 'Đã đăng nhập' : 'Chế độ miễn phí'}
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium uppercase tracking-[0.02em] bg-[#8B5CF6]/20 text-[#C4B5FD] border border-[#8B5CF6]/30">
              {usage?.plan_tier ?? 'free'}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
              <span>Cloud hôm nay</span>
              <span className="tabular-nums text-[#F8FAFC]">
                {usage ? `${usage.daily_used}/${usage.daily_limit}` : '—/20'}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#8B5CF6] transition-all duration-300"
                style={{ width: `${quotaPercent}%` }}
              />
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[#10B981]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Local / WASM không giới hạn</span>
            </div>
          </div>

          <div className="pt-1 flex items-center justify-between gap-2">
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#F59E0B]/10 text-[#FCD34D] border border-[#F59E0B]/20">
              Gói Pro • Sắp ra mắt
            </span>
          </div>
        </div>
      </aside>

      {/* Main Workspace Canvas */}
      <main className="flex-1 flex flex-col min-w-0 p-6 gap-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border ${
                isLocal
                  ? 'bg-[#10B981]/10 text-[#6EE7B7] border-[#10B981]/30'
                  : 'bg-[#F59E0B]/10 text-[#FCD34D] border-[#F59E0B]/30'
              }`}
            >
              {isLocal ? <Cpu className="h-3.5 w-3.5" /> : <Cloud className="h-3.5 w-3.5" />}
              <span>{runtime?.label ?? 'Đang kiểm tra engine…'}</span>
            </span>
            {usage && (
              <span className="text-xs text-[#94A3B8] tabular-nums">
                Tối đa {usage.max_file_mb} MB / file trên Cloud
              </span>
            )}
          </div>

          <a
            href="/"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium text-[#F8FAFC] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Quay lại bản cổ điển</span>
          </a>
        </header>

        <section className="flex-1 flex items-center justify-center">
          <div className="w-full max-w-2xl studio-glass rounded-2xl p-8 text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#A78BFA]">
              <Sparkles className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>
              Verta Obsidian Studio — Monorepo v2
            </h1>
            <p className="text-sm text-[#94A3B8] leading-relaxed max-w-lg mx-auto">
              Khung nền React + Vite + Tailwind v4 đã kết nối trực tiếp với Backend FastAPI và sẵn sàng gắn
              Rust Image Core (WASM / Tauri v2 Desktop) ở Bước 4.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2 text-[11px] font-medium uppercase tracking-[0.02em]">
              <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[#94A3B8]">
                Engine: {runtime?.mode ?? 'detecting'}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#10B981]/10 border border-[#10B981]/25 text-[#6EE7B7]">
                API: {runtime?.health?.status ?? 'pending'}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 text-[#C4B5FD] tabular-nums">
                Quota: {usage ? `${usage.daily_used}/${usage.daily_limit}` : '—'}
              </span>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
