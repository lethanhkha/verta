import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  AudioLines,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Scissors,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  convertAudioBatch,
  formatBytes,
  getAudioEngineStatus,
  mergeAudioFiles,
  probeAudioFile,
  resolveApiUrl,
  trimAudioFile,
  type AudioBatchResult,
  type AudioEngineStatus,
  type AudioFormatCode,
  type AudioProbeInfo,
  type AudioSingleResult,
} from '../lib/engineClient';

export interface AudioStudioPanelProps {
  isDesktopApp?: boolean;
  maxFileMb?: number;
  onCloudCompleted?: () => void;
  onNotify?: (message: string) => void;
}

type AudioTab = 'convert' | 'trim' | 'merge';

const ACCEPT_AUDIO_MEDIA =
  '.mp3,.wav,.flac,.aac,.m4a,.ogg,.opus,.wma,.aiff,.aif,.amr,.mp4,.mkv,.mov,.avi,.webm,.wmv,.flv,.m4v,.3gp,.ts';
const SUPPORTED_MEDIA_EXTENSIONS = new Set(ACCEPT_AUDIO_MEDIA.split(','));

const AUDIO_FORMATS: { code: AudioFormatCode; label: string; group: 'lossy' | 'lossless' }[] = [
  { code: 'mp3', label: 'MP3', group: 'lossy' },
  { code: 'aac', label: 'AAC', group: 'lossy' },
  { code: 'm4a', label: 'M4A', group: 'lossy' },
  { code: 'ogg', label: 'OGG', group: 'lossy' },
  { code: 'opus', label: 'OPUS', group: 'lossy' },
  { code: 'wma', label: 'WMA', group: 'lossy' },
  { code: 'amr', label: 'AMR', group: 'lossy' },
  { code: 'wav', label: 'WAV', group: 'lossless' },
  { code: 'flac', label: 'FLAC', group: 'lossless' },
  { code: 'aiff', label: 'AIFF', group: 'lossless' },
];

const LOSSY_AUDIO_FORMATS = AUDIO_FORMATS.filter((item) => item.group === 'lossy');
const LOSSLESS_AUDIO_FORMATS = AUDIO_FORMATS.filter((item) => item.group === 'lossless');
const BITRATE_OPTIONS = [64, 96, 128, 160, 192, 256, 320];
const SAMPLE_RATE_OPTIONS = [8000, 16000, 24000, 44100, 48000];

const AUDIO_TABS: { id: AudioTab; label: string; icon: LucideIcon }[] = [
  { id: 'convert', label: 'Chuyển đổi & Tách âm thanh', icon: RefreshCw },
  { id: 'trim', label: 'Cắt âm thanh (Trim)', icon: Scissors },
  { id: 'merge', label: 'Gộp âm thanh (Merge)', icon: Layers },
];

const FIELD_CLASS =
  'w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#8B5CF6] disabled:opacity-60';
const OPTION_CLASS = 'bg-[#141821] text-[#F8FAFC]';

function isLosslessAudioFormat(format: AudioFormatCode): boolean {
  return format === 'wav' || format === 'flac' || format === 'aiff';
}

function isSupportedMediaFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  for (const ext of SUPPORTED_MEDIA_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return file.type.startsWith('audio/') || file.type.startsWith('video/');
}

function inferAudioFormatFromName(name: string): AudioFormatCode {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot + 1) : '';
  if (ext === 'aif') return 'aiff';
  const matched = AUDIO_FORMATS.find((item) => item.code === ext);
  return matched ? matched.code : 'mp3';
}

function formatDuration(seconds?: number | null): string {
  if (seconds === undefined || seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

function isBlobUrl(url?: string | null): url is string {
  return typeof url === 'string' && url.startsWith('blob:');
}

function resolveAudioUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  if (/^(blob:|data:|https?:\/\/)/i.test(url)) return url;
  return resolveApiUrl(url);
}

function collectBatchBlobUrls(batch: AudioBatchResult | null): string[] {
  if (!batch) return [];
  const urls: string[] = [];
  if (isBlobUrl(batch.zip_url)) urls.push(batch.zip_url);
  for (const item of batch.results) {
    if (isBlobUrl(item.download_url)) urls.push(item.download_url);
    if (isBlobUrl(item.preview_url) && item.preview_url !== item.download_url) {
      urls.push(item.preview_url);
    }
  }
  return urls;
}

function collectSingleBlobUrls(result: AudioSingleResult | null): string[] {
  if (!result) return [];
  const urls: string[] = [];
  if (isBlobUrl(result.download_url)) urls.push(result.download_url);
  if (isBlobUrl(result.preview_url) && result.preview_url !== result.download_url) {
    urls.push(result.preview_url);
  }
  return urls;
}

function SingleAudioResultCard({
  title,
  result,
  onClear,
}: {
  title: string;
  result: AudioSingleResult;
  onClear?: () => void;
}) {
  if (!result.success) return null;
  const mediaUrl = resolveAudioUrl(result.preview_url || result.download_url);
  const downloadUrl = resolveAudioUrl(result.download_url || result.preview_url);

  return (
    <div className="rounded-2xl studio-glass p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#94A3B8]">{title}</div>
            <div className="text-sm font-medium text-[#F8FAFC] truncate">
              {result.filename || 'audio'}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8] tabular-nums">
              {result.size_bytes !== undefined && <span>{formatBytes(result.size_bytes)}</span>}
              {result.duration !== undefined && result.duration > 0 && (
                <span>{formatDuration(result.duration)}</span>
              )}
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                  result.engine === 'local'
                    ? 'bg-[#10B981]/12 text-[#6EE7B7] border-[#10B981]/25'
                    : 'bg-[#8B5CF6]/15 text-[#DDD6FE] border-[#8B5CF6]/30'
                }`}
              >
                {result.engine === 'local' ? 'Local FFmpeg' : 'Cloud FFmpeg'}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {downloadUrl && (
            <a
              href={downloadUrl}
              download={result.filename || 'audio'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Tải về</span>
            </a>
          )}
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              aria-label="Xóa kết quả"
              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      {mediaUrl && (
        <div className="rounded-xl bg-[#0F1219] border border-white/[0.08] p-2">
          <audio controls preload="metadata" src={mediaUrl} className="w-full h-10" />
        </div>
      )}
    </div>
  );
}

export function AudioStudioPanel({
  isDesktopApp = false,
  maxFileMb = 50,
  onCloudCompleted,
  onNotify,
}: AudioStudioPanelProps) {
  const [activeTab, setActiveTab] = useState<AudioTab>('convert');
  const [engineStatus, setEngineStatus] = useState<AudioEngineStatus | null>(null);

  const convertInputRef = useRef<HTMLInputElement>(null);
  const [convertFiles, setConvertFiles] = useState<File[]>([]);
  const [convertDragging, setConvertDragging] = useState(false);
  const [targetFormat, setTargetFormat] = useState<AudioFormatCode>('mp3');
  const [bitrateKbps, setBitrateKbps] = useState<number>(192);
  const [sampleRate, setSampleRate] = useState<number | undefined>(undefined);
  const [channels, setChannels] = useState<number | undefined>(undefined);
  const [normalizeLoudness, setNormalizeLoudness] = useState(false);
  const [stripMetadata, setStripMetadata] = useState(false);
  const [converting, setConverting] = useState(false);
  const [convertProgress, setConvertProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [convertError, setConvertError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<AudioBatchResult | null>(null);

  const trimInputRef = useRef<HTMLInputElement>(null);
  const trimAudioRef = useRef<HTMLAudioElement>(null);
  const trimProbeSeqRef = useRef(0);
  const [trimFile, setTrimFile] = useState<File | null>(null);
  const [trimFileUrl, setTrimFileUrl] = useState<string | null>(null);
  const [trimProbe, setTrimProbe] = useState<AudioProbeInfo | null>(null);
  const [trimProbing, setTrimProbing] = useState(false);
  const [trimDragging, setTrimDragging] = useState(false);
  const [trimStart, setTrimStart] = useState('0');
  const [trimEnd, setTrimEnd] = useState('');
  const [trimFormat, setTrimFormat] = useState<AudioFormatCode>('mp3');
  const [trimBitrateKbps, setTrimBitrateKbps] = useState<number>(192);
  const [trimming, setTrimming] = useState(false);
  const [trimError, setTrimError] = useState<string | null>(null);
  const [trimResult, setTrimResult] = useState<AudioSingleResult | null>(null);

  const mergeInputRef = useRef<HTMLInputElement>(null);
  const [mergeFiles, setMergeFiles] = useState<File[]>([]);
  const [mergeDragging, setMergeDragging] = useState(false);
  const [mergeOutputName, setMergeOutputName] = useState('merged_audio');
  const [mergeFormat, setMergeFormat] = useState<AudioFormatCode>('mp3');
  const [mergeBitrateKbps, setMergeBitrateKbps] = useState<number>(192);
  const [mergeNormalize, setMergeNormalize] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [mergeResult, setMergeResult] = useState<AudioSingleResult | null>(null);

  useEffect(() => {
    let active = true;
    setEngineStatus(null);
    void getAudioEngineStatus()
      .then((status) => {
        if (active) setEngineStatus(status);
      })
      .catch(() => {
        if (active) setEngineStatus({ available: false, source: 'cloud' });
      });
    return () => {
      active = false;
    };
  }, [isDesktopApp]);

  useEffect(() => {
    return () => {
      collectBatchBlobUrls(batchResult).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [batchResult]);

  useEffect(() => {
    return () => {
      collectSingleBlobUrls(trimResult).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [trimResult]);

  useEffect(() => {
    return () => {
      collectSingleBlobUrls(mergeResult).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [mergeResult]);

  useEffect(() => {
    if (!trimFileUrl) return;
    return () => {
      URL.revokeObjectURL(trimFileUrl);
    };
  }, [trimFileUrl]);

  useEffect(() => {
    return () => {
      trimProbeSeqRef.current += 1;
    };
  }, []);

  const isLocalEngine = Boolean(
    engineStatus?.available &&
      (engineStatus.source === 'bundled' || engineStatus.source === 'system'),
  );
  const convertIsLossless = isLosslessAudioFormat(targetFormat);
  const convertIsAmr = targetFormat === 'amr';
  const trimIsLossless = isLosslessAudioFormat(trimFormat);
  const trimIsAmr = trimFormat === 'amr';
  const mergeIsLossless = isLosslessAudioFormat(mergeFormat);
  const mergeIsAmr = mergeFormat === 'amr';

  const trimStartNum = Number(trimStart);
  const trimEndNum = Number(trimEnd);
  const trimDuration = trimProbe?.duration ?? 0;
  let trimValidationWarning: string | null = null;
  if (trimFile && trimProbe?.has_audio) {
    if (
      trimStart.trim() === '' ||
      trimEnd.trim() === '' ||
      !Number.isFinite(trimStartNum) ||
      !Number.isFinite(trimEndNum)
    ) {
      trimValidationWarning = 'Nhập thời gian bắt đầu và kết thúc hợp lệ.';
    } else if (trimStartNum < 0) {
      trimValidationWarning = 'Thời gian bắt đầu không được nhỏ hơn 0.';
    } else if (trimEndNum <= trimStartNum) {
      trimValidationWarning = 'Thời gian kết thúc phải lớn hơn thời gian bắt đầu.';
    } else if (trimDuration > 0 && trimStartNum >= trimDuration) {
      trimValidationWarning = 'Thời gian bắt đầu phải nhỏ hơn thời lượng tệp.';
    } else if (trimDuration > 0 && trimEndNum > trimDuration + 0.01) {
      trimValidationWarning = `Thời gian kết thúc vượt quá thời lượng tệp (${formatDuration(trimDuration)}).`;
    }
  }

  const validateCloudFileSize = (
    filesToCheck: File[],
    setErr: (message: string | null) => void,
  ): boolean => {
    if (isLocalEngine || engineStatus?.source !== 'cloud' || maxFileMb <= 0) return true;
    const maxBytes = maxFileMb * 1024 * 1024;
    const oversized = filesToCheck.find((file) => file.size > maxBytes);
    if (!oversized) return true;
    setErr(
      `Tệp "${oversized.name}" (${formatBytes(oversized.size)}) vượt quá giới hạn ${maxFileMb} MB mỗi tệp của Cloud FFmpeg.`,
    );
    return false;
  };

  const addConvertFiles = (files: FileList | File[]) => {
    const valid = Array.from(files).filter(isSupportedMediaFile);
    if (valid.length === 0) {
      setConvertError('Vui lòng chọn tệp âm thanh hoặc video hợp lệ.');
      return;
    }
    setConvertError(null);
    setConvertFiles((prev) => [...prev, ...valid]);
    setBatchResult(null);
  };

  const handleConvertDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setConvertDragging(false);
    if (e.dataTransfer.files?.length) addConvertFiles(e.dataTransfer.files);
  };

  const handleConvertStart = async () => {
    if (convertFiles.length === 0 || converting) return;
    setConvertError(null);
    if (!validateCloudFileSize(convertFiles, setConvertError)) return;
    setBatchResult(null);
    setConverting(true);
    setConvertProgress({ done: 0, total: convertFiles.length });
    try {
      const effectiveBitrate = convertIsAmr
        ? 12
        : convertIsLossless
          ? undefined
          : bitrateKbps;
      const result = await convertAudioBatch(
        convertFiles,
        {
          targetFormat,
          bitrateKbps: effectiveBitrate,
          sampleRate: convertIsAmr ? undefined : sampleRate,
          channels: convertIsAmr ? undefined : channels,
          normalizeLoudness,
          stripMetadata,
        },
        (done, total) => setConvertProgress({ done, total }),
      );
      setBatchResult(result);
      if (result.engine === 'cloud' && result.success_count > 0) {
        onCloudCompleted?.();
      }
      if (result.success_count > 0) {
        onNotify?.(`Đã chuyển đổi ${result.success_count}/${result.total} tệp âm thanh.`);
      } else if (result.total > 0) {
        setConvertError('Không có tệp nào được chuyển đổi thành công.');
      }
    } catch (err) {
      setConvertError(
        err instanceof Error && err.message
          ? err.message
          : 'Chuyển đổi âm thanh thất bại.',
      );
    } finally {
      setConverting(false);
      setConvertProgress(null);
    }
  };

  const handleTrimFile = async (file: File) => {
    if (!isSupportedMediaFile(file)) {
      setTrimError('Vui lòng chọn tệp âm thanh hoặc video hợp lệ.');
      return;
    }
    const seq = trimProbeSeqRef.current + 1;
    trimProbeSeqRef.current = seq;
    setTrimFile(file);
    setTrimFileUrl(URL.createObjectURL(file));
    setTrimProbe(null);
    setTrimProbing(true);
    setTrimResult(null);
    setTrimError(null);
    setTrimStart('0');
    setTrimEnd('');
    setTrimFormat(inferAudioFormatFromName(file.name));
    try {
      const info = await probeAudioFile(file);
      if (seq !== trimProbeSeqRef.current) return;
      setTrimProbe(info);
      if (!info.has_audio) {
        setTrimEnd('');
      } else if (info.duration > 0) {
        setTrimEnd(String(Number(info.duration.toFixed(2))));
      }
    } catch (err) {
      if (seq !== trimProbeSeqRef.current) return;
      setTrimError(
        err instanceof Error && err.message
          ? err.message
          : 'Không thể đọc thông tin tệp âm thanh.',
      );
    } finally {
      if (seq === trimProbeSeqRef.current) setTrimProbing(false);
    }
  };

  const handleTrimDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setTrimDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleTrimFile(file);
  };

  const markTrimTime = (kind: 'start' | 'end') => {
    const audioEl = trimAudioRef.current;
    if (!audioEl) return;
    const current = Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0;
    const value = String(Number(current.toFixed(2)));
    if (kind === 'start') setTrimStart(value);
    else setTrimEnd(value);
  };

  const handleTrimStart = async () => {
    if (
      !trimFile ||
      trimming ||
      trimProbing ||
      !trimProbe?.has_audio ||
      trimValidationWarning
    ) {
      return;
    }
    setTrimError(null);
    if (!validateCloudFileSize([trimFile], setTrimError)) return;
    setTrimResult(null);
    setTrimming(true);
    try {
      const effectiveBitrate = trimIsAmr
        ? 12
        : trimIsLossless
          ? undefined
          : trimBitrateKbps;
      const result = await trimAudioFile(
        trimFile,
        trimStartNum,
        trimEndNum,
        trimFormat,
        effectiveBitrate,
      );
      if (!result.success) {
        setTrimError(result.error || 'Cắt âm thanh thất bại.');
        return;
      }
      setTrimResult(result);
      if (result.engine === 'cloud') onCloudCompleted?.();
      onNotify?.(
        `Đã cắt âm thanh (${formatDuration(result.duration ?? trimEndNum - trimStartNum)}).`,
      );
    } catch (err) {
      setTrimError(
        err instanceof Error && err.message ? err.message : 'Cắt âm thanh thất bại.',
      );
    } finally {
      setTrimming(false);
    }
  };

  const addMergeFiles = (files: FileList | File[]) => {
    const valid = Array.from(files).filter(isSupportedMediaFile);
    if (valid.length === 0) {
      setMergeError('Vui lòng chọn tệp âm thanh hoặc video hợp lệ.');
      return;
    }
    setMergeError(null);
    setMergeFiles((prev) => [...prev, ...valid]);
    setMergeResult(null);
  };

  const handleMergeDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setMergeDragging(false);
    if (e.dataTransfer.files?.length) addMergeFiles(e.dataTransfer.files);
  };

  const moveMergeFile = (index: number, direction: -1 | 1) => {
    setMergeFiles((prev) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(nextIndex, 0, item);
      return next;
    });
  };

  const removeMergeFile = (index: number) => {
    setMergeFiles((prev) => prev.filter((_, idx) => idx !== index));
    setMergeResult(null);
  };

  const handleMergeStart = async () => {
    if (mergeFiles.length < 2 || merging) return;
    setMergeError(null);
    if (!validateCloudFileSize(mergeFiles, setMergeError)) return;
    setMergeResult(null);
    setMerging(true);
    try {
      const effectiveBitrate = mergeIsAmr ? 12 : mergeBitrateKbps;
      const result = await mergeAudioFiles(
        mergeFiles,
        mergeFormat,
        effectiveBitrate,
        mergeNormalize,
        mergeOutputName.trim() || undefined,
      );
      if (!result.success) {
        setMergeError(result.error || 'Gộp âm thanh thất bại.');
        return;
      }
      setMergeResult(result);
      if (result.engine === 'cloud') onCloudCompleted?.();
      onNotify?.(`Đã gộp ${mergeFiles.length} tệp âm thanh.`);
    } catch (err) {
      setMergeError(
        err instanceof Error && err.message ? err.message : 'Gộp âm thanh thất bại.',
      );
    } finally {
      setMerging(false);
    }
  };

  const enginePill =
    engineStatus === null ? (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border bg-white/[0.04] text-[#94A3B8] border-white/[0.10] whitespace-nowrap">
        <Loader2 className="h-3 w-3 animate-spin" />
        <span>Đang kiểm tra FFmpeg…</span>
      </span>
    ) : isLocalEngine ? (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border bg-[#10B981]/12 text-[#6EE7B7] border-[#10B981]/25 whitespace-nowrap">
        <Cpu className="h-3.5 w-3.5" />
        <span>Local FFmpeg • Không giới hạn</span>
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border bg-[#8B5CF6]/12 text-[#C4B5FD] border-[#8B5CF6]/25 whitespace-nowrap">
        <Cloud className="h-3.5 w-3.5" />
        <span>Cloud FFmpeg • Giới hạn {maxFileMb}MB</span>
      </span>
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD]">
              <AudioLines className="h-5 w-5" />
            </div>
            <h1
              className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Audio Studio
            </h1>
          </div>
          <p className="text-sm text-[#94A3B8] max-w-3xl">
            Chuyển đổi 10 định dạng âm thanh, tách âm thanh từ video, cắt và ghép tệp tin ngay trên
            máy bạn hoặc qua Cloud FFmpeg.
          </p>
        </div>
        {enginePill}
      </div>

      <div
        role="tablist"
        aria-label="Công cụ Audio Studio"
        className="flex flex-wrap gap-1.5 rounded-2xl bg-[#11141C] border border-white/[0.08] p-1.5"
      >
        {AUDIO_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-[#8B5CF6] text-white'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'convert' && (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setConvertDragging(true);
            }}
            onDragLeave={() => setConvertDragging(false)}
            onDrop={handleConvertDrop}
            className={`rounded-2xl studio-glass p-6 md:p-8 text-center transition-colors ${
              convertDragging
                ? 'border-[#8B5CF6] bg-[#8B5CF6]/10'
                : 'border-dashed border-white/[0.14]'
            }`}
          >
            <input
              ref={convertInputRef}
              type="file"
              multiple
              accept={ACCEPT_AUDIO_MEDIA}
              onChange={(e) => {
                if (e.target.files) addConvertFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD]">
                {converting ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <AudioLines className="h-5 w-5" />
                )}
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-[#F8FAFC]">
                  {converting
                    ? 'Đang xử lý âm thanh…'
                    : 'Kéo thả nhiều tệp âm thanh hoặc video vào đây'}
                </p>
                <p className="text-xs text-[#94A3B8] max-w-2xl">
                  Hỗ trợ 10 định dạng âm thanh (MP3, WAV, FLAC, AAC, M4A, OGG, OPUS, WMA, AIFF, AMR)
                  và tách âm thanh từ video MP4, MKV, MOV, AVI, WebM, WMV, FLV, M4V, 3GP, TS.
                </p>
              </div>
              <button
                type="button"
                disabled={converting}
                onClick={() => convertInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white transition-colors"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Chọn tệp từ máy</span>
              </button>
            </div>
          </div>

          {convertFiles.length > 0 && (
            <div className="rounded-2xl studio-glass overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
                <span className="text-xs font-medium text-[#F8FAFC] tabular-nums">
                  Đã chọn {convertFiles.length} tệp •{' '}
                  {formatBytes(convertFiles.reduce((sum, file) => sum + file.size, 0))}
                </span>
                <button
                  type="button"
                  disabled={converting}
                  onClick={() => setConvertFiles([])}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Xóa danh sách</span>
                </button>
              </div>
              <div className="divide-y divide-white/[0.06] max-h-56 overflow-y-auto">
                {convertFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${file.size}-${file.lastModified}-${idx}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AudioLines className="h-3.5 w-3.5 text-[#94A3B8] shrink-0" />
                      <span className="text-xs text-[#E2E8F0] truncate">{file.name}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] text-[#94A3B8] tabular-nums">
                        {formatBytes(file.size)}
                      </span>
                      <button
                        type="button"
                        disabled={converting}
                        onClick={() =>
                          setConvertFiles((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                        }
                        aria-label={`Xóa ${file.name}`}
                        className="p-1 rounded text-[#94A3B8] hover:text-[#FCA5A5] hover:bg-white/[0.06] transition-colors disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl studio-glass p-4 md:p-5 space-y-5">
            <div className="space-y-2.5">
              <div className="text-xs font-medium text-[#CBD5E1]">Định dạng đầu ra</div>
              <div className="space-y-2.5">
                <div>
                  <div className="text-[11px] uppercase tracking-[0.08em] text-[#94A3B8] mb-1.5">
                    Lossy
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {LOSSY_AUDIO_FORMATS.map((fmt) => (
                      <button
                        key={fmt.code}
                        type="button"
                        disabled={converting}
                        onClick={() => setTargetFormat(fmt.code)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-60 ${
                          targetFormat === fmt.code
                            ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                            : 'bg-[#0F1219] text-[#94A3B8] border-white/[0.08] hover:text-[#F8FAFC] hover:border-white/[0.16]'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-[0.08em] text-[#94A3B8] mb-1.5">
                    Lossless
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {LOSSLESS_AUDIO_FORMATS.map((fmt) => (
                      <button
                        key={fmt.code}
                        type="button"
                        disabled={converting}
                        onClick={() => setTargetFormat(fmt.code)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-60 ${
                          targetFormat === fmt.code
                            ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                            : 'bg-[#0F1219] text-[#94A3B8] border-white/[0.08] hover:text-[#F8FAFC] hover:border-white/[0.16]'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {!convertIsLossless && (
                <div className="space-y-1">
                  <label
                    htmlFor="convert-bitrate"
                    className="block text-xs font-medium text-[#CBD5E1]"
                  >
                    Bitrate
                  </label>
                  {convertIsAmr ? (
                    <div className="relative">
                      <select
                        id="convert-bitrate"
                        disabled
                        value="12"
                        className={`${FIELD_CLASS} opacity-70 cursor-not-allowed appearance-none pr-8`}
                      >
                        <option value="12" className={OPTION_CLASS}>
                          12.2k (AMR-NB)
                        </option>
                      </select>
                      <Lock className="h-3.5 w-3.5 text-[#94A3B8] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  ) : (
                    <select
                      id="convert-bitrate"
                      value={bitrateKbps}
                      disabled={converting}
                      onChange={(e) => setBitrateKbps(Number(e.target.value))}
                      className={FIELD_CLASS}
                    >
                      {BITRATE_OPTIONS.map((value) => (
                        <option key={value} value={value} className={OPTION_CLASS}>
                          {value} kbps
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
              <div className="space-y-1">
                <label
                  htmlFor="convert-sample-rate"
                  className="block text-xs font-medium text-[#CBD5E1]"
                >
                  Sample Rate
                </label>
                <select
                  id="convert-sample-rate"
                  value={
                    convertIsAmr
                      ? '8000'
                      : sampleRate === undefined
                        ? 'auto'
                        : String(sampleRate)
                  }
                  disabled={converting || convertIsAmr}
                  onChange={(e) =>
                    setSampleRate(e.target.value === 'auto' ? undefined : Number(e.target.value))
                  }
                  className={FIELD_CLASS}
                >
                  <option value="auto" className={OPTION_CLASS}>
                    Tự động
                  </option>
                  {SAMPLE_RATE_OPTIONS.map((value) => (
                    <option key={value} value={value} className={OPTION_CLASS}>
                      {value} Hz
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="convert-channels"
                  className="block text-xs font-medium text-[#CBD5E1]"
                >
                  Kênh (Channels)
                </label>
                <select
                  id="convert-channels"
                  value={convertIsAmr ? '1' : channels === undefined ? 'auto' : String(channels)}
                  disabled={converting || convertIsAmr}
                  onChange={(e) =>
                    setChannels(e.target.value === 'auto' ? undefined : Number(e.target.value))
                  }
                  className={FIELD_CLASS}
                >
                  <option value="auto" className={OPTION_CLASS}>
                    Tự động
                  </option>
                  <option value="1" className={OPTION_CLASS}>
                    1 • Mono
                  </option>
                  <option value="2" className={OPTION_CLASS}>
                    2 • Stereo
                  </option>
                </select>
              </div>
            </div>

            {(convertIsAmr ||
              (targetFormat === 'opus' && sampleRate === 44100) ||
              convertIsLossless) && (
              <div className="space-y-1 text-[11px] leading-relaxed">
                {convertIsAmr && (
                  <p className="text-[#94A3B8]">
                    AMR-NB cố định 8000 Hz, Mono và bitrate 12.2 kbps.
                  </p>
                )}
                {targetFormat === 'opus' && sampleRate === 44100 && (
                  <p className="text-[#FCD34D]">
                    Opus sẽ tự động chuyển 44100 Hz → 48000 Hz để tương thích codec.
                  </p>
                )}
                {convertIsLossless && (
                  <p className="text-[#94A3B8]">
                    Định dạng lossless (WAV/FLAC/AIFF) giữ nguyên chất lượng và không dùng bitrate.
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-start gap-2.5 rounded-xl bg-[#0F1219] border border-white/[0.08] px-3.5 py-3 cursor-pointer hover:border-white/[0.16] transition-colors">
                <input
                  type="checkbox"
                  checked={normalizeLoudness}
                  disabled={converting}
                  onChange={(e) => setNormalizeLoudness(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-[#8B5CF6]"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-[#F8FAFC]">
                    Chuẩn hóa âm lượng (EBU R128)
                  </span>
                  <span className="block text-[11px] text-[#94A3B8] mt-0.5">
                    Loudnorm -16 LUFS, True Peak -1.5 dB
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 rounded-xl bg-[#0F1219] border border-white/[0.08] px-3.5 py-3 cursor-pointer hover:border-white/[0.16] transition-colors">
                <input
                  type="checkbox"
                  checked={stripMetadata}
                  disabled={converting}
                  onChange={(e) => setStripMetadata(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-[#8B5CF6]"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-[#F8FAFC]">Xóa Metadata</span>
                  <span className="block text-[11px] text-[#94A3B8] mt-0.5">
                    Loại bỏ thẻ ID3, album art, thông tin gốc
                  </span>
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#94A3B8]">
                {engineStatus === null
                  ? 'Đang kiểm tra engine âm thanh…'
                  : isLocalEngine
                    ? 'Xử lý trực tiếp trên máy — không tải lên máy chủ.'
                    : `Cloud FFmpeg • tối đa ${maxFileMb} MB / tệp`}
              </p>
              <button
                type="button"
                disabled={converting || convertFiles.length === 0}
                onClick={() => void handleConvertStart()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors"
              >
                {converting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>
                  {converting
                    ? 'Đang chuyển đổi…'
                    : `Chuyển đổi & Tách âm thanh${
                        convertFiles.length > 0 ? ` (${convertFiles.length})` : ''
                      }`}
                </span>
              </button>
            </div>
          </div>

          {converting && convertProgress && (
            <div className="rounded-2xl studio-glass p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#CBD5E1]">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C4B5FD]" />
                  Đang xử lý âm thanh…
                </span>
                <span className="tabular-nums text-[#F8FAFC]">
                  {convertProgress.done}/{convertProgress.total}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#8B5CF6] transition-all duration-300"
                  style={{
                    width: `${
                      convertProgress.total > 0
                        ? Math.round((convertProgress.done / convertProgress.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {convertError && (
            <div
              role="alert"
              className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#FCA5A5] flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{convertError}</span>
            </div>
          )}

          {batchResult && (
            <div className="rounded-2xl studio-glass overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#F8FAFC] tabular-nums">
                  <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0" />
                  <span>
                    Kết quả: {batchResult.success_count}/{batchResult.total} tệp thành công
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                      batchResult.engine === 'local'
                        ? 'bg-[#10B981]/12 text-[#6EE7B7] border-[#10B981]/25'
                        : 'bg-[#8B5CF6]/15 text-[#DDD6FE] border-[#8B5CF6]/30'
                    }`}
                  >
                    {batchResult.engine === 'local' ? 'Local' : 'Cloud'}
                  </span>
                </div>
                {batchResult.success_count >= 2 && batchResult.zip_url && (
                  <a
                    href={resolveAudioUrl(batchResult.zip_url)}
                    download="verta-audio.zip"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Tải tất cả (.ZIP)</span>
                  </a>
                )}
              </div>
              <div className="divide-y divide-white/[0.06]">
                {batchResult.results.map((item, idx) => {
                  const mediaUrl = resolveAudioUrl(item.preview_url || item.download_url);
                  const downloadUrl = resolveAudioUrl(item.download_url || item.preview_url);
                  return (
                    <div key={`${item.original_name}-${idx}`} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {item.success ? (
                            <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle className="h-4 w-4 text-[#EF4444] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[#F8FAFC] truncate">
                              {item.filename || item.original_name}
                            </div>
                            {item.success &&
                              item.filename &&
                              item.filename !== item.original_name && (
                                <div className="text-[11px] text-[#94A3B8] truncate mt-0.5">
                                  Từ: {item.original_name}
                                </div>
                              )}
                            {item.success ? (
                              <div className="text-[11px] text-[#94A3B8] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                                {item.size_bytes !== undefined && (
                                  <span>{formatBytes(item.size_bytes)}</span>
                                )}
                                {item.duration !== undefined && item.duration > 0 && (
                                  <span>{formatDuration(item.duration)}</span>
                                )}
                                {item.mime_type && <span>{item.mime_type}</span>}
                              </div>
                            ) : (
                              <div className="text-xs text-[#FCA5A5] mt-0.5">
                                {item.error || 'Chuyển đổi thất bại.'}
                              </div>
                            )}
                          </div>
                        </div>
                        {item.success && downloadUrl && (
                          <a
                            href={downloadUrl}
                            download={item.filename || item.original_name}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.08] text-[#F8FAFC] hover:bg-[#8B5CF6]/20 hover:border-[#8B5CF6]/40 transition-colors shrink-0"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Tải về</span>
                          </a>
                        )}
                      </div>
                      {item.success && mediaUrl && (
                        <div className="sm:pl-6">
                          <div className="rounded-xl bg-[#0F1219] border border-white/[0.08] p-2">
                            <audio
                              controls
                              preload="metadata"
                              src={mediaUrl}
                              className="w-full h-10"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'trim' && (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setTrimDragging(true);
            }}
            onDragLeave={() => setTrimDragging(false)}
            onDrop={handleTrimDrop}
            className={`rounded-2xl studio-glass p-6 md:p-8 text-center transition-colors ${
              trimDragging ? 'border-[#8B5CF6] bg-[#8B5CF6]/10' : 'border-dashed border-white/[0.14]'
            }`}
          >
            <input
              ref={trimInputRef}
              type="file"
              accept={ACCEPT_AUDIO_MEDIA}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleTrimFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD]">
                {trimProbing ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Scissors className="h-5 w-5" />
                )}
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-[#F8FAFC]">
                  {trimFile
                    ? 'Kéo thả tệp khác để cắt đoạn mới'
                    : 'Kéo thả một tệp âm thanh hoặc video vào đây'}
                </p>
                <p className="text-xs text-[#94A3B8]">
                  Hệ thống tự động đọc thời lượng để bạn đặt điểm bắt đầu và kết thúc chính xác.
                </p>
              </div>
              <button
                type="button"
                disabled={trimming}
                onClick={() => trimInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white transition-colors"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{trimFile ? 'Chọn tệp khác' : 'Chọn tệp từ máy'}</span>
              </button>
            </div>
          </div>

          {trimFile && (
            <div className="rounded-2xl studio-glass p-4 md:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD] shrink-0">
                    <Scissors className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#F8FAFC] truncate">
                      {trimFile.name}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] tabular-nums mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{formatBytes(trimFile.size)}</span>
                      {trimProbing && (
                        <span className="inline-flex items-center gap-1">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Đang đọc thông tin…
                        </span>
                      )}
                      {trimProbe && trimProbe.has_audio && (
                        <>
                          <span>Thời lượng: {formatDuration(trimProbe.duration)}</span>
                          {trimProbe.audio_codec && <span>Codec: {trimProbe.audio_codec}</span>}
                          {trimProbe.sample_rate && <span>{trimProbe.sample_rate} Hz</span>}
                          {trimProbe.channels && (
                            <span>
                              {trimProbe.channels === 1
                                ? 'Mono'
                                : trimProbe.channels === 2
                                  ? 'Stereo'
                                  : `${trimProbe.channels} kênh`}
                            </span>
                          )}
                        </>
                      )}
                      {trimProbe?.has_video && <span>Tách âm thanh từ video</span>}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={trimming}
                  onClick={() => trimInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] border border-white/[0.08] text-[#F8FAFC] hover:bg-white/[0.08] transition-colors disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Chọn tệp khác</span>
                </button>
              </div>

              {trimFileUrl && (
                <div className="rounded-xl bg-[#0F1219] border border-white/[0.08] p-2">
                  <audio
                    ref={trimAudioRef}
                    controls
                    preload="metadata"
                    src={trimFileUrl}
                    className="w-full h-10"
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => markTrimTime('start')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6]/15 text-[#DDD6FE] border border-[#8B5CF6]/35 hover:bg-[#8B5CF6]/25 transition-colors"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  <span>Đặt làm bắt đầu</span>
                </button>
                <button
                  type="button"
                  onClick={() => markTrimTime('end')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#10B981]/12 text-[#6EE7B7] border border-[#10B981]/30 hover:bg-[#10B981]/20 transition-colors"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  <span>Đặt làm kết thúc</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="trim-start"
                    className="block text-xs font-medium text-[#CBD5E1]"
                  >
                    Bắt đầu (giây)
                  </label>
                  <input
                    id="trim-start"
                    type="number"
                    min={0}
                    step={0.1}
                    value={trimStart}
                    disabled={trimming}
                    onChange={(e) => setTrimStart(e.target.value)}
                    className={FIELD_CLASS}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="trim-end" className="block text-xs font-medium text-[#CBD5E1]">
                    Kết thúc (giây)
                  </label>
                  <input
                    id="trim-end"
                    type="number"
                    min={0}
                    step={0.1}
                    value={trimEnd}
                    disabled={trimming}
                    onChange={(e) => setTrimEnd(e.target.value)}
                    className={FIELD_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="trim-format"
                    className="block text-xs font-medium text-[#CBD5E1]"
                  >
                    Định dạng đầu ra
                  </label>
                  <select
                    id="trim-format"
                    value={trimFormat}
                    disabled={trimming}
                    onChange={(e) => setTrimFormat(e.target.value as AudioFormatCode)}
                    className={FIELD_CLASS}
                  >
                    {AUDIO_FORMATS.map((fmt) => (
                      <option key={fmt.code} value={fmt.code} className={OPTION_CLASS}>
                        {fmt.label}
                      </option>
                    ))}
                  </select>
                </div>
                {!trimIsLossless && (
                  <div className="space-y-1">
                    <label
                      htmlFor="trim-bitrate"
                      className="block text-xs font-medium text-[#CBD5E1]"
                    >
                      Bitrate
                    </label>
                    {trimIsAmr ? (
                      <div className="relative">
                        <select
                          id="trim-bitrate"
                          disabled
                          value="12"
                          className={`${FIELD_CLASS} opacity-70 cursor-not-allowed appearance-none pr-8`}
                        >
                          <option value="12" className={OPTION_CLASS}>
                            12.2k (AMR-NB)
                          </option>
                        </select>
                        <Lock className="h-3.5 w-3.5 text-[#94A3B8] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    ) : (
                      <select
                        id="trim-bitrate"
                        value={trimBitrateKbps}
                        disabled={trimming}
                        onChange={(e) => setTrimBitrateKbps(Number(e.target.value))}
                        className={FIELD_CLASS}
                      >
                        {BITRATE_OPTIONS.map((value) => (
                          <option key={value} value={value} className={OPTION_CLASS}>
                            {value} kbps
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>

              {trimIsAmr && (
                <p className="text-[11px] text-[#94A3B8]">
                  AMR-NB cố định 8000 Hz, Mono và bitrate 12.2 kbps.
                </p>
              )}

              {trimProbe && !trimProbe.has_audio && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#F59E0B]/[0.08] border border-[#F59E0B]/30 px-3.5 py-2.5 text-xs text-[#FDE68A] flex items-center gap-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>Tệp không chứa luồng âm thanh.</span>
                </div>
              )}

              {trimValidationWarning && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#F59E0B]/[0.08] border border-[#F59E0B]/30 px-3.5 py-2.5 text-xs text-[#FDE68A] flex items-center gap-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{trimValidationWarning}</span>
                </div>
              )}

              {trimError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#FCA5A5] flex items-center gap-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{trimError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11px] text-[#94A3B8]">
                  Chọn một đoạn trên thanh phát rồi bấm “Đặt làm bắt đầu” / “Đặt làm kết thúc”.
                </p>
                <button
                  type="button"
                  disabled={
                    trimming ||
                    trimProbing ||
                    !trimProbe?.has_audio ||
                    Boolean(trimValidationWarning)
                  }
                  onClick={() => void handleTrimStart()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors"
                >
                  {trimming ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Scissors className="h-3.5 w-3.5" />
                  )}
                  <span>{trimming ? 'Đang cắt…' : 'Cắt âm thanh'}</span>
                </button>
              </div>
            </div>
          )}

          {trimResult && trimResult.success && (
            <SingleAudioResultCard
              title="Kết quả cắt âm thanh"
              result={trimResult}
              onClear={() => setTrimResult(null)}
            />
          )}
        </div>
      )}

      {activeTab === 'merge' && (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setMergeDragging(true);
            }}
            onDragLeave={() => setMergeDragging(false)}
            onDrop={handleMergeDrop}
            className={`rounded-2xl studio-glass p-6 md:p-8 text-center transition-colors ${
              mergeDragging
                ? 'border-[#8B5CF6] bg-[#8B5CF6]/10'
                : 'border-dashed border-white/[0.14]'
            }`}
          >
            <input
              ref={mergeInputRef}
              type="file"
              multiple
              accept={ACCEPT_AUDIO_MEDIA}
              onChange={(e) => {
                if (e.target.files) addMergeFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD]">
                {merging ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Layers className="h-5 w-5" />
                )}
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-[#F8FAFC]">
                  Kéo thả từ 2 tệp âm thanh trở lên vào đây
                </p>
                <p className="text-xs text-[#94A3B8]">
                  Thêm từng đợt hoặc kéo thả nhiều tệp — sắp xếp thứ tự bên dưới trước khi ghép.
                </p>
              </div>
              <button
                type="button"
                disabled={merging}
                onClick={() => mergeInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white transition-colors"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Chọn tệp từ máy</span>
              </button>
            </div>
          </div>

          {mergeFiles.length > 0 && (
            <div className="rounded-2xl studio-glass overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
                <span className="text-xs font-medium text-[#F8FAFC] tabular-nums">
                  Thứ tự ghép • {mergeFiles.length} tệp
                </span>
                <button
                  type="button"
                  disabled={merging}
                  onClick={() => {
                    setMergeFiles([]);
                    setMergeResult(null);
                    setMergeError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Xóa danh sách</span>
                </button>
              </div>
              <div className="divide-y divide-white/[0.06] max-h-72 overflow-y-auto">
                {mergeFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${file.size}-${file.lastModified}-${idx}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="h-6 w-6 rounded-lg bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 text-[#C4B5FD] text-[11px] font-medium flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#F8FAFC] truncate">
                          {file.name}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] tabular-nums mt-0.5">
                          {formatBytes(file.size)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        title="Move Up"
                        aria-label="Move Up"
                        disabled={idx === 0 || merging}
                        onClick={() => moveMergeFile(idx, -1)}
                        className="p-1.5 rounded-lg text-[#CBD5E1] bg-white/[0.04] border border-white/[0.08] hover:text-[#F8FAFC] hover:bg-[#8B5CF6]/20 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                        <span className="sr-only">Move Up</span>
                      </button>
                      <button
                        type="button"
                        title="Move Down"
                        aria-label="Move Down"
                        disabled={idx === mergeFiles.length - 1 || merging}
                        onClick={() => moveMergeFile(idx, 1)}
                        className="p-1.5 rounded-lg text-[#CBD5E1] bg-white/[0.04] border border-white/[0.08] hover:text-[#F8FAFC] hover:bg-[#8B5CF6]/20 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                        <span className="sr-only">Move Down</span>
                      </button>
                      <button
                        type="button"
                        title="Remove"
                        aria-label="Remove"
                        disabled={merging}
                        onClick={() => removeMergeFile(idx)}
                        className="p-1.5 rounded-lg text-[#94A3B8] bg-white/[0.04] border border-white/[0.08] hover:text-[#FCA5A5] hover:bg-[#EF4444]/10 disabled:opacity-30 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="sr-only">Remove</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {mergeFiles.length === 1 && (
                <p className="px-4 py-2.5 text-[11px] text-[#FCD34D] border-t border-white/[0.06] bg-[#F59E0B]/[0.05]">
                  Cần ít nhất 2 tệp để ghép. Hãy thêm ít nhất 1 tệp nữa.
                </p>
              )}
            </div>
          )}

          <div className="rounded-2xl studio-glass p-4 md:p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="merge-name"
                  className="block text-xs font-medium text-[#CBD5E1]"
                >
                  Tên tệp đầu ra
                </label>
                <input
                  id="merge-name"
                  type="text"
                  value={mergeOutputName}
                  disabled={merging}
                  onChange={(e) => setMergeOutputName(e.target.value)}
                  placeholder="merged_audio"
                  className={FIELD_CLASS}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="merge-format"
                  className="block text-xs font-medium text-[#CBD5E1]"
                >
                  Định dạng đích
                </label>
                <select
                  id="merge-format"
                  value={mergeFormat}
                  disabled={merging}
                  onChange={(e) => setMergeFormat(e.target.value as AudioFormatCode)}
                  className={FIELD_CLASS}
                >
                  {AUDIO_FORMATS.map((fmt) => (
                    <option key={fmt.code} value={fmt.code} className={OPTION_CLASS}>
                      {fmt.label}
                    </option>
                  ))}
                </select>
              </div>
              {!mergeIsLossless && (
                <div className="space-y-1">
                  <label
                    htmlFor="merge-bitrate"
                    className="block text-xs font-medium text-[#CBD5E1]"
                  >
                    Bitrate
                  </label>
                  {mergeIsAmr ? (
                    <div className="relative">
                      <select
                        id="merge-bitrate"
                        disabled
                        value="12"
                        className={`${FIELD_CLASS} opacity-70 cursor-not-allowed appearance-none pr-8`}
                      >
                        <option value="12" className={OPTION_CLASS}>
                          12.2k (AMR-NB)
                        </option>
                      </select>
                      <Lock className="h-3.5 w-3.5 text-[#94A3B8] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  ) : (
                    <select
                      id="merge-bitrate"
                      value={mergeBitrateKbps}
                      disabled={merging}
                      onChange={(e) => setMergeBitrateKbps(Number(e.target.value))}
                      className={FIELD_CLASS}
                    >
                      {BITRATE_OPTIONS.map((value) => (
                        <option key={value} value={value} className={OPTION_CLASS}>
                          {value} kbps
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>
            <p className="text-[11px] text-[#94A3B8]">
              Không cần nhập phần mở rộng — tệp kết quả sẽ có đuôi .{mergeFormat}.
              {mergeIsAmr && ' AMR-NB cố định 8000 Hz, Mono và bitrate 12.2 kbps.'}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-start gap-2.5 rounded-xl bg-[#0F1219] border border-white/[0.08] px-3.5 py-3 cursor-pointer hover:border-white/[0.16] transition-colors">
                <input
                  type="checkbox"
                  checked={mergeNormalize}
                  disabled={merging}
                  onChange={(e) => setMergeNormalize(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-[#8B5CF6]"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-[#F8FAFC]">
                    Chuẩn hóa âm lượng (EBU R128)
                  </span>
                  <span className="block text-[11px] text-[#94A3B8] mt-0.5">
                    Cân bằng âm lượng sau khi ghép với loudnorm -16 LUFS
                  </span>
                </span>
              </label>
            </div>

            {mergeError && (
              <div
                role="alert"
                className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 text-xs text-[#FCA5A5] flex items-center gap-2"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{mergeError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#94A3B8]">
                {mergeFiles.length < 2
                  ? 'Cần ít nhất 2 tệp âm thanh để ghép.'
                  : `Ghép ${mergeFiles.length} tệp theo thứ tự trong danh sách.`}
              </p>
              <button
                type="button"
                disabled={merging || mergeFiles.length < 2}
                onClick={() => void handleMergeStart()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors"
              >
                {merging ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Layers className="h-3.5 w-3.5" />
                )}
                <span>{merging ? 'Đang gộp…' : 'Gộp âm thanh'}</span>
              </button>
            </div>
          </div>

          {mergeResult && mergeResult.success && (
            <SingleAudioResultCard
              title="Kết quả gộp âm thanh"
              result={mergeResult}
              onClear={() => setMergeResult(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}
