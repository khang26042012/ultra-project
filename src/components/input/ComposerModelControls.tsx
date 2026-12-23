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
  const edge = 20;
  // Keep knob centers one thumb radius in from each rounded end at any screen width.
  const stop = (n: number) => {
    const fraction = n / max;
    return `calc(${fraction * 100}% + ${edge * (1 - 2 * fraction)}px)`;
  };

  const selectIndex = (n: number) => {
    const item = variants[Math.max(0, Math.min(max, n))];
    if (item && item.id !== value) onChange(item.id);
  };
  const selectPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width > edge * 2) {
      selectIndex(Math.round(((event.clientX - rect.left - edge) / (rect.width - edge * 2)) * max));
    }
  };

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-testid="composer-effort-panel"
      className="absolute inset-x-0 bottom-full z-40 mb-2 rounded-[22px] border border-neutral-200 bg-white px-3 pb-2.5 pt-1.5 text-neutral-900 shadow-[0_10px_28px_rgba(0,0,0,0.10)] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-150 dark:border-neutral-700 dark:bg-[#212121] dark:text-neutral-100 dark:shadow-[0_10px_28px_rgba(0,0,0,0.36)]"
    >
      <div className="mb-0.5 flex min-w-0 items-center justify-between gap-1">
        <button
          type="button"
          onPointerDown={preserveInputFocus}
          onClick={onOpenModels}
          aria-haspopup="dialog"
          aria-label="Chọn mô hình AI"
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 text-left text-[13px] hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-500 dark:hover:bg-white/10"
        >
          <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
          <span className="truncate font-semibold">{family.name}</span>
          {max > 0 && <span className="shrink-0 font-medium text-neutral-500 dark:text-neutral-400">{REASONING_LABELS[variant.effort]}</span>}
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-neutral-500 dark:text-neutral-400" />
        </button>
        {max > 0 && <button
          type="button"
          onPointerDown={preserveInputFocus}
          onClick={() => onChange(chatModelForFamily(family, family.defaultEffort))}
          title="Đặt lại mức suy nghĩ mặc định"
          aria-label="Đặt lại mức suy nghĩ mặc định"
          className="grid size-11 shrink-0 place-items-center rounded-full text-neutral-600 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-500 dark:text-neutral-300 dark:hover:bg-white/10"
        >
          <RotateCcw aria-hidden="true" className="size-4" strokeWidth={1.7} />
        </button>}
      </div>
      {max > 0 ? (
        <>
          <span id={titleId} className="sr-only">Mức suy nghĩ</span>
          <div
            role="slider"
            tabIndex={0}
            aria-labelledby={titleId}
            aria-valuemin={0}
            aria-valuemax={max}
            aria-valuenow={index}
            aria-valuetext={REASONING_LABELS[variant.effort]}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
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
            className="group relative h-11 w-full touch-none cursor-pointer select-none rounded-full border border-neutral-200 bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-neutral-600 dark:border-neutral-600 dark:bg-[#303030] dark:focus-visible:outline-neutral-300"
          >
            <span aria-hidden="true" className="pointer-events-none absolute inset-1 rounded-full bg-neutral-200 dark:bg-neutral-700" />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-1 left-1 rounded-full bg-neutral-900 motion-safe:transition-[width] motion-safe:duration-150 dark:bg-neutral-100"
              style={{ width: index === max ? 'calc(100% - 8px)' : `calc(${stop(index)} + 5px)` }}
            />
            {variants.map((item, n) => n !== index && (
              <span
                aria-hidden="true"
                key={item.id}
                className={`pointer-events-none absolute top-1/2 size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full ${n < index ? 'bg-white/38 dark:bg-black/38' : 'bg-neutral-500 dark:bg-neutral-400'}`}
                style={{ left: stop(n) }}
              />
            ))}
            <span aria-hidden="true"
              className="pointer-events-none absolute top-1/2 size-[27px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.35)] motion-safe:transition-[left] motion-safe:duration-150 dark:bg-neutral-950 dark:shadow-[0_1px_4px_rgba(0,0,0,0.45)]"
              style={{ left: stop(index) }}
            />
          </div>
          <div aria-hidden="true" className="relative mt-1 h-4 leading-4 text-[11px]">
            {variants.map((item, n) => (
              <span key={item.id} style={{ left: stop(n) }} className={`absolute -translate-x-1/2 whitespace-nowrap ${n === index ? 'font-semibold text-neutral-950 dark:text-white' : 'text-neutral-600 dark:text-neutral-400'}`}>
                {REASONING_LABELS[item.effort]}
              </span>
            ))}
          </div>
        </>
      ) : (
        <p id={titleId} className="px-2 pb-1 text-xs text-neutral-600 dark:text-neutral-400">Mô hình này không có mức suy nghĩ riêng để chọn.</p>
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
