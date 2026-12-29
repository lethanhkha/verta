import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clapperboard,
  Cloud,
  Cpu,
  Download,
  Film,
  HardDrive,
  Loader2,
  Scissors,
  Subtitles,
  Upload,
} from 'lucide-react';
import {
  convertVideoFile,
  convertVideoPath,
  extractSubtitleFile,
  extractSubtitlePath,
  formatBytes,
  getAudioEngineStatus,
  pickDesktopSavePath,
  pickDesktopVideoFile,
  probeVideoFile,
  probeVideoPath,
  resolveApiUrl,
  trimVideoFile,
  trimVideoPath,
  videoToGifFile,
  videoToGifPath,
  type AudioEngineStatus,
  type VideoActionResult,
  type VideoCodecChoice,
  type VideoFormatCode,
  type VideoProbeInfo,
} from '../lib/engineClient';

interface VideoStudioPanelProps {
  isDesktopApp?: boolean;
  maxFileMb?: number;
  onCloudCompleted?: () => void;
  onNotify?: (message: string) => void;
}

type VideoTab = 'convert' | 'gif' | 'trim' | 'subtitle';

const VIDEO_FORMATS: VideoFormatCode[] = [
  'mp4',
  'mkv',
  'mov',
  'avi',
  'webm',
  'wmv',
  'flv',
  'm4v',
  '3gp',
  'ts',
];

const RESOLUTIONS: { label: string; value: number | null }[] = [
  { label: 'Giữ nguyên', value: null },
  { label: '2160p (4K)', value: 2160 },
  { label: '1080p (FHD)', value: 1080 },
  { label: '720p (HD)', value: 720 },
  { label: '480p (SD)', value: 480 },
  { label: '360p', value: 360 },
];

const TARGET_PRESETS = [
  { label: '8 MB (Discord)', value: 8 },
  { label: '25 MB (Zalo/Email)', value: 25 },
  { label: '50 MB (Telegram)', value: 50 },
];

const ACCEPT_VIDEO = '.mp4,.mkv,.mov,.avi,.webm,.wmv,.flv,.m4v,.3gp,.ts';

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fileStem(name: string): string {
  const clean = name.split(/[/\\]/).pop() ?? name;
  return clean.replace(/\.[^.]+$/, '') || 'video';
}

export function VideoStudioPanel({
  isDesktopApp = false,
  maxFileMb = 50,
  onCloudCompleted,
  onNotify,
}: VideoStudioPanelProps) {
  const [tab, setTab] = useState<VideoTab>('convert');
  const [engineStatus, setEngineStatus] = useState<AudioEngineStatus | null>(null);
  const [dragging, setDragging] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [probe, setProbe] = useState<VideoProbeInfo | null>(null);
  const [probing, setProbing] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VideoActionResult | null>(null);

  // Convert options
  const [targetFormat, setTargetFormat] = useState<VideoFormatCode>('mp4');
  const [vcodec, setVcodec] = useState<VideoCodecChoice>('auto');
  const [resolutionHeight, setResolutionHeight] = useState<number | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const [compressMode, setCompressMode] = useState<'crf' | 'target'>('crf');
  const [crf, setCrf] = useState<number>(23);
  const [targetMb, setTargetMb] = useState<string>('25');
  const [muteAudio, setMuteAudio] = useState<boolean>(false);

  // GIF / WebP options
  const [gifFormat, setGifFormat] = useState<'gif' | 'webp'>('gif');
  const [gifFps, setGifFps] = useState<number>(12);
  const [gifWidth, setGifWidth] = useState<number>(480);
  const [gifStart, setGifStart] = useState<string>('0');
  const [gifEnd, setGifEnd] = useState<string>('');
  const [gifQuality, setGifQuality] = useState<number>(75);

  // Trim options
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [trimStart, setTrimStart] = useState<string>('0');
  const [trimEnd, setTrimEnd] = useState<string>('5');
  const [fastCopy, setFastCopy] = useState<boolean>(true);
  const [trimFormat, setTrimFormat] = useState<VideoFormatCode>('mp4');

  // Subtitle options
  const [subIndex, setSubIndex] = useState<number>(0);
  const [subFormat, setSubFormat] = useState<'srt' | 'vtt' | 'ass'>('srt');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    void getAudioEngineStatus()
      .then((s) => {
        if (active) setEngineStatus(s);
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
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    };
  }, [previewObjectUrl]);

  const isLocalEngine = Boolean(
    engineStatus?.available && (engineStatus.source === 'bundled' || engineStatus.source === 'system'),
  );

  const sourceName = selectedPath
    ? selectedPath.split(/[/\\]/).pop() ?? selectedPath
    : selectedFile?.name ?? '';

  const applyProbeDefaults = (info: VideoProbeInfo) => {
    setProbe(info);
    if (info.duration > 0) {
      setTrimStart('0');
      setTrimEnd(Math.min(info.duration, 10).toFixed(1));
      setGifEnd(Math.min(info.duration, 5).toFixed(1));
    }
    if (info.subtitle_streams.length > 0) {
      setSubIndex(info.subtitle_streams[0].sub_index);
    }
  };

  const handleSelectBrowserFile = async (file: File) => {
    setError(null);
    setResult(null);
    setSelectedPath(null);
    setSelectedFile(file);
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    setPreviewObjectUrl(URL.createObjectURL(file));

    setProbing(true);
    try {
      const info = await probeVideoFile(file);
      applyProbeDefaults(info);
    } catch (err) {
      setProbe(null);
      setError(err instanceof Error ? err.message : 'Không thể phân tích video.');
    } finally {
      setProbing(false);
    }
  };

  const handlePickDiskFile = async () => {
    try {
      const path = await pickDesktopVideoFile();
      if (!path) return;
      setError(null);
      setResult(null);
      setSelectedFile(null);
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
        setPreviewObjectUrl(null);
      }
      setSelectedPath(path);
      setProbing(true);
      const info = await probeVideoPath(path);
      applyProbeDefaults(info);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể mở tệp video.');
    } finally {
      setProbing(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleSelectBrowserFile(f);
  };

  const handleRun = async () => {
    if (!selectedFile && !selectedPath) {
      setError('Vui lòng chọn một tệp video trước.');
      return;
    }
    setError(null);
    setResult(null);
    setProcessing(true);

    try {
      let res: VideoActionResult;
      const stem = fileStem(sourceName);

      if (tab === 'convert') {
        const mbVal = compressMode === 'target' ? parseFloat(targetMb) : null;
        if (compressMode === 'target' && (!mbVal || mbVal <= 0)) {
          throw new Error('Dung lượng mục tiêu phải lớn hơn 0 MB.');
        }
        const opts = {
          targetFormat,
          vcodec,
          resolutionHeight,
          fps,
          crf: compressMode === 'crf' ? crf : null,
          targetMb: mbVal,
          muteAudio,
        };
        if (selectedPath) {
          const outPath = await pickDesktopSavePath(`${stem}.${targetFormat}`, targetFormat);
          if (!outPath) return;
          res = await convertVideoPath(selectedPath, outPath, opts);
        } else {
          res = await convertVideoFile(selectedFile!, opts);
        }
      } else if (tab === 'gif') {
        const s = parseFloat(gifStart) || 0;
        const e = gifEnd.trim() ? parseFloat(gifEnd) : null;
        const opts = {
          outputFormat: gifFormat,
          fps: gifFps,
          width: gifWidth,
          startSec: s,
          endSec: e,
          quality: gifQuality,
        };
        if (selectedPath) {
          const outPath = await pickDesktopSavePath(`${stem}.${gifFormat}`, gifFormat);
          if (!outPath) return;
          res = await videoToGifPath(selectedPath, outPath, opts);
        } else {
          res = await videoToGifFile(selectedFile!, opts);
        }
      } else if (tab === 'trim') {
        const s = parseFloat(trimStart) || 0;
        const e = parseFloat(trimEnd) || 0;
        if (e <= s) throw new Error('Thời điểm kết thúc phải lớn hơn bắt đầu.');
        if (selectedPath) {
          const outPath = await pickDesktopSavePath(`${stem}_trim.${trimFormat}`, trimFormat);
          if (!outPath) return;
          res = await trimVideoPath(selectedPath, outPath, s, e, fastCopy, trimFormat);
        } else {
          res = await trimVideoFile(selectedFile!, s, e, fastCopy, trimFormat);
        }
      } else {
        if (selectedPath) {
          const outPath = await pickDesktopSavePath(`${stem}_sub${subIndex}.${subFormat}`, subFormat);
          if (!outPath) return;
          res = await extractSubtitlePath(selectedPath, outPath, subIndex, subFormat);
        } else {
          res = await extractSubtitleFile(selectedFile!, subIndex, subFormat);
        }
      }

      if (!res.success) throw new Error(res.error || 'Xử lý video thất bại.');
      setResult(res);
      if (res.engine === 'cloud') onCloudCompleted?.();
      onNotify?.(`Hoàn tất: ${res.filename ?? 'tệp kết quả'}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xử lý video thất bại.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1
              className="text-xl md:text-2xl font-semibold tracking-[-0.02em] text-[#F8FAFC]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Video &amp; GIF Studio
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                isLocalEngine
                  ? 'bg-[#10B981]/10 text-[#6EE7B7] border-[#10B981]/30'
                  : 'bg-[#8B5CF6]/12 text-[#C4B5FD] border-[#8B5CF6]/30'
              }`}
            >
              {isLocalEngine ? <Cpu className="h-3 w-3" /> : <Cloud className="h-3 w-3" />}
              <span>
                {isLocalEngine
                  ? 'Local FFmpeg • Không giới hạn'
                  : `Cloud FFmpeg • Giới hạn ${maxFileMb} MB`}
              </span>
            </span>
          </div>
          <p className="text-sm text-[#94A3B8]">
            Chuyển đổi 10 định dạng video, nén theo dung lượng mục tiêu, xuất GIF/Animated WebP, cắt video và trích xuất phụ đề.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-[#141821] border border-white/[0.08]">
        {[
          { id: 'convert', label: 'Chuyển đổi & Nén', icon: Film },
          { id: 'gif', label: 'Video → GIF / WebP', icon: Clapperboard },
          { id: 'trim', label: 'Cắt Video', icon: Scissors },
          { id: 'subtitle', label: 'Trích xuất Phụ đề', icon: Subtitles },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id as VideoTab);
                setError(null);
                setResult(null);
              }}
              className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                active
                  ? 'bg-[#8B5CF6] text-white'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Input Dropzone / Direct Disk Picker */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl studio-glass p-5 transition-colors ${
          dragging ? 'border-[#8B5CF6] bg-[#8B5CF6]/10' : 'border-dashed border-white/[0.14]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPT_VIDEO}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleSelectBrowserFile(f);
            e.target.value = '';
          }}
          className="hidden"
        />

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center text-[#C4B5FD] shrink-0">
              {probing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#F8FAFC] truncate">
                {sourceName || 'Kéo thả video vào đây hoặc chọn từ máy'}
              </p>
              <p className="text-xs text-[#94A3B8] tabular-nums">
                {probe
                  ? `${probe.width}×${probe.height} • ${probe.fps} fps • ${formatDuration(probe.duration)} • ${formatBytes(probe.size_bytes)}${probe.subtitle_streams.length ? ` • ${probe.subtitle_streams.length} phụ đề` : ''}`
                  : 'Hỗ trợ .mp4, .mkv, .mov, .avi, .webm, .wmv, .flv, .m4v, .3gp, .ts'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isDesktopApp && isLocalEngine && (
              <button
                type="button"
                onClick={() => void handlePickDiskFile()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#10B981]/15 text-[#6EE7B7] border border-[#10B981]/35 hover:bg-[#10B981]/25 transition-colors"
              >
                <HardDrive className="h-3.5 w-3.5" />
                <span>Chọn tệp lớn (0 RAM)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{sourceName ? 'Đổi video' : 'Chọn video'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tool Options */}
      <div className="rounded-2xl studio-glass p-5 space-y-4">
        {tab === 'convert' && (
          <>
            <div className="space-y-2">
              <label className="text-xs font-medium text-[#CBD5E1]">Định dạng đích</label>
              <div className="flex flex-wrap gap-1.5">
                {VIDEO_FORMATS.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setTargetFormat(fmt)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium uppercase border transition-colors ${
                      targetFormat === fmt
                        ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                        : 'bg-[#0F1219] text-[#94A3B8] border-white/[0.08] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-[#94A3B8]">Codec video</label>
                <select
                  value={vcodec}
                  onChange={(e) => setVcodec(e.target.value as VideoCodecChoice)}
                  className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="auto">Tự động (khuyến nghị)</option>
                  <option value="h264">H.264 (tương thích nhất)</option>
                  <option value="h265">H.265 / HEVC (nén tốt)</option>
                  <option value="vp9">VP9 (WebM)</option>
                  <option value="av1">AV1 (mới nhất)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[#94A3B8]">Độ phân giải</label>
                <select
                  value={resolutionHeight ?? ''}
                  onChange={(e) => setResolutionHeight(e.target.value ? Number(e.target.value) : null)}
                  className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC]"
                >
                  {RESOLUTIONS.map((r) => (
                    <option key={r.label} value={r.value ?? ''}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[#94A3B8]">Khung hình (FPS)</label>
                <select
                  value={fps ?? ''}
                  onChange={(e) => setFps(e.target.value ? Number(e.target.value) : null)}
                  className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="">Giữ nguyên</option>
                  <option value="24">24 FPS</option>
                  <option value="30">30 FPS</option>
                  <option value="60">60 FPS</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCompressMode('crf')}
                    className={`px-3 py-1 rounded-lg text-xs font-medium border ${
                      compressMode === 'crf'
                        ? 'bg-[#8B5CF6]/20 text-[#C4B5FD] border-[#8B5CF6]/40'
                        : 'bg-transparent text-[#94A3B8] border-white/[0.08]'
                    }`}
                  >
                    Theo chất lượng (CRF)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompressMode('target')}
                    className={`px-3 py-1 rounded-lg text-xs font-medium border ${
                      compressMode === 'target'
                        ? 'bg-[#8B5CF6]/20 text-[#C4B5FD] border-[#8B5CF6]/40'
                        : 'bg-transparent text-[#94A3B8] border-white/[0.08]'
                    }`}
                  >
                    Theo dung lượng mục tiêu (MB)
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={muteAudio}
                    onChange={(e) => setMuteAudio(e.target.checked)}
                    className="accent-[#8B5CF6]"
                  />
                  <span>Tắt âm thanh (Mute)</span>
                </label>
              </div>

              {compressMode === 'crf' ? (
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: 'CRF 18 (Rất đẹp)', v: 18 },
                    { label: 'CRF 23 (Cân bằng)', v: 23 },
                    { label: 'CRF 28 (Nhẹ)', v: 28 },
                    { label: 'CRF 32 (Siêu nhẹ)', v: 32 },
                  ].map((item) => (
                    <button
                      key={item.v}
                      type="button"
                      onClick={() => setCrf(item.v)}
                      className={`px-3 py-1.5 rounded-lg text-xs border ${
                        crf === item.v
                          ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                          : 'bg-[#0F1219] text-[#94A3B8] border-white/[0.08]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {TARGET_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setTargetMb(String(p.value))}
                      className={`px-3 py-1.5 rounded-lg text-xs border ${
                        Number(targetMb) === p.value
                          ? 'bg-[#10B981]/20 text-[#6EE7B7] border-[#10B981]/40'
                          : 'bg-[#0F1219] text-[#94A3B8] border-white/[0.08]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={targetMb}
                    onChange={(e) => setTargetMb(e.target.value)}
                    className="w-24 rounded-lg bg-[#0F1219] border border-white/[0.10] px-2.5 py-1.5 text-xs text-[#F8FAFC] tabular-nums"
                  />
                  <span className="text-xs text-[#94A3B8]">MB</span>
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'gif' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs text-[#94A3B8]">Định dạng ảnh động</label>
              <select
                value={gifFormat}
                onChange={(e) => setGifFormat(e.target.value as 'gif' | 'webp')}
                className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="gif">GIF (Palettegen chống vỡ màu)</option>
                <option value="webp">Animated WebP (nhẹ, 24-bit)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#94A3B8]">FPS</label>
              <select
                value={gifFps}
                onChange={(e) => setGifFps(Number(e.target.value))}
                className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                {[10, 12, 15, 24].map((v) => (
                  <option key={v} value={v}>
                    {v} FPS
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#94A3B8]">Chiều rộng</label>
              <select
                value={gifWidth}
                onChange={(e) => setGifWidth(Number(e.target.value))}
                className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                {[320, 480, 640, 720].map((v) => (
                  <option key={v} value={v}>
                    {v} px
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#94A3B8]">Bắt đầu (giây)</label>
              <input
                type="number"
                min="0"
                step="0.1"
                value={gifStart}
                onChange={(e) => setGifStart(e.target.value)}
                className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC] tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-[#94A3B8]">Kết thúc (giây, trống = hết)</label>
              <input
                type="number"
                min="0"
                step="0.1"
                value={gifEnd}
                onChange={(e) => setGifEnd(e.target.value)}
                className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC] tabular-nums"
              />
            </div>
            {gifFormat === 'webp' && (
              <div className="space-y-1.5">
                <label className="text-xs text-[#94A3B8]">Chất lượng WebP ({gifQuality}%)</label>
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={gifQuality}
                  onChange={(e) => setGifQuality(Number(e.target.value))}
                  className="w-full accent-[#8B5CF6]"
                />
              </div>
            )}
          </div>
        )}

        {tab === 'trim' && (
          <div className="space-y-4">
            {previewObjectUrl && (
              <div className="space-y-2">
                <video
                  ref={videoRef}
                  src={previewObjectUrl}
                  controls
                  className="w-full max-h-64 rounded-xl bg-black border border-white/[0.08]"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (videoRef.current) setTrimStart(videoRef.current.currentTime.toFixed(1));
                    }}
                    className="px-3 py-1 rounded-lg text-xs bg-white/[0.05] border border-white/[0.10] text-[#CBD5E1] hover:text-[#F8FAFC]"
                  >
                    Đặt làm điểm bắt đầu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (videoRef.current) setTrimEnd(videoRef.current.currentTime.toFixed(1));
                    }}
                    className="px-3 py-1 rounded-lg text-xs bg-white/[0.05] border border-white/[0.10] text-[#CBD5E1] hover:text-[#F8FAFC]"
                  >
                    Đặt làm điểm kết thúc
                  </button>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-[#94A3B8]">Bắt đầu (giây)</label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={trimStart}
                  onChange={(e) => setTrimStart(e.target.value)}
                  className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC] tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[#94A3B8]">Kết thúc (giây)</label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={trimEnd}
                  onChange={(e) => setTrimEnd(e.target.value)}
                  className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC] tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[#94A3B8]">Định dạng xuất</label>
                <select
                  value={trimFormat}
                  onChange={(e) => setTrimFormat(e.target.value as VideoFormatCode)}
                  className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC]"
                >
                  {VIDEO_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={fastCopy}
                onChange={(e) => setFastCopy(e.target.checked)}
                className="accent-[#8B5CF6]"
              />
              <span>Siêu tốc không mã hóa lại (-c copy)</span>
            </label>
          </div>
        )}

        {tab === 'subtitle' && (
          <div className="space-y-3">
            {probe && probe.subtitle_streams.length === 0 ? (
              <p className="text-xs text-[#FCD34D]">
                Video này không chứa track phụ đề nhúng nào.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-[#94A3B8]">Chọn track phụ đề</label>
                  <select
                    value={subIndex}
                    onChange={(e) => setSubIndex(Number(e.target.value))}
                    className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    {(probe?.subtitle_streams ?? []).map((s) => (
                      <option key={s.sub_index} value={s.sub_index}>
                        #{s.sub_index} • {s.language.toUpperCase()} {s.title ? `(${s.title})` : ''} [{s.codec}] {s.is_text ? '— Text' : '— Bitmap (không xuất text)'}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-[#94A3B8]">Định dạng xuất</label>
                  <select
                    value={subFormat}
                    onChange={(e) => setSubFormat(e.target.value as 'srt' | 'vtt' | 'ass')}
                    className="w-full rounded-lg bg-[#0F1219] border border-white/[0.10] px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value="srt">.SRT (phổ biến nhất)</option>
                    <option value="vtt">.VTT (WebVTT)</option>
                    <option value="ass">.ASS (SubStation Alpha)</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            disabled={processing || (!selectedFile && !selectedPath)}
            onClick={() => void handleRun()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white transition-colors"
          >
            {processing && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              {processing
                ? 'Đang xử lý…'
                : tab === 'convert'
                  ? 'Bắt đầu chuyển đổi'
                  : tab === 'gif'
                    ? `Xuất ${gifFormat.toUpperCase()}`
                    : tab === 'trim'
                      ? 'Cắt video'
                      : 'Trích xuất phụ đề'}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 p-3.5 flex items-start gap-2.5 text-xs text-[#FCA5A5]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="rounded-2xl bg-[#10B981]/[0.07] border border-[#10B981]/30 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="h-5 w-5 text-[#6EE7B7] shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F8FAFC] truncate">{result.filename}</p>
                <p className="text-xs text-[#94A3B8] tabular-nums">
                  {result.size_bytes ? formatBytes(result.size_bytes) : ''}
                  {result.output_path ? ` • Đã lưu: ${result.output_path}` : ''}
                </p>
              </div>
            </div>
            {result.download_url && (
              <a
                href={resolveApiUrl(result.download_url)}
                download={result.filename}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#10B981] hover:bg-[#059669] text-[#052e16] transition-colors shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải xuống</span>
              </a>
            )}
          </div>

          {tab === 'gif' && result.preview_url && (
            <img
              src={resolveApiUrl(result.preview_url)}
              alt={result.filename}
              className="max-h-64 rounded-xl border border-white/[0.10] mx-auto"
            />
          )}
          {(tab === 'convert' || tab === 'trim') && result.preview_url && (
            <video
              src={resolveApiUrl(result.preview_url)}
              controls
              className="w-full max-h-64 rounded-xl bg-black border border-white/[0.08]"
            />
          )}
        </div>
      )}
    </div>
  );
}
