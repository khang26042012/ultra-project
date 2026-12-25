'use client';

import React, { useState, useRef, useEffect, useId, useLayoutEffect } from 'react';
import { useChat } from '@/context/ChatContext';
import { Plus, ArrowUp, X, Image as ImageIcon, Camera, Scan, Smartphone, Square, ChevronDown } from 'lucide-react';
import CameraCaptureModal from '@/components/camera/CameraCaptureModal';
import { getChatModelSelection, REASONING_LABELS } from '@/lib/chatModels';
import type { ChatModelId } from '@/lib/chatModels';
import { ComposerEffortPanel, ComposerModelPicker } from './ComposerModelControls';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import { VoiceInputButton, VoiceRecordingStrip } from './VoiceInput';

// Client-side image compressor: scales max dimension to 1400px and outputs clean JPEG base64
const compressImage = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const maxDim = 1400;

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const base64 = canvas.toDataURL('image/jpeg', 0.88);
          // Free canvas backing store memory on mobile
          ctx.clearRect(0, 0, width, height);
          canvas.width = 0;
          canvas.height = 0;
          resolve(base64);
        } else {
          resolve(e.target?.result as string);
        }
      };
      img.onerror = () => reject(new Error('Không thể tải tệp hình ảnh'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Không thể đọc tệp hình ảnh'));
    reader.readAsDataURL(file);
  });
};

const roundControl = 'pointer-events-auto grid size-10 shrink-0 place-items-center rounded-full text-neutral-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-500 hover:bg-black/5 disabled:opacity-45 dark:text-neutral-300 dark:hover:bg-white/10';
const attachOption = 'group flex w-full cursor-pointer items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-black/5 focus-visible:bg-black/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-neutral-500 dark:hover:bg-white/10 dark:focus-visible:bg-white/10 dark:focus-visible:outline-neutral-400';
const attachOptionIcon = 'flex size-8 shrink-0 items-center justify-center rounded-lg border border-black/10 bg-neutral-100 text-neutral-900 transition-colors group-hover:bg-neutral-200 group-focus-visible:bg-neutral-200 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-100 dark:group-hover:bg-neutral-700 dark:group-focus-visible:bg-neutral-700';
const attachOptionBadge = 'rounded-full bg-neutral-100 px-1.5 py-0.5 text-[9px] font-bold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200';

export default function FloatingInputIsland() {
  const { sendMessage, stopStreaming, selectedModel, setSelectedModel, isStreaming, isHydrated } = useChat();
  const [input, setInput] = useState('');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isAttachMenuOpen, setIsAttachMenuOpen] = useState(false);
  const [isEffortPanelOpen, setIsEffortPanelOpen] = useState(false);
  const [isModelPickerOpen, setIsModelPickerOpen] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);

  const islandRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);
  const plusBtnRef = useRef<HTMLButtonElement>(null);
  const modelBtnRef = useRef<HTMLButtonElement>(null);
  const focusFrameRef = useRef<number | null>(null);
  const restoreInputOnPickerClose = useRef(false);
  const attachmentRevisionRef = useRef(0);

  const attachMenuId = useId();
  const effortPanelId = useId();
  const safetyNoticeId = useId();
  const { family, variant } = getChatModelSelection(selectedModel);
  const effortLabel = family.variants.length > 1 ? REASONING_LABELS[variant.effort] : null;
  const hasDraft = input.length > 0;
  const voice = useVoiceInput({
    value: input,
    onChange: setInput,
    disabled: isStreaming || isCompressing || isCameraOpen || isModelPickerOpen,
    onActiveChange: (active) => {
      if (active) {
        setIsAttachMenuOpen(false);
        setIsEffortPanelOpen(false);
      }
    },
    onDraftReady: () => window.requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true })),
  });
  const expanded = hasFocus || hasDraft || selectedImage !== null || isCompressing
    || isAttachMenuOpen || isEffortPanelOpen || isModelPickerOpen || voice.active;
  const canSend = (input.trim().length > 0 || selectedImage !== null) && isHydrated && !isStreaming && !isCompressing && !voice.active;

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const resize = () => {
      textarea.style.height = 'auto';
      textarea.style.height = Math.min(Math.max(40, textarea.scrollHeight), 180) + 'px';
    };
    resize();
    let width = textarea.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const nextWidth = textarea.getBoundingClientRect().width;
      if (Math.abs(nextWidth - width) > 0.5) {
        width = nextWidth;
        resize();
      }
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [input, expanded, voice.active]);

  useEffect(() => {
    return () => {
      if (focusFrameRef.current !== null) window.cancelAnimationFrame(focusFrameRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isAttachMenuOpen && !isEffortPanelOpen) return;
    const onPointer = (event: PointerEvent) => {
      const island = islandRef.current;
      // The event path keeps the original island even if a slider pick
      // synchronously replaces a decorative node before this listener runs.
      if (isModelPickerOpen || !island || event.composedPath().includes(island) ||
        (event.target instanceof Node && island.contains(event.target))) return;
      setIsAttachMenuOpen(false);
      setIsEffortPanelOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isModelPickerOpen) return;
      if (isAttachMenuOpen) {
        setIsAttachMenuOpen(false);
        plusBtnRef.current?.focus({ preventScroll: true });
      }
      if (isEffortPanelOpen) {
        setIsEffortPanelOpen(false);
        if (document.activeElement !== textareaRef.current) modelBtnRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [isAttachMenuOpen, isEffortPanelOpen, isModelPickerOpen]);

  const handleFocus = () => {
    if (focusFrameRef.current !== null) window.cancelAnimationFrame(focusFrameRef.current);
    focusFrameRef.current = null;
    setHasFocus(true);
  };

  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    if (focusFrameRef.current !== null) window.cancelAnimationFrame(focusFrameRef.current);
    focusFrameRef.current = window.requestAnimationFrame(() => {
      focusFrameRef.current = null;
      if (!islandRef.current?.contains(document.activeElement)) setHasFocus(false);
    });
  };

  const preserveInputFocus = (event: React.PointerEvent<HTMLElement>) => {
    if (document.activeElement === textareaRef.current) event.preventDefault();
  };

  const openModels = () => {
    restoreInputOnPickerClose.current = document.activeElement === textareaRef.current;
    textareaRef.current?.blur();
    setIsModelPickerOpen(true);
  };

  const closeModels = (selection?: ChatModelId) => {
    if (selection) setSelectedModel(selection);
    setIsModelPickerOpen(false);
    if (restoreInputOnPickerClose.current) {
      textareaRef.current?.focus({ preventScroll: true });
    } else {
      modelBtnRef.current?.focus({ preventScroll: true });
    }
    restoreInputOnPickerClose.current = false;
  };

  const handleSubmit = () => {
    if (!canSend) return;
    sendMessage(input, selectedImage || undefined);
    setInput('');
    setSelectedImage(null);
    setIsAttachMenuOpen(false);
    setIsEffortPanelOpen(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (nativeCameraInputRef.current) nativeCameraInputRef.current.value = '';
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      handleSubmit();
    }
  };

  const handleFileClick = () => fileInputRef.current?.click();
  const handleNativeCameraClick = () => nativeCameraInputRef.current?.click();

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    event.currentTarget.value = '';
    const revision = ++attachmentRevisionRef.current;
    setIsCompressing(true);
    try {
      const nextImage = await compressImage(file);
      if (attachmentRevisionRef.current === revision) setSelectedImage(nextImage);
    } catch (err) {
      console.error('Lỗi nén ảnh:', err);
    } finally {
      if (attachmentRevisionRef.current === revision) setIsCompressing(false);
    }
  };

  const handleCameraCapture = (base64Image: string) => {
    attachmentRevisionRef.current++;
    setIsCompressing(false);
    setSelectedImage(base64Image);
    window.requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  };

  const handleRemoveImage = () => {
    attachmentRevisionRef.current++;
    setIsCompressing(false);
    setSelectedImage(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (nativeCameraInputRef.current) nativeCameraInputRef.current.value = '';
    textareaRef.current?.focus({ preventScroll: true });
  };

  return (
    <div data-testid="composer-dock" className="mx-auto w-full max-w-3xl px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] group-data-[keyboard-open=true]/chat:pb-1.5 sm:px-4">
      <div
        ref={islandRef}
        onFocusCapture={handleFocus}
        onBlurCapture={handleBlur}
        data-testid="chat-composer"
        data-expanded={expanded}
        className={`relative border border-black/10 bg-white px-2 py-1.5 shadow-[0_2px_12px_rgba(0,0,0,0.08)] transition-[border-radius,border-color] duration-200 ease-out focus-within:border-black/20 motion-reduce:transition-none dark:border-white/10 dark:bg-[#212121] dark:shadow-none dark:focus-within:border-white/20 ${expanded ? 'rounded-[24px]' : 'rounded-[28px]'}`}
      >
        <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
        <input ref={nativeCameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleFileChange} className="hidden" />

        {voice.active ? (
          <VoiceRecordingStrip voice={voice} />
        ) : (
          <>
        <div className={`transition-[padding-bottom] duration-200 ease-out motion-reduce:transition-none ${expanded ? 'pb-11' : 'pb-0'}`}>
          {selectedImage && (
            <div data-testid="composer-image-preview" className="mb-2 ml-1 mt-1 flex min-w-0">
              <div className="relative isolate aspect-square w-[84px] max-w-full overflow-hidden rounded-[13px] bg-black/5 sm:w-[92px] dark:bg-white/5">
                <img src={selectedImage} alt="Ảnh đính kèm cây trồng" className="block h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  aria-label="Gỡ ảnh đính kèm"
                  title="Gỡ ảnh đính kèm"
                  className="group absolute top-0 right-0 flex size-11 items-start justify-end rounded-lg p-1.5 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-white"
                >
                  <span aria-hidden="true" className="grid size-[22px] shrink-0 place-items-center rounded-full bg-black/85 text-white transition-colors group-hover:bg-black">
                    <X className="size-3.5" strokeWidth={2} />
                  </span>
                </button>
              </div>
            </div>
          )}
          <textarea
            ref={textareaRef}
            value={input}
            aria-label="Nhập tin nhắn"
            aria-describedby={safetyNoticeId}
            data-composer-text-entry
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={selectedImage ? 'Mô tả thêm triệu chứng…' : 'Nhập tin nhắn…'}
            rows={1}
            className={`block min-h-10 w-full max-h-[min(180px,32dvh)] resize-none overflow-y-auto bg-transparent py-2 text-[16px] leading-6 text-neutral-950 outline-none transition-[padding] duration-200 ease-out placeholder:text-neutral-500 motion-reduce:transition-none dark:text-neutral-100 dark:placeholder:text-neutral-400 ${expanded ? 'px-2' : 'px-[46px]'}`}
          />
        </div>

        {isEffortPanelOpen && (
          <ComposerEffortPanel
            id={effortPanelId}
            value={selectedModel}
            onChange={setSelectedModel}
            onOpenModels={openModels}
            preserveInputFocus={preserveInputFocus}
          />
        )}

        <div className="pointer-events-none absolute inset-x-2 bottom-1.5 flex h-10 min-w-0 items-center justify-between gap-1">
          <div className="relative flex min-w-0 flex-1 items-center gap-0.5 sm:gap-1.5">
            {isAttachMenuOpen && (
              <div
                id={attachMenuId}
                className="pointer-events-auto absolute bottom-11 left-0 z-50 w-[min(18rem,calc(100vw_-_3.5rem))] p-1.5 bg-[#ffffff] dark:bg-[#1f1f1f] border border-black/10 dark:border-white/10 rounded-2xl shadow-xl backdrop-blur-lg motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-150"
              >
                <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                  Tùy chọn tải ảnh chẩn đoán
                </div>

                {/* Option 1: Chụp ảnh trực tiếp từ Camera trình duyệt với khung ngắm HUD */}
                <button
                  type="button"
                  onClick={() => {
                    setIsAttachMenuOpen(false);
                    setIsCameraOpen(true);
                  }}
                  className={attachOption}
                >
                  <div className={attachOptionIcon}>
                    <Scan aria-hidden="true" className="size-4" />
                  </div>
                  <div className="flex-1">
                    <div className="text-xs font-semibold text-[#0d0d0d] dark:text-[#ececec] flex items-center justify-between">
                      <span>Camera nâng cao</span>
                      <span className={attachOptionBadge}>
                        Xem trực tiếp
                      </span>
                    </div>
                    <div className="text-[10px] text-[#5d5d5d] dark:text-[#8e8e8e]">
                      Canh khung, chụp và xem lại ảnh
                    </div>
                  </div>
                </button>

                {/* Option 2: Chụp nhanh bằng máy ảnh thiết bị (Native Camera) */}
                <button
                  type="button"
                  onClick={() => {
                    setIsAttachMenuOpen(false);
                    handleNativeCameraClick();
                  }}
                  className={attachOption}
                >
                  <div className={attachOptionIcon}>
                    <Smartphone aria-hidden="true" className="size-4" />
                  </div>
                  <div className="flex-1">
                    <div className="text-xs font-semibold text-[#0d0d0d] dark:text-[#ececec] flex items-center justify-between">
                      <span>Máy ảnh điện thoại</span>
                      <span className={attachOptionBadge}>
                        Nhanh 1-chạm
                      </span>
                    </div>
                    <div className="text-[10px] text-[#5d5d5d] dark:text-[#8e8e8e]">
                      Chụp bằng app máy ảnh gốc, không lo quyền Web
                    </div>
                  </div>
                </button>

                {/* Option 3: Chọn từ thư viện thiết bị */}
                <button
                  type="button"
                  onClick={() => {
                    setIsAttachMenuOpen(false);
                    handleFileClick();
                  }}
                  className={attachOption}
                >
                  <div className={attachOptionIcon}>
                    <ImageIcon aria-hidden="true" className="size-4" />
                  </div>
                  <div className="flex-1">
                    <div className="text-xs font-semibold text-[#0d0d0d] dark:text-[#ececec]">
                      Tải ảnh từ thư viện
                    </div>
                    <div className="text-[10px] text-[#5d5d5d] dark:text-[#8e8e8e]">
                      Chọn ảnh có sẵn trong máy
                    </div>
                  </div>
                </button>
              </div>
            )}


            <button
              ref={plusBtnRef}
              type="button"
              onClick={() => {
                setIsEffortPanelOpen(false);
                setIsAttachMenuOpen(!isAttachMenuOpen);
              }}
              disabled={isCompressing || isStreaming}
              title="Đính kèm ảnh hoặc mở máy ảnh"
              aria-expanded={isAttachMenuOpen}
              aria-controls={isAttachMenuOpen ? attachMenuId : undefined}
              className={`${roundControl} ${isAttachMenuOpen ? 'bg-neutral-100 dark:bg-white/10' : ''}`}
            >
              <Plus aria-hidden="true" className={`size-[18px] transition-transform motion-reduce:transition-none ${isAttachMenuOpen ? 'rotate-45' : ''}`} strokeWidth={1.6} />
            </button>
            {expanded && !isCompressing && (
              <button
                ref={modelBtnRef}
                type="button"
                data-testid="composer-model-trigger"
                aria-label={effortLabel ? `Mô hình ${family.name}, mức suy nghĩ ${effortLabel}` : `Mô hình ${family.name}`}
                aria-expanded={isEffortPanelOpen}
                aria-controls={isEffortPanelOpen ? effortPanelId : undefined}
                onPointerDown={preserveInputFocus}
                onClick={() => {
                  setIsAttachMenuOpen(false);
                  setIsEffortPanelOpen(!isEffortPanelOpen);
                }}
                className="pointer-events-auto flex min-h-9 min-w-0 items-center gap-1 rounded-full px-2 text-left text-[12px] text-neutral-900 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-neutral-500 dark:text-neutral-100 dark:hover:bg-white/10"
              >
                <span className="truncate font-medium">{family.name}</span>
                {effortLabel && <span className="shrink-0 text-neutral-500 dark:text-neutral-400">{effortLabel}</span>}
                <ChevronDown aria-hidden="true" className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${isEffortPanelOpen ? 'rotate-180' : ''}`} />
              </button>
            )}
            {isCompressing && <span role="status" className="truncate pr-1 text-xs text-neutral-500 dark:text-neutral-400">Đang xử lý ảnh…</span>}
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
            {!isStreaming && expanded && (
              <button
                type="button"
                onClick={() => setIsCameraOpen(true)}
                disabled={isCompressing}
                title="Mở camera nâng cao"
                className={roundControl}
              >
                <Camera aria-hidden="true" className="size-[18px]" strokeWidth={1.6} />
              </button>
            )}
            {!isStreaming && <VoiceInputButton voice={voice} />}
            {isStreaming ? (
              <button type="button" title="Dừng phản hồi" onClick={stopStreaming}
                className="pointer-events-auto grid size-9 shrink-0 place-items-center rounded-full bg-neutral-950 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-500 dark:bg-white dark:text-neutral-950">
                <Square aria-hidden="true" className="size-3 fill-current" />
              </button>
            ) : expanded && (hasDraft || selectedImage) ? (
              <button type="button" onPointerDown={preserveInputFocus} onClick={handleSubmit} disabled={!canSend} title={isHydrated ? "Gửi câu hỏi" : "Đang tải lịch sử trò chuyện…"}
                className="pointer-events-auto grid size-9 shrink-0 place-items-center rounded-full bg-neutral-950 text-white transition-opacity enabled:hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-500 disabled:opacity-35 dark:bg-white dark:text-neutral-950">
                <ArrowUp aria-hidden="true" className="size-[18px]" strokeWidth={1.65} />
              </button>
            ) : null}
          </div>
        </div>
          </>
        )}
      </div>

      {isModelPickerOpen && <ComposerModelPicker value={selectedModel} onDone={closeModels} onDismiss={() => closeModels()} />}

      {/* High-Resolution Camera Capture Modal */}
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={handleCameraCapture}
        onSwitchToUpload={handleFileClick}
      />


      <p id={safetyNoticeId} data-testid="composer-safety-notice" className="mt-2 text-center text-[11px] text-neutral-500 select-none group-data-[keyboard-open=true]/chat:sr-only dark:text-neutral-400">
        AgriVision hỗ trợ chẩn đoán tham khảo chuẩn VietGAP. Hãy gửi mẫu đến cán bộ BVTV địa phương khi cần khẳng định.
      </p>
    </div>
  );
}
