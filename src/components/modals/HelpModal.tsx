'use client';

import React, { useEffect, useRef, type ReactNode } from 'react';
import { useChat } from '@/context/ChatContext';
import { ArrowUpRight, BookOpen, Camera, ClipboardList, Info, Phone, Sprout, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const controlFocus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-800 dark:focus-visible:outline-neutral-200';
const detailedText = 'text-[13px] leading-[1.65] text-neutral-600 dark:text-neutral-300';

function GuideSection({ number, icon: Icon, title, children }: {
  number: string;
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-neutral-200 py-5 first:border-t-0 dark:border-neutral-800 sm:py-6">
      <header className="mb-3 flex items-center gap-2.5">
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
          <Icon className="size-[17px]" strokeWidth={1.65} />
        </span>
        <h3 className="min-w-0 flex-1 text-[15px] font-semibold leading-snug tracking-tight sm:text-base">{title}</h3>
        <span aria-hidden="true" className="text-xs font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{number}</span>
      </header>
      {children}
    </section>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="relative pl-4 before:absolute before:left-0 before:top-[0.55rem] before:size-[5px] before:rounded-full before:bg-neutral-400 dark:before:bg-neutral-500">
      <span className="font-medium text-neutral-900 dark:text-neutral-100">{label}.</span> {children}
    </li>
  );
}

export default function HelpModal() {
  const { isHelpOpen, setIsHelpOpen } = useChat();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isHelpOpen || !dialog) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!dialog.open) dialog.showModal();
    closeRef.current?.focus({ preventScroll: true });

    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [isHelpOpen]);

  if (!isHelpOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="help-modal-title"
      aria-describedby="help-modal-description"
      onCancel={(event) => {
        event.preventDefault();
        setIsHelpOpen(false);
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
          setIsHelpOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex="0"]')];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_1.5rem)] w-[calc(100%_-_1rem)] max-w-[620px] overflow-hidden rounded-[22px] border border-neutral-200 bg-white p-0 text-neutral-950 shadow-2xl backdrop:bg-black/55 dark:border-neutral-800 dark:bg-[#1b1b1b] dark:text-neutral-50 sm:max-h-[min(85dvh,780px)]"
    >
      <div className="flex max-h-[inherit] flex-col">
        <header className="shrink-0 border-b border-neutral-200 px-4 pb-3 pt-4 dark:border-neutral-800 sm:px-6 sm:pb-4 sm:pt-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-neutral-500 dark:text-neutral-400">
                <BookOpen aria-hidden="true" className="size-3.5" strokeWidth={1.65} /> Cẩm nang AgriVision
              </p>
              <h2 id="help-modal-title" className="text-[20px] font-semibold leading-tight tracking-tight sm:text-[23px]">Hướng dẫn &amp; trợ giúp</h2>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={() => setIsHelpOpen(false)}
              title="Đóng (Esc)"
              aria-label="Đóng hướng dẫn"
              className={`flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white ${controlFocus}`}
            >
              <X className="size-5" strokeWidth={1.6} />
            </button>
          </div>
          <p id="help-modal-description" className="mt-2 max-w-[480px] text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-400">
            Chụp ảnh, mô tả triệu chứng và kiểm tra tại vườn để nhận hỗ trợ nhận diện bệnh cây tốt hơn.
          </p>
        </header>

        <div
          tabIndex={0}
          role="region"
          aria-label="Nội dung hướng dẫn"
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 [scrollbar-color:#a3a3a3_transparent] [scrollbar-width:thin] [&::-webkit-scrollbar]:block [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-neutral-400 dark:[scrollbar-color:#525252_transparent] sm:px-6 ${controlFocus}`}
        >
          <GuideSection number="01" title="Chụp ảnh rõ vết bệnh" icon={Camera}>
            <ul className={`space-y-2 ${detailedText}`}>
              <DetailRow label="Lấy nét đúng">Chụp cách vết bệnh khoảng 15–20 cm, lấy nét tại ranh giới giữa mô khỏe và mô bệnh.</DetailRow>
              <DetailRow label="Chụp hai mặt lá">Quan sát cả mặt trên và mặt dưới để phát hiện nấm, rầy hoặc nhện đỏ.</DetailRow>
              <DetailRow label="Ánh sáng tự nhiên">Tránh nắng gắt, bóng tối hoặc ảnh mất nét; chụp thêm toàn cây để thấy mức độ lan rộng.</DetailRow>
            </ul>
          </GuideSection>

          <GuideSection number="02" title="Mô tả triệu chứng cho AI" icon={ClipboardList}>
            <p className={`mb-3 ${detailedText}`}>Kèm ba thông tin quan trọng với ảnh để AI có thêm dữ kiện đánh giá:</p>
            <dl className="divide-y divide-neutral-100 border-y border-neutral-100 dark:divide-neutral-800 dark:border-neutral-800">
              <div className="py-2.5 sm:grid sm:grid-cols-[140px_1fr] sm:gap-4">
                <dt className="text-[13px] font-medium">Giống cây &amp; tuổi</dt>
                <dd className={detailedText}>Cam sành 3 năm, bưởi da xanh mới ra hoa hoặc lúa 45 ngày.</dd>
              </div>
              <div className="py-2.5 sm:grid sm:grid-cols-[140px_1fr] sm:gap-4">
                <dt className="text-[13px] font-medium">Vị trí phát bệnh</dt>
                <dd className={detailedText}>Đọt non, lá già, cổ rễ, vỏ thân; một cây hay nhiều cây.</dd>
              </div>
              <div className="py-2.5 sm:grid sm:grid-cols-[140px_1fr] sm:gap-4">
                <dt className="text-[13px] font-medium">Dấu hiệu khác</dt>
                <dd className={detailedText}>Bề mặt ráp, thâm đen, mô nhũn hoặc có mùi thối bất thường nếu quan sát được.</dd>
              </div>
            </dl>
            <blockquote className="mt-3 rounded-lg border-l-2 border-neutral-400 bg-neutral-50 px-3 py-2.5 dark:border-neutral-600 dark:bg-neutral-800/60">
              <p className="mb-1 text-[11px] font-semibold tracking-wide text-neutral-500 dark:text-neutral-400">Ví dụ câu hỏi</p>
              <p className={detailedText}>“Cam sành 3 năm tuổi, lá non có đốm nâu từ 3 ngày trước, hiện thấy trên 2 cây. Đây có thể là bệnh gì?”</p>
            </blockquote>
          </GuideSection>

          <GuideSection number="03" title="Kiểm tra sơ bộ tại vườn" icon={Sprout}>
            <div className="space-y-4">
              <div>
                <h4 className="mb-1 text-[13px] font-semibold">Héo xanh nghi do vi khuẩn</h4>
                <p className={detailedText}>Với cây héo, có thể quan sát mặt cắt thân trong cốc nước sạch, trong suốt. Dòng dịch trắng đục thoát từ bó mạch sau vài phút có thể gợi ý héo xanh do vi khuẩn (bacterial stream test), nhưng không xác nhận được nguyên nhân. Vệ sinh dụng cụ sau khi lấy mẫu.</p>
              </div>
              <div>
                <h4 className="mb-1 text-[13px] font-semibold">Phân biệt dấu hiệu ở rễ và lá</h4>
                <p className={detailedText}>Quan sát rễ tơ ở tầng đất mặt: rễ mềm, vỏ dễ tuột hoặc có mùi thối gợi ý tổn thương rễ; chóp và mép lá cháy khô có thể liên quan đến mặn hoặc dư phân. Nhiều nguyên nhân có dấu hiệu giống nhau.</p>
              </div>
            </div>
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-neutral-200 px-3 py-3 dark:border-neutral-700">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
              <p className={detailedText}>Kết quả AI và thử nghiệm tại vườn chỉ có tính tham khảo, không thay thế xét nghiệm hay đánh giá của chuyên gia. Nếu chưa rõ nguyên nhân, hãy hỏi cán bộ bảo vệ thực vật trước khi xử lý.</p>
            </div>
          </GuideSection>

          <GuideSection number="04" title="Liên hệ hỗ trợ thực địa" icon={Phone}>
            <p className={`mb-3 ${detailedText}`}>Nếu nghi ngờ bệnh lan rộng như Greening, chổi rồng nhãn hoặc rầy nâu trên lúa, hãy báo cơ quan bảo vệ thực vật địa phương.</p>
            <div className="space-y-3">
              <div>
                <p className="text-[13px] font-semibold">Chi cục Trồng trọt &amp; BVTV Vĩnh Long</p>
                <p className={`mt-0.5 ${detailedText}`}>Địa chỉ theo danh bạ cẩm nang: 1B Hoàng Thái Hiếu, Phường 1, TP. Vĩnh Long.</p>
                <a href="tel:02703822559" className={`mt-1 inline-flex min-h-11 items-center gap-1 text-[13px] font-medium underline decoration-neutral-400 underline-offset-4 ${controlFocus}`}>
                  (0270) 3822 559 <ArrowUpRight aria-hidden="true" className="size-3.5"/>
                </a>
              </div>
              <div>
                <p className="text-[13px] font-semibold">Trạm bảo vệ thực vật / UBND xã, phường</p>
                <p className={`mt-1 ${detailedText}`}>Hỏi cán bộ địa phương về nơi tiếp nhận mẫu bệnh phẩm. Vui lòng xác nhận địa chỉ và số điện thoại hiện hành trước khi đến.</p>
              </div>
            </div>
          </GuideSection>
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-neutral-200 px-4 py-3 dark:border-neutral-800 sm:px-6">
          <div className="min-w-0 text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">
            <p className="font-semibold text-neutral-700 dark:text-neutral-300">AgriVision v1.0</p>
            <p className="mt-0.5">Nhóm tác giả đề tài AgriVision</p>
          </div>
          <button
            type="button"
            onClick={() => setIsHelpOpen(false)}
            className={`min-h-11 shrink-0 cursor-pointer rounded-xl bg-neutral-950 px-5 text-[13px] font-semibold text-white transition-colors hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-white ${controlFocus}`}
          >
            Đã hiểu
          </button>
        </footer>
      </div>
    </dialog>
  );
}
