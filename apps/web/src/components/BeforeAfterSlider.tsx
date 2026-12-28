import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Cpu, Download, MoveHorizontal, X } from 'lucide-react';
import { formatBytes } from '../lib/engineClient';
import type { ImageStudioResult } from '../lib/imageStudioEngine';

interface BeforeAfterSliderProps {
  item: ImageStudioResult | null;
  onClose: () => void;
  onDownload: (item: ImageStudioResult) => void;
}

export function BeforeAfterSlider({ item, onClose, onDownload }: BeforeAfterSliderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(50);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    setPercent(50);
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const updateFromClientX = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const ratio = ((clientX - rect.left) / rect.width) * 100;
    setPercent(Math.min(100, Math.max(0, ratio)));
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const isRust = item.engine === 'rust-native';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Đóng so sánh ảnh"
        onClick={onClose}
        className="fixed inset-0 bg-[#0B0D12]/85 backdrop-blur-md"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`So sánh ảnh ${item.filename}`}
        className="relative z-10 w-full max-w-4xl rounded-2xl bg-[#141821] border border-white/[0.10] overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-white/[0.08]">
          <div className="min-w-0">
            <h2
              className="text-sm md:text-base font-semibold text-[#F8FAFC] truncate"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              So sánh Trước / Sau — {item.filename}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Comparison Viewport */}
        <div className="p-4 flex-1 min-h-0 flex flex-col gap-3 bg-[#0B0D12]/60">
          <div
            ref={containerRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative w-full h-[52vh] min-h-[260px] max-h-[540px] rounded-xl overflow-hidden border border-white/[0.08] bg-[#0F1219] select-none touch-none cursor-ew-resize"
          >
            {/* After image (bottom layer) */}
            <img
              src={item.url}
              alt={`Đã xử lý: ${item.filename}`}
              draggable={false}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
            />

            {/* Before image (top layer clipped) */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}
            >
              <img
                src={item.originalUrl}
                alt={`Ảnh gốc: ${item.filename}`}
                draggable={false}
                className="w-full h-full object-contain"
              />
            </div>

            {/* Labels */}
            <span className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#0B0D12]/80 text-[#F8FAFC] border border-white/[0.12] backdrop-blur-sm">
              Gốc (Trước)
            </span>
            <span className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#0B0D12]/80 text-[#6EE7B7] border border-[#10B981]/30 backdrop-blur-sm">
              Đã xử lý (Sau)
            </span>

            {/* Vertical Divider & Handle */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-[#8B5CF6]"
              style={{ left: `${percent}%`, transform: 'translateX(-1px)' }}
            >
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-[#8B5CF6] border-2 border-[#F8FAFC] text-white flex items-center justify-center shadow-[0_4px_16px_rgba(11,13,18,0.6)]">
                <MoveHorizontal className="h-4 w-4" />
              </div>
            </div>
          </div>

          {/* Keyboard-accessible range slider */}
          <div className="flex items-center gap-3 px-1">
            <span className="text-[11px] text-[#94A3B8] shrink-0">Trước</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(percent)}
              onChange={(e) => setPercent(Number(e.target.value))}
              aria-label="Kéo để so sánh ảnh trước và sau"
              className="w-full accent-[#8B5CF6] cursor-pointer"
            />
            <span className="text-[11px] text-[#94A3B8] shrink-0">Sau</span>
          </div>
        </div>

        {/* Footer stats */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-white/[0.08] bg-[#141821]">
          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <span className="text-[#CBD5E1]">
              {item.width}×{item.height}px
            </span>
            <span className="text-[#94A3B8]">
              {formatBytes(item.originalSize)} →{' '}
              <span className="text-[#F8FAFC] font-medium">{formatBytes(item.outputSize)}</span>
            </span>
            {item.savedPercent > 0 ? (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#10B981]/12 text-[#6EE7B7] border border-[#10B981]/25">
                -{item.savedPercent}%
              </span>
            ) : item.savedPercent < 0 ? (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F59E0B]/12 text-[#FCD34D] border border-[#F59E0B]/25">
                +{Math.abs(item.savedPercent)}%
              </span>
            ) : null}
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                isRust
                  ? 'bg-[#8B5CF6]/15 text-[#DDD6FE] border-[#8B5CF6]/30'
                  : 'bg-white/[0.05] text-[#CBD5E1] border-white/[0.10]'
              }`}
            >
              {isRust && <Cpu className="h-3 w-3" />}
              <span>{isRust ? 'Rust Native' : 'Browser Local'}</span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => onDownload(item)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Tải xuống</span>
          </button>
        </div>
      </div>
    </div>
  );
}
