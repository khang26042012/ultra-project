'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  CHAT_MODEL_FAMILIES,
  REASONING_LABELS,
  chatModelForFamily,
  getChatModelSelection,
} from '@/lib/chatModels';
import type { ChatModelFamily, ChatModelId } from '@/lib/chatModels';

interface EffortPanelProps {
  id: string;
  value: string;
  onChange: (model: ChatModelId) => void;
  onOpenModels: () => void;
  preserveInputFocus: (event: PointerEvent<HTMLElement>) => void;
}

export function ComposerEffortPanel({ id, value, onChange, onOpenModels, preserveInputFocus }: EffortPanelProps) {
  const { family, variant } = getChatModelSelection(value);
  const variants = family.variants;
  const index = Math.max(0, variants.findIndex((item) => item.id === variant.id));
  const max = variants.length - 1;
  const titleId = useId();
  const variantName = max > 0 ? REASONING_LABELS[variant.effort] : null;
  const stops = variants.map((_, n) => max ? 7 + (n / max) * 86 : 50);
  const selectIndex = (n: number) => {
    const item = variants[Math.max(0, Math.min(max, n))];
    if (item && item.id !== value) onChange(item.id);
  };
  const selectPointer = (event: PointerEvent<HTMLDivElement>) => {
    const width = event.currentTarget.getBoundingClientRect();
    if (width.width > 0) selectIndex(Math.round(((event.clientX - width.left - width.width * 0.07) / (width.width * 0.86)) * max));
  };

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-testid="composer-effort-panel"
      className="absolute inset-x-0 bottom-full z-40 mb-2.5 rounded-2xl border border-neutral-200 bg-white p-3 text-neutral-900 shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-150 dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-100"
    >
      <div className="flex min-w-0 items-center gap-2">
        <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
        <button
          type="button"
          onPointerDown={preserveInputFocus}
          onClick={onOpenModels}
          aria-haspopup="dialog"
          aria-label="Chọn mô hình AI"
          className="flex min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-1.5 text-[13px] font-medium hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-500 dark:hover:bg-white/10"
        >
          <span className="truncate">{family.name}</span>
          {variantName && <span className="shrink-0 text-neutral-500 dark:text-neutral-400">{variantName}</span>}
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
        </button>
        {max > 0 && <button
          type="button"
          onPointerDown={preserveInputFocus}
          onClick={() => onChange(chatModelForFamily(family, family.defaultEffort))}
          title="Đặt lại mức suy nghĩ mặc định"
          aria-label="Đặt lại mức suy nghĩ mặc định"
          className="grid size-9 shrink-0 place-items-center rounded-full text-neutral-600 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-500 dark:text-neutral-300 dark:hover:bg-white/10"
        >
          <RotateCcw aria-hidden="true" className="size-4" />
        </button>}
      </div>
      {max > 0 ? (
        <>
          <div id={titleId} className="mt-1 text-[11px] font-medium text-neutral-600 dark:text-neutral-300">Mức suy nghĩ</div>
          <div
            role="slider"
            tabIndex={0}
            aria-labelledby={titleId}
            aria-valuemin={0}
            aria-valuemax={max}
            aria-valuenow={index}
            aria-valuetext={REASONING_LABELS[variant.effort]}
            onPointerDown={(event) => {
              preserveInputFocus(event);
              event.currentTarget.setPointerCapture(event.pointerId);
              selectPointer(event);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) selectPointer(event);
            }}
            onPointerUp={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                selectPointer(event);
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }}
            onKeyDown={(event) => {
              let next: number;
              switch (event.key) {
                case 'ArrowLeft': case 'ArrowDown': next = index - 1; break;
                case 'ArrowRight': case 'ArrowUp': next = index + 1; break;
                case 'Home': next = 0; break;
                case 'End': next = max; break;
                default: return;
              }
              event.preventDefault();
              selectIndex(next);
            }}
            className="relative flex h-11 touch-none cursor-pointer items-center rounded-full px-0.5 outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
          >
            <div aria-hidden="true" className="relative h-7 w-full rounded-full bg-neutral-100 dark:bg-neutral-800">
              <span className="absolute inset-y-0 left-0 rounded-full bg-emerald-700 transition-[width] duration-150 motion-reduce:transition-none dark:bg-emerald-600" style={{ width: `${stops[index]}%` }} />
              {stops.map((stop, n) => (
                <span
                  key={variants[n].id}
                  className={n === index
                    ? 'absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-emerald-700/30 bg-white shadow-xs transition-[left] duration-150 motion-reduce:transition-none'
                    : `absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${n < index ? 'bg-white/65' : 'bg-neutral-400 dark:bg-neutral-500'}`}
                  style={{ left: `${stop}%` }}
                />
              ))}
            </div>
          </div>
          <div aria-hidden="true" className="flex justify-between px-2 text-[11px] text-neutral-600 dark:text-neutral-400">
            <span>{REASONING_LABELS[variants[0].effort]}</span>
            <span>{REASONING_LABELS[variants[max].effort]}</span>
          </div>
        </>
      ) : (
        <p id={titleId} className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">Mô hình này không có mức suy nghĩ riêng để chọn.</p>
      )}
    </section>
  );
}

interface PickerProps {
  value: string;
  onDone: (model: ChatModelId) => void;
  onDismiss: () => void;
}

export function ComposerModelPicker({ value, onDone, onDismiss }: PickerProps) {
  const { family, variant } = getChatModelSelection(value);
  const [chosen, setChosen] = useState<ChatModelFamily>(family);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  const dismiss = () => {
    ref.current?.close();
    onDismiss();
  };
  const handleBackdrop = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target !== event.currentTarget) return;
    const r = event.currentTarget.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dismiss();
  };

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-testid="composer-model-picker"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClick={handleBackdrop}
      className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-[24px] border border-neutral-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-neutral-900 shadow-xl backdrop:bg-black/45 motion-safe:open:animate-in motion-safe:open:fade-in motion-safe:open:slide-in-from-bottom-3 motion-safe:open:duration-200 sm:inset-0 sm:m-auto sm:max-w-sm sm:rounded-[24px] dark:border-neutral-700 dark:bg-[#242424] dark:text-neutral-100"
    >
      <h2 id={titleId} className="text-center text-sm font-semibold">Chọn mô hình</h2>
      <div className="my-3 max-h-[57dvh] space-y-3 overflow-y-auto overscroll-contain">
        {(['primary', 'flash'] as const).map((group) => {
          const label = group === 'primary' ? 'Mô hình chính' : 'Flash';
          return (
            <div key={group} role="group" aria-label={label} className="space-y-0.5">
              <p className="px-3 pt-1 pb-0.5 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">{label}</p>
              {CHAT_MODEL_FAMILIES.filter((option) => option.group === group).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={chosen.id === option.id}
                  onClick={() => setChosen(option)}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-sm hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-neutral-500 aria-pressed:bg-neutral-100 dark:hover:bg-white/10 dark:aria-pressed:bg-white/10"
                >
                  <span>{option.name}</span>
                  {chosen.id === option.id && <Check aria-hidden="true" className="size-4 shrink-0" />}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        onClick={() => {
          ref.current?.close();
          onDone(chatModelForFamily(chosen, variant.effort));
        }}
        className="min-h-11 w-full rounded-full bg-neutral-950 px-4 text-sm font-semibold text-white hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-500 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
      >
        Xong
      </button>
    </dialog>,
    document.body
  );
}
