'use client';

import { ArrowUp, Mic, Square, X } from 'lucide-react';
import type { VoiceInputController } from '@/hooks/useVoiceInput';

interface Props { voice: VoiceInputController }

const iconButton = 'inline-flex shrink-0 h-11 w-11 items-center justify-center rounded-full text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10 active:scale-[0.97] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-500 disabled:opacity-40 disabled:cursor-not-allowed';

export function VoiceInputButton({ voice }: Props) {
  return (
    <div className="relative shrink-0 pointer-events-auto">
      <button type="button" aria-label="Nhập bằng giọng nói" title="Nhập bằng giọng nói"
        disabled={voice.disabled} onClick={voice.open} className={iconButton}>
        <Mic size={19} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {voice.error && (
        <div role="alert" className="absolute z-50 bottom-[calc(100%+8px)] right-0 flex items-start gap-1.5 w-[min(260px,70vw)] p-2.5 rounded-xl border border-black/10 dark:border-white/15 bg-white dark:bg-[#303030] text-neutral-700 dark:text-neutral-100 text-xs leading-relaxed shadow-lg">
          <span className="flex-1">{voice.error}</span>
          <button type="button" aria-label="Đóng thông báo" onClick={voice.dismissError}
            className="shrink-0 -m-1 p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10"><X size={15} /></button>
        </div>
      )}
    </div>
  );
}

export function VoiceRecordingStrip({ voice }: Props) {
  if (voice.phase === 'permission') return (
    <section role="group" aria-label="Xin quyền micro" className="flex w-full min-w-0 items-center gap-2 p-1">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-100 dark:bg-neutral-800">
        <Mic size={18} className="text-neutral-700 dark:text-neutral-200" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1" role="status" aria-live="polite">
        <p className="text-[13px] font-medium text-neutral-800 dark:text-neutral-100">Đang xin quyền micro</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
          Hãy chọn Cho phép trong hộp thoại của trình duyệt. Chưa bắt đầu nhận dạng giọng nói.
        </p>
      </div>
      <button type="button" aria-label="Hủy xin quyền micro" onClick={voice.cancel} className={iconButton}><X size={18} aria-hidden="true" /></button>
    </section>
  );

  if (voice.phase === 'consent') return (
    <section role="group" aria-label="Quyền nhập bằng giọng nói" className="w-full min-w-0 space-y-2 p-1">
      <div className="flex items-start gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-100 dark:bg-neutral-800">
          <Mic size={18} className="text-neutral-700 dark:text-neutral-200" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-[13px] font-medium text-neutral-800 dark:text-neutral-100">Nhập bằng giọng nói</p>
          <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400 mt-0.5">
            Trình duyệt có thể gửi âm thanh đến dịch vụ nhận dạng giọng nói riêng khi bạn bắt đầu. AgriVision không lưu bản ghi âm; văn bản chỉ ở bản nháp cho tới khi bạn gửi.
          </p>
        </div>
        <button type="button" aria-label="Hủy nhập giọng nói" onClick={voice.cancel} className={iconButton}><X size={18} /></button>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={voice.cancel} className="min-h-11 min-w-16 px-3 rounded-full text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[13px]">Hủy</button>
        <button type="button" onClick={() => void voice.begin()} className="min-h-11 px-4 rounded-full bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 hover:bg-neutral-700 dark:hover:bg-white text-[13px] font-medium">Bắt đầu</button>
      </div>
    </section>
  );

  const stopping = voice.phase === 'stopping';
  const starting = voice.phase === 'starting';
  return (
    <section role="group" aria-label="Nhập giọng nói" className="w-full min-w-0">
      <div className="flex w-full items-center gap-1 min-w-0">
        <button type="button" aria-label="Hủy bản ghi" title="Hủy bản ghi" onClick={voice.cancel} className={iconButton}>
          <X size={22} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1" aria-hidden="true">
          <div className="grid items-center h-9 gap-[1.5px] overflow-hidden px-0.5" style={{ gridTemplateColumns: `repeat(${voice.meter.length}, minmax(0, 1fr))` }}>
            {voice.meter.map((level, i) => (
              <span key={i} className="min-w-0 h-7 rounded-full bg-neutral-500 dark:bg-neutral-300 motion-safe:transition-transform motion-safe:duration-75 ease-out"
                style={{ transform: `scaleY(${0.065 + level * 0.935})`, opacity: 0.35 + level * 0.65 }} />
            ))}
          </div>
        </div>
        <button type="button" aria-label="Dừng ghi và xem văn bản" title="Dừng ghi" onClick={voice.stop}
          disabled={stopping} className={iconButton}>
          <Square size={13} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button type="button" aria-label="Dùng văn bản nhận dạng" title="Dùng văn bản nhận dạng" onClick={voice.stop}
          disabled={stopping || starting} className="inline-flex shrink-0 h-10 w-10 items-center justify-center rounded-full bg-sky-500 text-white hover:bg-sky-600 active:scale-[0.97] transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">
          <ArrowUp size={20} strokeWidth={2.4} aria-hidden="true" />
        </button>
      </div>
      <p role="status" aria-live="polite" className="px-3 pt-0.5 pb-1 text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
        {starting ? 'Đang kết nối micro…' : stopping ? 'Đang hoàn tất văn bản…' : (
          voice.finalText || voice.interimText
            ? <><span className="text-neutral-700 dark:text-neutral-200">{voice.finalText}</span>{voice.finalText && voice.interimText ? ' ' : ''}<span className="italic">{voice.interimText}</span></>
            : 'Đang nghe…'
        )}
      </p>
    </section>
  );
}
