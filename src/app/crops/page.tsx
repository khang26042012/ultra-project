'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search, SlidersHorizontal, ShieldCheck, AlertTriangle, Activity,
  ChevronRight, ChevronDown, X, MapPin, Leaf, BookOpen, Check,
} from 'lucide-react';
import { ChatProvider, useChat } from '@/context/ChatContext';
import AppSidebar, { SidebarControls, useMobileSidebar } from '@/components/sidebar/AppSidebar';
import AuthModal from '@/components/modals/AuthModal';
import HelpModal from '@/components/modals/HelpModal';
import type { CropRecord, CropDisease } from '@/lib/cropSearch';

const CATEGORIES = [
  { id: 'all', label: 'Tất cả nhóm cây' },
  { id: 'fruit', label: 'Cây ăn trái đặc sản' },
  { id: 'grain', label: 'Lương thực & Hoa màu' },
  { id: 'veg', label: 'Rau củ & Gia vị' },
  { id: 'industrial', label: 'Cây công nghiệp' },
  { id: 'medicinal_forest', label: 'Dược liệu & Lâm nghiệp' },
  { id: 'exotic_flower', label: 'Cây nhập khẩu & Hoa kiểng' },
];

const PAGE_SIZE = 20;
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground';
const numberFormat = new Intl.NumberFormat('vi-VN');

function Regions({ crop }: { crop: CropRecord }) {
  const region = Array.isArray(crop.dia_ban_pho_bien)
    ? crop.dia_ban_pho_bien.join(', ')
    : crop.dia_ban_pho_bien;
  return (
    <span className="flex items-start gap-2 min-w-0 text-muted-foreground">
      <MapPin size={14} strokeWidth={1.7} className="mt-0.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{region || 'Toàn quốc'}</span>
    </span>
  );
}

function DangerBadge({ danger }: { danger: string }) {
  const critical = /hiểm|nghiêm trọng|cực kỳ/i.test(danger);
  const severe = /nặng|cao/i.test(danger);
  return (
    <span className={`inline-flex max-w-full items-start gap-1.5 rounded-md px-2.5 py-1.5 text-xs leading-snug font-medium border ${critical ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200' : severe ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200' : 'bg-muted border-border text-foreground'}`}>
      <span className="size-1.5 mt-1.5 rounded-full bg-current shrink-0" />
      {danger || 'Chưa có mức độ'}
    </span>
  );
}

function DiseaseDetail({ disease }: { disease: CropDisease }) {
  const pathogen = disease.tac_nhan;
  const protocol = disease.phac_do_vietgap;
  return (
    <article className="min-w-0 text-sm leading-relaxed space-y-6 [overflow-wrap:anywhere]" aria-labelledby="active-disease-title">
      <header className="space-y-3">
        <DangerBadge danger={disease.muc_do_nguy_hiem} />
        <h4 id="active-disease-title" className="text-xl font-semibold leading-snug tracking-tight">{disease.ten_benh}</h4>
        <div className="text-muted-foreground">
          <p><span className="font-medium text-foreground">Tác nhân: </span>{typeof pathogen === 'object' && pathogen ? `${pathogen.loai} (${pathogen.ten_khoa_hoc})` : pathogen}</p>
          {typeof pathogen === 'object' && pathogen?.vector_truyen_benh && <p className="mt-1"><span className="font-medium text-foreground">Vật trung gian: </span>{pathogen.vector_truyen_benh}</p>}
        </div>
      </header>
      <section className="border-t border-border pt-5">
        <h5 className="flex items-center gap-2 font-semibold mb-3"><Activity size={16} strokeWidth={1.7} /> Triệu chứng điển hình</h5>
        <ul className="space-y-2 text-muted-foreground">
          {(Array.isArray(disease.trieu_chung_dien_hinh) ? disease.trieu_chung_dien_hinh : [disease.trieu_chung_dien_hinh]).map((symptom, index) =>
            <li key={index} className="flex items-start gap-3"><span aria-hidden="true" className="size-1.5 rounded-full bg-foreground/55 shrink-0 mt-2" /><span>{symptom}</span></li>
          )}
        </ul>
      </section>
      {disease.phan_biet_chan_doan_kep && (
        <section className="rounded-xl border border-border bg-muted/35 p-4 space-y-2">
          <h5 className="flex items-start gap-2 font-semibold"><AlertTriangle size={16} strokeWidth={1.7} className="shrink-0 mt-0.5" /> Phân biệt chẩn đoán</h5>
          <p className="text-muted-foreground">{disease.phan_biet_chan_doan_kep}</p>
        </section>
      )}
      {disease.kiem_tra_thuc_dia && (
        <section className="border-t border-border pt-5 space-y-2">
          <h5 className="flex items-center gap-2 font-semibold"><Search size={16} strokeWidth={1.7} /> Kiểm tra thực địa</h5>
          <p className="text-muted-foreground">{disease.kiem_tra_thuc_dia}</p>
        </section>
      )}
      {protocol && (
        <section className="rounded-xl border border-border p-4 space-y-3">
          <h5 className="flex items-center gap-2 font-semibold"><ShieldCheck size={16} strokeWidth={1.7} /> Phác đồ điều trị sinh học VietGAP</h5>
          {protocol.canh_tac && <div className="space-y-1"><h6 className="font-medium">Canh tác</h6><p className="text-muted-foreground">{protocol.canh_tac}</p></div>}
          {protocol.sinh_hoc && <div className="border-t border-border pt-3 space-y-1"><h6 className="font-medium">Sinh học</h6><p className="text-muted-foreground">{protocol.sinh_hoc}</p></div>}
        </section>
      )}
    </article>
  );
}

function CropDetail({ crop, onClose }: { crop: CropRecord; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pickerTrigger = useRef<HTMLButtonElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const diseases = Array.isArray(crop.danh_sach_benh) ? crop.danh_sach_benh : [];
  const disease = diseases[activeIndex];

  useEffect(() => {
    const el = dialog.current;
    const priorFocus = document.activeElement as HTMLElement | null;
    el?.showModal();
    return () => {
      if (el?.open) el.close();
      priorFocus?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="crop-detail-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="fixed inset-0 m-auto h-[100dvh] w-full max-w-none max-h-none overflow-hidden border-0 bg-background text-foreground p-0 backdrop:bg-black/50 sm:h-auto sm:max-h-[min(90dvh,950px)] sm:max-w-4xl sm:w-[calc(100%_-_2rem)] sm:rounded-2xl sm:border sm:border-border sm:shadow-2xl"
    >
      <div className="flex flex-col h-full max-h-[inherit] min-h-0">
        <header className="shrink-0 border-b border-border px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><BookOpen size={15} strokeWidth={1.7} /> Hồ sơ cây trồng</span>
            <button type="button" aria-label="Đóng hồ sơ cây trồng" onClick={onClose} autoFocus className={`grid place-items-center size-10 shrink-0 rounded-lg border border-border hover:bg-muted cursor-pointer ${FOCUS}`}>
              <X size={19} strokeWidth={1.7} />
            </button>
          </div>
          <h2 id="crop-detail-title" className="text-[1.45rem] sm:text-3xl font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]">{crop.name_vi}</h2>
          <p className="mt-2 text-sm text-muted-foreground font-serif italic [overflow-wrap:anywhere]">{crop.scientific_name}</p>
          <div className="mt-3 flex items-center flex-wrap gap-2 text-xs">
            <span className="rounded-md bg-muted px-2 py-1 text-muted-foreground font-mono">{crop.id}</span>
            <span className="rounded-md bg-muted px-2 py-1 font-medium">{diseases.length} bệnh</span>
          </div>
        </header>

        <div className="overflow-y-auto overscroll-contain min-h-0 flex-1 px-4 sm:px-6 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <section className="space-y-2 pb-6">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Leaf size={16} strokeWidth={1.7} /> Đặc tính nông học & địa bàn</h3>
            <p className="text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{crop.dac_tinh_sinh_thai}</p>
            <div className="text-xs leading-relaxed"><Regions crop={crop} /></div>
          </section>

          {disease && (
            <section className="border-t border-border pt-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h3 className="font-semibold text-base flex items-center gap-2"><Activity size={18} strokeWidth={1.7} /> Hồ sơ bệnh học</h3>
                <span className="text-xs text-muted-foreground shrink-0">{diseases.length} bệnh</span>
              </div>
              <div className="grid gap-5 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)] md:gap-6">
                <div className="min-w-0">
                  <button ref={pickerTrigger} type="button" aria-expanded={pickerOpen} aria-controls="crop-disease-options" onClick={() => setPickerOpen((prev) => !prev)} className={`flex md:hidden w-full items-center gap-3 justify-between rounded-xl border border-border p-3 text-left text-sm cursor-pointer hover:bg-muted ${FOCUS}`}>
                    <span className="min-w-0"><span className="block text-xs text-muted-foreground mb-1">Chọn bệnh · {activeIndex + 1}/{diseases.length}</span><span className="font-medium block [overflow-wrap:anywhere]">{disease.ten_benh}</span></span>
                    <ChevronDown size={17} className={`shrink-0 transition-transform ${pickerOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <div id="crop-disease-options" className={`${pickerOpen ? 'block' : 'hidden'} md:block mt-2 md:mt-0 rounded-xl p-1 border border-border`} role="group" aria-label="Danh sách bệnh">
                    {diseases.map((item, index) => (
                      <button key={index} type="button" aria-pressed={activeIndex === index} onClick={() => { setActiveIndex(index); setPickerOpen(false);
                        if (pickerTrigger.current?.getClientRects().length) pickerTrigger.current.focus({ preventScroll: true }); }} className={`flex w-full items-start gap-2 rounded-lg p-3 text-left text-sm leading-snug cursor-pointer transition-colors ${activeIndex === index ? 'bg-foreground text-background' : 'text-foreground hover:bg-muted'} ${FOCUS}`}>
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.ten_benh}</span>
                        {activeIndex === index && <Check size={15} className="shrink-0 mt-0.5" />}
                      </button>
                    ))}
                  </div>
                </div>
                <DiseaseDetail disease={disease} />
              </div>
            </section>
          )}
        </div>
      </div>
    </dialog>
  );
}

function CropsEncyclopediaView() {
  const router = useRouter();
  const { createNewChat, isSidebarOpen } = useChat();
  const isMobile = useMobileSidebar();
  const sidebarTrigger = useRef<HTMLButtonElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const [crops, setCrops] = useState<CropRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedTopic, setSelectedTopic] = useState('all');
  const [selectedCrop, setSelectedCrop] = useState<CropRecord | null>(null);
  const [retry, setRetry] = useState(0);
  const offsetRef = useRef(0);
  const requestVersion = useRef(0);
  const busyMore = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const version = ++requestVersion.current;
    const controller = new AbortController();
    const params = new URLSearchParams({ topic: selectedTopic, q: debouncedQuery, limit: String(PAGE_SIZE), offset: '0' });

    queueMicrotask(async () => {
      if (controller.signal.aborted || requestVersion.current !== version) return;
      busyMore.current = false;
      offsetRef.current = 0;
      setLoadingInitial(true);
      setLoadingMore(false);
      setHasMore(false);
      setError(false);
      scrollContainerRef.current?.scrollTo({ top: 0 });
      try {
        const res = await fetch(`/api/crops?${params}`, { signal: controller.signal });
        const data = await res.json();
        if (!res.ok || !data.success || !Array.isArray(data.crops)) throw new Error('Crop request failed');
        if (requestVersion.current !== version || controller.signal.aborted) return;
        setCrops(data.crops);
        offsetRef.current = data.crops.length;
        setTotalCount(data.total || 0);
        setHasMore(data.crops.length < (data.total || 0));
      } catch {
        if (requestVersion.current === version && !controller.signal.aborted) {
          setCrops([]);
          setTotalCount(0);
          setError(true);
        }
      } finally {
        if (requestVersion.current === version && !controller.signal.aborted) setLoadingInitial(false);
      }
    });

    return () => { controller.abort(); };
  }, [debouncedQuery, selectedTopic, retry]);

  const loadMore = useCallback(async () => {
    if (busyMore.current || !hasMore || loadingInitial) return;
    const version = requestVersion.current;
    const offset = offsetRef.current;
    busyMore.current = true;
    setLoadingMore(true);
    setError(false);
    try {
      const params = new URLSearchParams({ topic: selectedTopic, q: debouncedQuery, limit: String(PAGE_SIZE), offset: String(offset) });
      const res = await fetch(`/api/crops?${params}`);
      const data = await res.json();
      if (!res.ok || !data.success || !Array.isArray(data.crops)) throw new Error('Crop request failed');
      if (version !== requestVersion.current) return;
      const next: CropRecord[] = data.crops;
      offsetRef.current = offset + next.length;
      setCrops((previous) => [...previous, ...next]);
      setHasMore(next.length > 0 && offsetRef.current < (data.total || 0));
    } catch {
      if (version === requestVersion.current) {
        setError(true);
        setHasMore(false);
      }
    } finally {
      if (version === requestVersion.current) {
        busyMore.current = false;
        setLoadingMore(false);
      }
    }
  }, [hasMore, loadingInitial, selectedTopic, debouncedQuery]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || loadingInitial || loadingMore) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) loadMore();
    }, { root: scrollContainerRef.current, threshold: 0.1, rootMargin: '250px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, loadingInitial, loadMore]);

  const activeCategory = CATEGORIES.find((c) => c.id === selectedTopic);

  return (
    <div className="flex h-[100dvh] w-screen overflow-hidden bg-background text-foreground">
      <AppSidebar isMobile={isMobile} triggerRef={sidebarTrigger} />
      <div inert={isMobile && isSidebarOpen} className="flex-1 flex flex-col h-full min-w-0 relative overflow-hidden">
        <SidebarControls triggerRef={sidebarTrigger} onNewChat={() => { createNewChat(); router.push('/'); }} />
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto overscroll-contain min-h-0">
          <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 pt-20 sm:pt-24 pb-[max(2rem,env(safe-area-inset-bottom))]">
            <header className="pb-6 sm:pb-8 border-b border-border">
              <div className="flex items-center gap-2 mb-3 text-xs font-semibold tracking-widest uppercase text-muted-foreground"><BookOpen size={15} strokeWidth={1.7} /> AgriVision · Thư viện</div>
              <h1 className="text-3xl sm:text-4xl tracking-tight leading-tight font-semibold">Toàn thư cây trồng</h1>
              <p className="text-sm leading-relaxed text-muted-foreground mt-3 max-w-xl">Tra cứu đặc tính nông học, địa bàn, triệu chứng bệnh và phác đồ VietGAP trong kho dữ liệu cây trồng.</p>
            </header>
            <div className={`sticky ${isSidebarOpen ? "top-0" : "top-14"} z-10 bg-background py-4 space-y-3`}>
              <div className="flex flex-col gap-2 sm:flex-row">
                <label className="relative flex-1 min-w-0">
                  <span className="sr-only">Tìm cây trồng hoặc bệnh</span>
                  <Search size={18} strokeWidth={1.7} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <input type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Tìm tên cây, tên khoa học hoặc bệnh…" className={`w-full min-w-0 h-12 rounded-xl border border-border bg-muted/30 pl-11 pr-11 text-base sm:text-sm placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none ${FOCUS}`} />
                  {searchQuery && <button type="button" aria-label="Xóa tìm kiếm" onClick={() => setSearchQuery('')} className={`absolute right-2 top-1/2 -translate-y-1/2 size-9 grid place-items-center rounded-lg hover:bg-muted cursor-pointer ${FOCUS}`}><X size={15} /></button>}
                </label>
                <label className="relative sm:max-w-[250px] min-w-0">
                  <span className="sr-only">Lọc nhóm cây trồng</span>
                  <SlidersHorizontal size={16} strokeWidth={1.7} className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select value={selectedTopic} onChange={(e) => setSelectedTopic(e.target.value)} className={`h-12 w-full appearance-none bg-background border border-border pl-10 pr-9 rounded-xl text-sm font-medium cursor-pointer ${FOCUS}`}>
                    {CATEGORIES.map((cat) => <option key={cat.id} value={cat.id}>{cat.label}</option>)}
                  </select>
                  <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground" />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <p aria-live="polite" className="font-medium text-muted-foreground">{loadingInitial ? 'Đang tải...' : `${numberFormat.format(totalCount)} cây trồng${debouncedQuery ? ' phù hợp' : ''}`}</p>
                {selectedTopic !== 'all' && <button type="button" onClick={() => setSelectedTopic('all')} className={`inline-flex items-center gap-1.5 bg-muted rounded-lg px-2 py-1 font-medium cursor-pointer ${FOCUS}`}>{activeCategory?.label} <X size={13} /></button>}
              </div>
            </div>

            {loadingInitial ? (
              <div aria-busy="true" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,250px),1fr))] gap-3">
                {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-40 animate-pulse rounded-xl bg-muted/40 border border-border p-4 space-y-4"><div className="h-4 w-2/3 rounded bg-muted" /><div className="h-3 w-1/2 rounded bg-muted" /><div className="h-3 w-full rounded bg-muted" /></div>)}
              </div>
            ) : crops.length === 0 ? (
              <div className="border border-dashed border-border rounded-xl py-14 px-4 text-center space-y-3">
                <Search size={28} strokeWidth={1.4} className="mx-auto text-muted-foreground" />
                <h2 className="font-semibold">{error ? 'Không tải được dữ liệu' : 'Không tìm thấy cây trồng phù hợp'}</h2>
                <p className="text-sm text-muted-foreground">{error ? 'Vui lòng thử lại.' : 'Thử tên gọi khác hoặc xem tất cả nhóm cây.'}</p>
                <button type="button" onClick={() => { if (error) setRetry(v => v + 1); else { setSelectedTopic('all'); setSearchQuery(''); } }} className={`rounded-lg border border-border py-2 px-4 text-sm font-medium bg-muted hover:bg-background cursor-pointer ${FOCUS}`}>{error ? 'Tải lại' : 'Xóa bộ lọc'}</button>
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,250px),1fr))] gap-3">
                {crops.map((crop) => (
                  <button key={crop.id} type="button" onClick={() => setSelectedCrop(crop)} className={`group min-w-0 flex flex-col rounded-xl bg-background border border-border p-4 text-left hover:border-foreground/50 hover:bg-muted/20 transition-colors cursor-pointer ${FOCUS}`}>
                    <div className="flex items-center gap-2 mb-3">
                      <span className="grid place-items-center size-9 rounded-lg bg-muted border border-border/70"><Leaf size={18} strokeWidth={1.6}/></span>
                      <span className="ml-auto rounded-md bg-muted px-2 py-1 text-xs font-medium">{crop.danh_sach_benh?.length || 0} bệnh</span>
                    </div>
                    <h2 className="font-semibold text-base leading-snug tracking-tight [overflow-wrap:anywhere]">{crop.name_vi}</h2>
                    <p className="mt-1 text-xs font-serif italic text-muted-foreground [overflow-wrap:anywhere]">{crop.scientific_name}</p>
                    <p className="mt-3 mb-4 line-clamp-2 text-sm text-muted-foreground leading-relaxed">{crop.dac_tinh_sinh_thai}</p>
                    <div className="mt-auto w-full border-t border-border pt-3 flex items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 line-clamp-2"><Regions crop={crop} /></span>
                      <ChevronRight size={17} strokeWidth={1.7} className="shrink-0 text-muted-foreground group-hover:text-foreground transition-colors" />
                    </div>
                  </button>
                ))}
              </div>
            )}
            <div ref={sentinelRef} className="py-6 text-xs text-muted-foreground text-center">
              {loadingMore ? 'Đang tải thêm cây trồng...' : error && crops.length > 0 ? <button type="button" onClick={() => setRetry(v => v + 1)} className="underline cursor-pointer">Tải lại dữ liệu</button> : hasMore && !loadingInitial ? <button type="button" onClick={loadMore} className={`rounded-lg px-4 py-2 border border-border hover:bg-muted cursor-pointer ${FOCUS}`}>Xem thêm cây trồng</button> : !hasMore && crops.length > 0 ? `Đã tải toàn bộ ${numberFormat.format(crops.length)} cây trồng` : null}
            </div>
          </main>
        </div>
      </div>
      <HelpModal />
      <AuthModal />
      {selectedCrop && <CropDetail key={selectedCrop.id} crop={selectedCrop} onClose={() => setSelectedCrop(null)} />}
    </div>
  );
}

export default function CropsPage() {
  return <ChatProvider><CropsEncyclopediaView /></ChatProvider>;
}
