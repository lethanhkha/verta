import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Cloud,
  Download,
  FolderOpen,
  HardDrive,
  History,
  Loader2,
  LogIn,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  clearHistory,
  createLocalPreset,
  createPreset,
  deletePreset,
  deleteWatchRule,
  detectClientOS,
  fetchHistory,
  fetchPresets,
  formatBytes,
  listWatchRules,
  loadLocalPresets,
  pickFolderNative,
  saveLocalPresets,
  saveWatchRule,
  toggleWatchRule,
  updatePreset,
  type ClientOS,
  type HistoryItem,
  type PresetItem,
  type UsageInfo,
  type WatchJobEvent,
  type WatchRule,
} from '../lib/engineClient';

interface AutomationPanelProps {
  isDesktopApp: boolean;
  usage: UsageInfo | null;
  onOpenAuth: () => void;
  onToast: (message: string) => void;
}

type AutomationTab = 'presets' | 'watch' | 'history';
type MediaCategory = 'image' | 'audio' | 'video';

const PRESET_TOOL_BY_CATEGORY: Record<MediaCategory, string> = {
  image: 'image-studio',
  audio: 'audio-studio',
  video: 'video-studio',
};

const DEFAULT_FORMAT_BY_CATEGORY: Record<MediaCategory, string> = {
  image: 'webp',
  audio: 'mp3',
  video: 'mp4',
};

const CATEGORY_LABEL: Record<MediaCategory, string> = {
  image: 'Hình ảnh',
  audio: 'Âm thanh',
  video: 'Video',
};

const HISTORY_TOOL_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Tất cả công cụ' },
  { value: 'auto', label: 'Tự động nhận diện' },
  { value: 'image-studio', label: 'Image Studio' },
  { value: 'audio-studio', label: 'Audio Studio' },
  { value: 'video-studio', label: 'Video & GIF Studio' },
  { value: 'utility-hub', label: 'Tiện ích & Dữ liệu' },
  { value: 'document-hub', label: 'Tài liệu & Office' },
  { value: 'gdocs', label: 'Google Docs' },
  { value: 'pdf-split', label: 'Tách PDF' },
  { value: 'pdf-toolkit', label: 'PDF Studio' },
  { value: 'pdf-unlock', label: 'Mở khóa PDF' },
  { value: 'word-png', label: 'Word → PNG' },
  { value: 'txt-word', label: 'TXT → Word' },
];

const RELEASES_URL = 'https://github.com/lethanhkha/verta/releases/latest';

function toolLabel(toolId: string): string {
  return HISTORY_TOOL_OPTIONS.find((item) => item.value === toolId)?.label ?? toolId;
}

function sortPresets(list: PresetItem[]): PresetItem[] {
  return [...list].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    return (b.updated_at || '').localeCompare(a.updated_at || '');
  });
}

function osLabel(os: ClientOS): string {
  if (os === 'macos') return 'macOS';
  if (os === 'linux') return 'Linux';
  return 'Windows';
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatEventTime(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function historyStatusTone(status: string): string {
  const s = status.toLowerCase();
  if (s === 'success' || s === 'ok' || s === 'completed') {
    return 'bg-[#10B981]/12 text-[#6EE7B7] border-[#10B981]/25';
  }
  if (s === 'error' || s === 'failed') {
    return 'bg-[#EF4444]/12 text-[#FCA5A5] border-[#EF4444]/25';
  }
  return 'bg-[#F59E0B]/12 text-[#FCD34D] border-[#F59E0B]/25';
}

const inputClass =
  'w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3.5 py-2 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#8B5CF6]';
const labelClass = 'block text-xs font-medium text-[#CBD5E1]';
const selectClass = `${inputClass} appearance-none`;

export function AutomationPanel({
  isDesktopApp,
  usage,
  onOpenAuth,
  onToast,
}: AutomationPanelProps) {
  const isAuthenticated = Boolean(usage?.authenticated);
  const [tab, setTab] = useState<AutomationTab>('presets');

  // --- Presets state ---
  const [presets, setPresets] = useState<PresetItem[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetCategory, setPresetCategory] = useState<MediaCategory>('image');
  const [presetFormat, setPresetFormat] = useState('webp');
  const [presetNote, setPresetNote] = useState('');
  const [presetSaving, setPresetSaving] = useState(false);

  // --- Watch Folder state ---
  const [rules, setRules] = useState<WatchRule[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [watchName, setWatchName] = useState('');
  const [watchInputDir, setWatchInputDir] = useState('');
  const [watchOutputDir, setWatchOutputDir] = useState('');
  const [watchCategory, setWatchCategory] = useState<MediaCategory>('image');
  const [watchFormat, setWatchFormat] = useState('webp');
  const [watchSaving, setWatchSaving] = useState(false);
  const [watchEvents, setWatchEvents] = useState<WatchJobEvent[]>([]);

  // --- History state ---
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFilter, setHistoryFilter] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [historyClearing, setHistoryClearing] = useState(false);

  const loadPresets = useCallback(async () => {
    setPresetsLoading(true);
    try {
      if (isAuthenticated) {
        const list = await fetchPresets();
        setPresets(sortPresets(list));
      } else {
        setPresets(sortPresets(loadLocalPresets()));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể tải danh sách preset.');
      if (!isAuthenticated) setPresets(sortPresets(loadLocalPresets()));
    } finally {
      setPresetsLoading(false);
    }
  }, [isAuthenticated, onToast]);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  const loadRules = useCallback(async () => {
    if (!isDesktopApp) return;
    setRulesLoading(true);
    try {
      const list = await listWatchRules();
      setRules(Array.isArray(list) ? list : []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể tải quy tắc theo dõi.');
    } finally {
      setRulesLoading(false);
    }
  }, [isDesktopApp, onToast]);

  useEffect(() => {
    if (!isDesktopApp) return;
    void loadRules();
  }, [isDesktopApp, loadRules]);

  useEffect(() => {
    if (!isDesktopApp) return;
    const listen = window.__TAURI__?.event?.listen;
    if (typeof listen !== 'function') return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listen<WatchJobEvent>('watch-job-event', (event) => {
      if (!event?.payload) return;
      setWatchEvents((prev) => [event.payload, ...prev].slice(0, 40));
    })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {
        // Ignore event bridge errors
      });
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [isDesktopApp]);

  const loadHistory = useCallback(async () => {
    if (!isAuthenticated) {
      setHistoryItems([]);
      setHistoryTotal(0);
      return;
    }
    setHistoryLoading(true);
    try {
      const res = await fetchHistory(historyFilter || undefined, 50, 0);
      setHistoryItems(res.items ?? []);
      setHistoryTotal(res.total ?? 0);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể tải lịch sử chuyển đổi.');
    } finally {
      setHistoryLoading(false);
    }
  }, [historyFilter, isAuthenticated, onToast]);

  useEffect(() => {
    if (tab !== 'history' || !isAuthenticated) return;
    void loadHistory();
  }, [tab, isAuthenticated, loadHistory]);

  useEffect(() => {
    setConfirmClear(false);
  }, [isAuthenticated, tab]);

  const handlePresetCategoryChange = (next: MediaCategory) => {
    setPresetCategory(next);
    setPresetFormat(DEFAULT_FORMAT_BY_CATEGORY[next]);
  };

  const handleCreatePreset = async (e: FormEvent) => {
    e.preventDefault();
    const name = presetName.trim();
    const format = presetFormat.trim().toLowerCase().replace(/^\./, '');
    if (!name) {
      onToast('Vui lòng nhập tên preset.');
      return;
    }
    if (!format) {
      onToast('Vui lòng nhập định dạng đích.');
      return;
    }
    if (presetSaving) return;
    setPresetSaving(true);
    const input = {
      name,
      tool_id: PRESET_TOOL_BY_CATEGORY[presetCategory],
      config: {
        category: presetCategory,
        target_format: format,
        note: presetNote.trim(),
      },
      is_pinned: false,
    };
    try {
      if (isAuthenticated) {
        const created = await createPreset(input);
        setPresets((prev) => sortPresets([created, ...prev]));
        onToast(`Đã lưu preset "${created.name}" lên Cloud.`);
      } else {
        const created = createLocalPreset(input);
        const next = sortPresets([created, ...loadLocalPresets()]);
        saveLocalPresets(next);
        setPresets(next);
        onToast(`Đã lưu preset "${created.name}" trên thiết bị.`);
      }
      setPresetName('');
      setPresetNote('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể tạo preset.');
    } finally {
      setPresetSaving(false);
    }
  };

  const handleTogglePin = async (preset: PresetItem) => {
    const nextPinned = !preset.is_pinned;
    try {
      if (isAuthenticated) {
        const updated = await updatePreset(preset.id, { is_pinned: nextPinned });
        setPresets((prev) => sortPresets(prev.map((p) => (p.id === updated.id ? updated : p))));
      } else {
        const now = new Date().toISOString();
        const next = sortPresets(
          loadLocalPresets().map((p) =>
            p.id === preset.id ? { ...p, is_pinned: nextPinned, updated_at: now } : p,
          ),
        );
        saveLocalPresets(next);
        setPresets(next);
      }
      onToast(nextPinned ? 'Đã ghim preset.' : 'Đã bỏ ghim preset.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể cập nhật preset.');
    }
  };

  const handleDeletePreset = async (preset: PresetItem) => {
    try {
      if (isAuthenticated) {
        await deletePreset(preset.id);
        setPresets((prev) => prev.filter((p) => p.id !== preset.id));
      } else {
        const next = loadLocalPresets().filter((p) => p.id !== preset.id);
        saveLocalPresets(next);
        setPresets(sortPresets(next));
      }
      onToast(`Đã xóa preset "${preset.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể xóa preset.');
    }
  };

  const handlePickFolder = async (target: 'input' | 'output') => {
    try {
      const picked = await pickFolderNative(
        target === 'input' ? 'Chọn thư mục đầu vào' : 'Chọn thư mục đầu ra',
      );
      if (!picked) return;
      if (target === 'input') setWatchInputDir(picked);
      else setWatchOutputDir(picked);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể mở hộp thoại chọn thư mục.');
    }
  };

  const handleWatchCategoryChange = (next: MediaCategory) => {
    setWatchCategory(next);
    setWatchFormat(DEFAULT_FORMAT_BY_CATEGORY[next]);
  };

  const handleSaveRule = async (e: FormEvent) => {
    e.preventDefault();
    if (watchSaving) return;
    const name = watchName.trim();
    const inputDir = watchInputDir.trim();
    const outputDir = watchOutputDir.trim() || inputDir;
    const format = watchFormat.trim().toLowerCase().replace(/^\./, '');
    if (!name) {
      onToast('Vui lòng nhập tên quy tắc.');
      return;
    }
    if (!inputDir) {
      onToast('Vui lòng chọn thư mục đầu vào.');
      return;
    }
    if (!format) {
      onToast('Vui lòng nhập định dạng đích.');
      return;
    }
    setWatchSaving(true);
    try {
      const next = await saveWatchRule({
        id: '',
        name,
        input_dir: inputDir,
        output_dir: outputDir,
        category: watchCategory,
        target_format: format,
        options_json: {},
        enabled: true,
      });
      setRules(Array.isArray(next) ? next : []);
      setWatchName('');
      setWatchInputDir('');
      setWatchOutputDir('');
      onToast(`Đã thêm quy tắc "${name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể lưu quy tắc theo dõi.');
    } finally {
      setWatchSaving(false);
    }
  };

  const handleToggleRule = async (rule: WatchRule) => {
    try {
      const next = await toggleWatchRule(rule.id, !rule.enabled);
      setRules(Array.isArray(next) ? next : []);
      onToast(rule.enabled ? `Đã tạm dừng "${rule.name}".` : `Đã bật "${rule.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể cập nhật quy tắc.');
    }
  };

  const handleDeleteRule = async (rule: WatchRule) => {
    try {
      const next = await deleteWatchRule(rule.id);
      setRules(Array.isArray(next) ? next : []);
      onToast(`Đã xóa quy tắc "${rule.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể xóa quy tắc.');
    }
  };

  const handleClearHistory = async () => {
    if (historyClearing) return;
    setHistoryClearing(true);
    try {
      const res = await clearHistory();
      setHistoryItems([]);
      setHistoryTotal(0);
      setConfirmClear(false);
      onToast(`Đã xóa ${res.deleted ?? 0} mục lịch sử.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể xóa lịch sử.');
    } finally {
      setHistoryClearing(false);
    }
  };

  const detectedOS = osLabel(detectClientOS());

  const tabs: { id: AutomationTab; label: string; icon: typeof Bookmark }[] = [
    { id: 'presets', label: 'Preset hàng loạt', icon: Bookmark },
    { id: 'watch', label: 'Watch Folder', icon: FolderOpen },
    { id: 'history', label: 'Lịch sử', icon: History },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Tự động & Lịch sử
        </h1>
        <p className="text-sm text-[#94A3B8]">
          Quản lý preset chuyển đổi, theo dõi thư mục tự động và xem lại lịch sử xử lý.
        </p>
      </div>

      <div
        className="inline-flex flex-wrap items-center gap-1 rounded-xl studio-glass p-1"
        role="tablist"
        aria-label="Tự động và lịch sử"
      >
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                active
                  ? 'bg-[#8B5CF6]/20 text-[#F8FAFC] border border-[#8B5CF6]/40'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.05] border border-transparent'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#C4B5FD]' : ''}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Tab: Preset hàng loạt                                              */}
      {/* ------------------------------------------------------------------ */}
      {tab === 'presets' && (
        <div className="space-y-4">
          <form onSubmit={handleCreatePreset} className="rounded-2xl studio-glass p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                className="text-base font-semibold text-[#F8FAFC]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Preset chuyển đổi hàng loạt
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                  isAuthenticated
                    ? 'bg-[#10B981]/12 text-[#6EE7B7] border-[#10B981]/25'
                    : 'bg-[#F59E0B]/12 text-[#FCD34D] border-[#F59E0B]/25'
                }`}
              >
                {isAuthenticated ? (
                  <Cloud className="h-3 w-3" />
                ) : (
                  <HardDrive className="h-3 w-3" />
                )}
                <span>{isAuthenticated ? 'Đồng bộ Cloud' : 'Lưu cục bộ (Khách)'}</span>
              </span>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="preset-name" className={labelClass}>
                  Tên preset
                </label>
                <input
                  id="preset-name"
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Ví dụ: Ảnh web nén nhẹ"
                  maxLength={80}
                  className={inputClass}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="preset-category" className={labelClass}>
                  Danh mục
                </label>
                <select
                  id="preset-category"
                  value={presetCategory}
                  onChange={(e) => handlePresetCategoryChange(e.target.value as MediaCategory)}
                  className={selectClass}
                >
                  <option value="image">Hình ảnh</option>
                  <option value="audio">Âm thanh</option>
                  <option value="video">Video</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="preset-format" className={labelClass}>
                  Định dạng đích
                </label>
                <input
                  id="preset-format"
                  type="text"
                  value={presetFormat}
                  onChange={(e) => setPresetFormat(e.target.value)}
                  placeholder="webp, png, mp3, mp4…"
                  className={inputClass}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="preset-note" className={labelClass}>
                  Chất lượng / bitrate
                </label>
                <input
                  id="preset-note"
                  type="text"
                  value={presetNote}
                  onChange={(e) => setPresetNote(e.target.value)}
                  placeholder="Ví dụ: quality 85, 192 kbps"
                  className={inputClass}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={presetSaving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white transition-colors"
            >
              {presetSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>{presetSaving ? 'Đang lưu…' : 'Lưu preset'}</span>
            </button>
          </form>

          <div className="rounded-2xl studio-glass overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
              <span className="text-xs font-medium text-[#F8FAFC] tabular-nums">
                Preset đã lưu ({presets.length})
              </span>
              {presetsLoading && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#94A3B8]" />
              )}
            </div>

            {presets.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#94A3B8]">
                {presetsLoading
                  ? 'Đang tải preset…'
                  : 'Chưa có preset nào. Tạo preset đầu tiên ở phía trên để tái sử dụng nhanh.'}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {presets.map((preset) => {
                  const cfg = preset.config ?? {};
                  const category =
                    typeof cfg.category === 'string' ? cfg.category : undefined;
                  const targetFormat =
                    typeof cfg.target_format === 'string' ? cfg.target_format : undefined;
                  const note = typeof cfg.note === 'string' ? cfg.note : '';
                  return (
                    <div
                      key={preset.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-medium text-[#F8FAFC] truncate">
                            {preset.name}
                          </span>
                          {preset.is_pinned && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#8B5CF6]/15 text-[#C4B5FD] border border-[#8B5CF6]/25">
                              Đã ghim
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] mt-0.5 truncate tabular-nums">
                          {[
                            category
                              ? CATEGORY_LABEL[category as MediaCategory] ?? category
                              : toolLabel(preset.tool_id),
                            targetFormat ? `.${targetFormat}` : null,
                            note || null,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(preset)}
                          aria-label={preset.is_pinned ? 'Bỏ ghim preset' : 'Ghim preset'}
                          title={preset.is_pinned ? 'Bỏ ghim' : 'Ghim'}
                          className={`p-1.5 rounded-lg border transition-colors ${
                            preset.is_pinned
                              ? 'text-[#C4B5FD] bg-[#8B5CF6]/15 border-[#8B5CF6]/30 hover:bg-[#8B5CF6]/25'
                              : 'text-[#94A3B8] bg-white/[0.03] border-white/[0.08] hover:text-[#F8FAFC] hover:bg-white/[0.08]'
                          }`}
                        >
                          {preset.is_pinned ? (
                            <PinOff className="h-3.5 w-3.5" />
                          ) : (
                            <Pin className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePreset(preset)}
                          aria-label={`Xóa preset ${preset.name}`}
                          title="Xóa preset"
                          className="p-1.5 rounded-lg text-[#94A3B8] bg-white/[0.03] border border-white/[0.08] hover:text-[#FCA5A5] hover:bg-[#EF4444]/10 hover:border-[#EF4444]/30 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Tab: Watch Folder                                                  */}
      {/* ------------------------------------------------------------------ */}
      {tab === 'watch' && (
        <>
          {!isDesktopApp ? (
            <div className="rounded-2xl studio-glass p-6 md:p-8 space-y-5">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD] shrink-0">
                  <FolderOpen className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <h2
                    className="text-base font-semibold text-[#F8FAFC]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Theo dõi thư mục tự động trên Verta Desktop
                  </h2>
                  <p className="text-sm text-[#94A3B8] leading-relaxed">
                    Watch Folder chỉ hoạt động trên ứng dụng Desktop: mọi tệp mới thả vào thư mục
                    đầu vào sẽ được tự động chuyển đổi sang định dạng đích và lưu vào thư mục đầu ra.
                  </p>
                </div>
              </div>

              <ul className="space-y-2">
                {[
                  'Tự động phát hiện tệp mới trong thư mục bạn chọn.',
                  'Chuyển đổi hàng loạt hình ảnh, âm thanh và video ngay trên máy.',
                  'Hoạt động nền, không cần mở trình duyệt hay tải tệp lên Cloud.',
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2 text-xs text-[#E2E8F0]">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981] mt-0.5 shrink-0" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Tải Verta Desktop ({detectedOS})</span>
                </a>
                <span className="text-[11px] text-[#94A3B8]">
                  Hệ điều hành được phát hiện: {detectedOS}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <form onSubmit={handleSaveRule} className="rounded-2xl studio-glass p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2
                    className="text-base font-semibold text-[#F8FAFC]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Quy tắc theo dõi thư mục
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadRules()}
                    disabled={rulesLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium text-[#CBD5E1] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] transition-colors disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${rulesLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Làm mới</span>
                  </button>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="watch-name" className={labelClass}>
                      Tên quy tắc
                    </label>
                    <input
                      id="watch-name"
                      type="text"
                      value={watchName}
                      onChange={(e) => setWatchName(e.target.value)}
                      placeholder="Ví dụ: Ảnh chụp màn hình → WebP"
                      maxLength={80}
                      className={inputClass}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="watch-category" className={labelClass}>
                      Danh mục
                    </label>
                    <select
                      id="watch-category"
                      value={watchCategory}
                      onChange={(e) =>
                        handleWatchCategoryChange(e.target.value as MediaCategory)
                      }
                      className={selectClass}
                    >
                      <option value="image">Hình ảnh</option>
                      <option value="audio">Âm thanh</option>
                      <option value="video">Video</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="watch-input-dir" className={labelClass}>
                      Thư mục đầu vào
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="watch-input-dir"
                        type="text"
                        value={watchInputDir}
                        onChange={(e) => setWatchInputDir(e.target.value)}
                        placeholder="Chọn hoặc dán đường dẫn thư mục"
                        className={inputClass}
                      />
                      <button
                        type="button"
                        onClick={() => void handlePickFolder('input')}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.10] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>Chọn</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="watch-output-dir" className={labelClass}>
                      Thư mục đầu ra
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="watch-output-dir"
                        type="text"
                        value={watchOutputDir}
                        onChange={(e) => setWatchOutputDir(e.target.value)}
                        placeholder="Để trống sẽ dùng thư mục đầu vào"
                        className={inputClass}
                      />
                      <button
                        type="button"
                        onClick={() => void handlePickFolder('output')}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.10] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>Chọn</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="watch-format" className={labelClass}>
                      Định dạng đích
                    </label>
                    <input
                      id="watch-format"
                      type="text"
                      value={watchFormat}
                      onChange={(e) => setWatchFormat(e.target.value)}
                      placeholder="webp, png, mp3, mp4…"
                      className={inputClass}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={watchSaving}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white transition-colors"
                >
                  {watchSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  <span>{watchSaving ? 'Đang lưu…' : 'Thêm quy tắc'}</span>
                </button>
              </form>

              <div className="rounded-2xl studio-glass overflow-hidden">
                <div className="px-4 py-3 border-b border-white/[0.08]">
                  <span className="text-xs font-medium text-[#F8FAFC] tabular-nums">
                    Quy tắc đã lưu ({rules.length})
                  </span>
                </div>
                {rules.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-[#94A3B8]">
                    {rulesLoading
                      ? 'Đang tải quy tắc…'
                      : 'Chưa có quy tắc nào. Thêm quy tắc để tự động chuyển đổi tệp mới.'}
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {rules.map((rule) => (
                      <div
                        key={rule.id}
                        className="flex items-start justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-[#F8FAFC] truncate">
                              {rule.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-white/[0.05] text-[#CBD5E1] border border-white/[0.08]">
                              {CATEGORY_LABEL[rule.category as MediaCategory] ?? rule.category} →{' '}
                              .{rule.target_format}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#94A3B8] break-all">
                            Vào: {rule.input_dir}
                          </div>
                          <div className="text-[11px] text-[#94A3B8] break-all">
                            Ra: {rule.output_dir}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={rule.enabled}
                            aria-label={rule.enabled ? 'Tạm dừng quy tắc' : 'Bật quy tắc'}
                            onClick={() => void handleToggleRule(rule)}
                            className={`relative inline-flex h-5 w-9 items-center rounded-full border transition-colors ${
                              rule.enabled
                                ? 'bg-[#10B981]/25 border-[#10B981]/40'
                                : 'bg-white/[0.06] border-white/[0.10]'
                            }`}
                          >
                            <span
                              className={`h-3.5 w-3.5 rounded-full bg-[#F8FAFC] transition-transform ${
                                rule.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteRule(rule)}
                            aria-label={`Xóa quy tắc ${rule.name}`}
                            title="Xóa quy tắc"
                            className="p-1.5 rounded-lg text-[#94A3B8] bg-white/[0.03] border border-white/[0.08] hover:text-[#FCA5A5] hover:bg-[#EF4444]/10 hover:border-[#EF4444]/30 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl studio-glass overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
                  <span className="text-xs font-medium text-[#F8FAFC]">Nhật ký sự kiện</span>
                  <span className="text-[11px] text-[#94A3B8] tabular-nums">
                    {watchEvents.length} sự kiện
                  </span>
                </div>
                {watchEvents.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-[#94A3B8]">
                    Chưa có sự kiện nào. Thả tệp vào thư mục đầu vào để bắt đầu chuyển đổi tự động.
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.06]">
                    {watchEvents.map((ev, idx) => {
                      const ok = ev.status === 'ok' || ev.status === 'success';
                      return (
                        <div
                          key={`${ev.timestamp}-${ev.rule_id}-${ev.filename}-${idx}`}
                          className="flex items-start gap-2.5 px-4 py-2.5"
                        >
                          {ok ? (
                            <CheckCircle2 className="h-4 w-4 text-[#10B981] mt-0.5 shrink-0" />
                          ) : (
                            <AlertCircle className="h-4 w-4 text-[#FCA5A5] mt-0.5 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-xs text-[#F8FAFC] truncate">
                              {ev.filename}
                              <span className="text-[#94A3B8]"> • {ev.rule_name}</span>
                            </div>
                            <div
                              className={`text-[11px] truncate ${
                                ok ? 'text-[#94A3B8]' : 'text-[#FCA5A5]'
                              }`}
                            >
                              {ok ? ev.output_path || 'Đã chuyển đổi' : ev.error || 'Lỗi chuyển đổi'}
                            </div>
                          </div>
                          <span className="text-[11px] text-[#94A3B8] tabular-nums shrink-0">
                            {formatEventTime(ev.timestamp)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Tab: Lịch sử                                                       */}
      {/* ------------------------------------------------------------------ */}
      {tab === 'history' && (
        <>
          {!isAuthenticated ? (
            <div className="rounded-2xl studio-glass p-8 text-center space-y-3">
              <div className="mx-auto h-11 w-11 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD]">
                <History className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h2
                  className="text-base font-semibold text-[#F8FAFC]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Đăng nhập để xem lịch sử
                </h2>
                <p className="text-xs text-[#94A3B8] max-w-sm mx-auto leading-relaxed">
                  Lịch sử chuyển đổi được lưu gắn với tài khoản của bạn để đồng bộ giữa các thiết
                  bị. Chế độ Khách không lưu lịch sử.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Đăng nhập / Đăng ký</span>
              </button>
            </div>
          ) : (
            <div className="rounded-2xl studio-glass overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={historyFilter}
                    onChange={(e) => setHistoryFilter(e.target.value)}
                    aria-label="Lọc theo công cụ"
                    className="rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
                  >
                    {HISTORY_TOOL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadHistory()}
                    disabled={historyLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium text-[#CBD5E1] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] transition-colors disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Làm mới</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[#94A3B8] tabular-nums">
                    {historyTotal} lượt
                  </span>
                  {confirmClear ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleClearHistory()}
                        disabled={historyClearing}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium bg-[#EF4444]/90 hover:bg-[#EF4444] disabled:opacity-50 text-white transition-colors"
                      >
                        {historyClearing && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>Xác nhận xóa</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#CBD5E1] bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] transition-colors"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      disabled={historyItems.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/25 hover:bg-[#EF4444]/20 transition-colors disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Xóa lịch sử</span>
                    </button>
                  )}
                </div>
              </div>

              {historyLoading && historyItems.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[#94A3B8] inline-flex w-full items-center justify-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Đang tải lịch sử…</span>
                </div>
              ) : historyItems.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[#94A3B8]">
                  Chưa có lượt chuyển đổi nào được ghi lại.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.06] text-[11px] text-[#94A3B8]">
                        <th className="font-medium px-4 py-2.5 whitespace-nowrap">Thời gian</th>
                        <th className="font-medium px-4 py-2.5 whitespace-nowrap">Công cụ</th>
                        <th className="font-medium px-4 py-2.5 whitespace-nowrap">Tệp / Định dạng</th>
                        <th className="font-medium px-4 py-2.5 whitespace-nowrap">Dung lượng</th>
                        <th className="font-medium px-4 py-2.5 whitespace-nowrap">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {historyItems.map((item) => (
                        <tr key={item.id}>
                          <td className="px-4 py-3 text-[#CBD5E1] tabular-nums whitespace-nowrap">
                            {formatTimestamp(item.created_at)}
                          </td>
                          <td className="px-4 py-3 text-[#F8FAFC] whitespace-nowrap">
                            {toolLabel(item.tool_id)}
                          </td>
                          <td className="px-4 py-3 max-w-[220px]">
                            <div className="text-[#F8FAFC] truncate">
                              {item.input_filename || `${item.file_count} tệp`}
                            </div>
                            {(item.output_format || item.file_count > 1) && (
                              <div className="text-[11px] text-[#94A3B8] mt-0.5 tabular-nums truncate">
                                {[
                                  item.output_format ? `.${item.output_format}` : null,
                                  item.file_count > 1 ? `${item.file_count} tệp` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' • ')}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[#CBD5E1] tabular-nums whitespace-nowrap">
                            {formatBytes(item.total_bytes)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border ${historyStatusTone(
                                item.status,
                              )}`}
                            >
                              {item.status}
                            </span>
                            {item.error_message && (
                              <div className="text-[11px] text-[#FCA5A5] mt-1 max-w-[180px] truncate">
                                {item.error_message}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
