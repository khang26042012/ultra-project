'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BookOpen, Check, ChevronDown, ChevronRight, HelpCircle, LogIn, MessageSquare,
  MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Pin, Search, SquarePen, Trash2, X,
} from 'lucide-react';
import { useChat } from '@/context/ChatContext';
import type { Conversation } from '@/types/chat';
import ProfileMenu from './ProfileMenu';

const SIDEBAR_ID = 'agrivision-sidebar';
const MOBILE_QUERY = '(max-width: 767px)';
const MENU_WIDTH = 176;
const MENU_HEIGHT = 154;
const ICON_STROKE = 1.65;
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-600 dark:focus-visible:outline-neutral-300';
const ICON_BUTTON = `inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-neutral-600 hover:bg-black/5 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white ${FOCUS}`;
const SUBTLE_TEXT = 'text-neutral-600 dark:text-neutral-400';
const SECTION_LABEL = `text-[10px] font-semibold uppercase tracking-[0.13em] ${SUBTLE_TEXT}`;
const ACTION_ROW = `flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-medium transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800 ${FOCUS}`;
const HISTORY_BUCKETS = ['Hôm nay', 'Hôm qua', '7 ngày qua', 'Cũ hơn'] as const;
type HistoryBucket = (typeof HISTORY_BUCKETS)[number];
type SidebarTrigger = RefObject<HTMLButtonElement | null>;

function subscribeToMobile(listener: () => void) {
  const media = window.matchMedia(MOBILE_QUERY);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

export function useMobileSidebar() {
  return useSyncExternalStore(
    subscribeToMobile,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
}

function normalizeSearch(value: string) {
  return value.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('đ', 'd').trim();
}

function historyBucket(conversation: Conversation, today: Date): HistoryBucket {
  const dayKey = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const date = new Date(conversation.updatedAt);
  if (Number.isNaN(date.valueOf())) {
    if (conversation.group === 'Today') return 'Hôm nay';
    if (conversation.group === 'Yesterday') return 'Hôm qua';
    return '7 ngày qua';
  }

  const age = (dayKey(today) - dayKey(date)) / 86_400_000;
  if (age <= 0) return 'Hôm nay';
  if (age === 1) return 'Hôm qua';
  if (age <= 7) return '7 ngày qua';
  return 'Cũ hơn';
}

export function SidebarControls({
  triggerRef,
  onNewChat,
}: {
  triggerRef: SidebarTrigger;
  onNewChat: () => void;
}) {
  const { isSidebarOpen, setIsSidebarOpen } = useChat();
  if (isSidebarOpen) return null;

  const control = `pointer-events-auto inline-flex size-11 items-center justify-center rounded-full border border-neutral-200 bg-white/95 text-neutral-900 shadow-sm transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900/95 dark:text-neutral-100 dark:hover:bg-neutral-800 ${FOCUS}`;
  return (
    <div className="pointer-events-none fixed inset-x-3.5 top-3.5 z-30 flex items-center justify-between">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsSidebarOpen(true)}
        title="Mở menu"
        aria-label="Mở menu"
        aria-controls={SIDEBAR_ID}
        aria-expanded={false}
        className={control}
      >
        <PanelLeftOpen className="size-[18px]" strokeWidth={ICON_STROKE} />
      </button>
      <button type="button" onClick={onNewChat} title="Đoạn chat mới" aria-label="Đoạn chat mới" className={control}>
        <SquarePen className="size-[18px]" strokeWidth={ICON_STROKE} />
      </button>
    </div>
  );
}

export default function AppSidebar({ isMobile, triggerRef }: { isMobile: boolean; triggerRef: SidebarTrigger }) {
  const router = useRouter();
  const {
    conversations, activeConversationId, selectConversation, deleteConversation,
    renameConversation, togglePinConversation, createNewChat, isSidebarOpen,
    setIsSidebarOpen, setIsAuthModalOpen, setIsHelpOpen, currentUser, userProfile,
  } = useChat();

  const [search, setSearch] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [menu, setMenu] = useState<{ id: string; top: number; left: number } | null>(null);
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);

  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const accountRef = useRef<HTMLButtonElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuAnchorRef = useRef<HTMLElement | null>(null);
  const renameRef = useRef<HTMLInputElement>(null);
  const press = useRef<{ id: number; x: number; y: number; timer: number } | null>(null);
  const consumedPress = useRef<{ id: string; until: number } | null>(null);

  const closeContextMenu = useCallback((restoreFocus = false) => {
    setMenu(null);
    if (restoreFocus) requestAnimationFrame(() => menuAnchorRef.current?.focus({ preventScroll: true }));
  }, []);

  const closeProfile = useCallback((restoreFocus = false) => {
    setProfileOpen(false);
    if (restoreFocus) requestAnimationFrame(() => accountRef.current?.focus({ preventScroll: true }));
  }, []);

  const closeDrawer = useCallback((restoreFocus = false) => {
    setMenu(null);
    setEditing(null);
    setProfileOpen(false);
    setIsSidebarOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }, [setIsSidebarOpen, triggerRef]);

  const closeMobileDrawer = () => {
    if (isMobile) closeDrawer();
  };

  const cancelPress = useCallback(() => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }, []);

  const openContextMenu = (id: string, anchor: HTMLElement) => {
    const drawer = drawerRef.current?.getBoundingClientRect();
    if (!drawer || drawer.width === 0) return;
    const rect = anchor.getBoundingClientRect();
    const below = rect.bottom - drawer.top + 4;
    const top = below + MENU_HEIGHT <= drawer.height - 8
      ? below
      : Math.max(8, rect.top - drawer.top - MENU_HEIGHT - 4);
    const left = Math.max(8, Math.min(drawer.width - MENU_WIDTH - 8, rect.right - drawer.left - MENU_WIDTH));
    menuAnchorRef.current = anchor;
    closeProfile();
    setMenu({ id, top, left });
  };

  const startPress = (id: string, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== 'touch') return;
    cancelPress();
    const anchor = event.currentTarget;
    const timer = window.setTimeout(() => {
      consumedPress.current = { id, until: Date.now() + 700 };
      openContextMenu(id, anchor);
    }, 500);
    press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, timer };
  };

  const movePress = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = press.current;
    if (current && current.id === event.pointerId && Math.hypot(event.clientX - current.x, event.clientY - current.y) > 8) {
      cancelPress();
    }
  };

  const finishEditing = (save: boolean) => {
    if (!editing) return;
    const title = editing.title.trim();
    if (save && title) renameConversation(editing.id, title);
    setEditing(null);
    requestAnimationFrame(() => {
      const rows = drawerRef.current?.querySelectorAll<HTMLButtonElement>('button[data-conversation-id]');
      Array.from(rows ?? []).find((row) => row.dataset.conversationId === editing.id)?.focus({ preventScroll: true });
    });
  };

  useEffect(() => cancelPress, [cancelPress]);

  useEffect(() => {
    if (!isSidebarOpen || !isMobile) return;
    const frame = requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [isMobile, isSidebarOpen]);

  const editingId = editing?.id;
  useEffect(() => {
    if (!editingId) return;
    renameRef.current?.focus({ preventScroll: true });
    renameRef.current?.select();
  }, [editingId]);

  useEffect(() => {
    if (!menu && !profileOpen) return;
    function onOutside(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (menu && !menuRef.current?.contains(event.target) && !menuAnchorRef.current?.contains(event.target)) {
        closeContextMenu();
      }
      if (profileOpen && !profileRef.current?.contains(event.target) && !accountRef.current?.contains(event.target)) {
        closeProfile();
      }
    }
    const onResize = () => closeContextMenu();
    document.addEventListener('pointerdown', onOutside);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('resize', onResize);
    };
  }, [menu, profileOpen, closeContextMenu, closeProfile]);

  useEffect(() => {
    if (!menu && !profileOpen) return;
    const frame = requestAnimationFrame(() => {
      (menu ? menuRef.current : profileRef.current)?.querySelector('button')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [menu, profileOpen]);

  useEffect(() => {
    if (!isSidebarOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      const drawer = drawerRef.current;
      if (!drawer || event.defaultPrevented || (!isMobile && !drawer.contains(document.activeElement))) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (menu) closeContextMenu(true);
        else if (profileOpen) closeProfile(true);
        else closeDrawer(true);
      }
      if (isMobile && event.key === 'Tab') {
        const controls = Array.from(drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )).filter((item) => item.getClientRects().length > 0);
        const first = controls[0], last = controls[controls.length - 1];
        if (first && last && (
          (event.shiftKey && document.activeElement === first) ||
          (!event.shiftKey && document.activeElement === last) ||
          !drawer.contains(document.activeElement)
        )) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus({ preventScroll: true });
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isMobile, isSidebarOpen, menu, profileOpen, closeContextMenu, closeDrawer, closeProfile]);

  const filtered = useMemo(() => {
    const query = normalizeSearch(search);
    const seen = new Set<string>();
    return conversations.filter((conversation) => {
      if (seen.has(conversation.id)) return false;
      seen.add(conversation.id);
      return !query || normalizeSearch(conversation.title).includes(query);
    });
  }, [conversations, search]);
  const { pinned, grouped } = useMemo(() => {
    const pinned: Conversation[] = [];
    const grouped: Record<HistoryBucket, Conversation[]> = { 'Hôm nay': [], 'Hôm qua': [], '7 ngày qua': [], 'Cũ hơn': [] };
    const today = new Date();
    for (const conversation of filtered) {
      if (conversation.isPinned) pinned.push(conversation);
      else grouped[historyBucket(conversation, today)].push(conversation);
    }
    return { pinned, grouped };
  }, [filtered]);

  const renderConversation = (conversation: Conversation) => {
    const active = activeConversationId === conversation.id;
    const Icon = conversation.isPinned ? Pin : MessageSquare;
    const editingRow = editing?.id === conversation.id ? editing : null;

    return (
      <li
        key={conversation.id}
        className={`group/row relative flex min-h-11 min-w-0 items-center rounded-xl border transition-colors ${
          active
            ? 'border-neutral-200 bg-neutral-200/65 text-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white'
            : 'border-transparent text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800/75'
        }`}
      >
        {editingRow ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-1 px-2"
            onSubmit={(event) => { event.preventDefault(); finishEditing(true); }}
          >
            <input
              ref={renameRef}
              aria-label="Tên đoạn chat mới"
              value={editingRow.title}
              onChange={(event) => setEditing({ id: conversation.id, title: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Escape') { event.preventDefault(); finishEditing(false); }
              }}
              className={`min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-2 py-1 text-[13px] text-neutral-950 dark:border-neutral-600 dark:bg-neutral-900 dark:text-white ${FOCUS}`}
            />
            <button type="submit" aria-label="Lưu tên" title="Lưu tên" className={ICON_BUTTON}>
              <Check className="size-4" strokeWidth={ICON_STROKE} />
            </button>
            <button type="button" aria-label="Hủy đổi tên" title="Hủy đổi tên" onClick={() => finishEditing(false)} className={ICON_BUTTON}>
              <X className="size-4" strokeWidth={ICON_STROKE} />
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              aria-current={active ? 'true' : undefined}
              title={conversation.title}
              data-conversation-id={conversation.id}
              onPointerDown={(event) => startPress(conversation.id, event)}
              onPointerMove={movePress}
              onPointerUp={cancelPress}
              onPointerCancel={cancelPress}
              onContextMenu={(event) => {
                event.preventDefault();
                cancelPress();
                if (event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'touch') {
                  consumedPress.current = { id: conversation.id, until: Date.now() + 700 };
                }
                openContextMenu(conversation.id, event.currentTarget);
              }}
              onClick={() => {
                if (consumedPress.current?.id === conversation.id && consumedPress.current.until > Date.now()) {
                  consumedPress.current = null;
                  return;
                }
                selectConversation(conversation.id);
                closeMobileDrawer();
                router.push('/');
              }}
              className={`flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl pl-3 text-left text-[13px] ${FOCUS} ${active ? 'font-semibold' : 'font-medium'}`}
            >
              <Icon className={`size-4 shrink-0 ${conversation.isPinned ? 'rotate-45' : 'opacity-75'}`} strokeWidth={ICON_STROKE} />
              <span className="truncate">{conversation.title}</span>
            </button>
            <button
              type="button"
              aria-expanded={menu?.id === conversation.id}
              aria-label={`Tùy chọn đoạn chat: ${conversation.title}`}
              title="Tùy chọn đoạn chat"
              onClick={(event) => {
                if (menu?.id === conversation.id) closeContextMenu();
                else openContextMenu(conversation.id, event.currentTarget);
              }}
              className={`${ICON_BUTTON} md:opacity-0 md:group-hover/row:opacity-100 md:group-focus-within/row:opacity-100 md:aria-expanded:opacity-100`}
            >
              <MoreHorizontal className="size-[17px]" strokeWidth={ICON_STROKE} />
            </button>
          </>
        )}
      </li>
    );
  };

  const selected = menu ? conversations.find((conversation) => conversation.id === menu.id) : undefined;
  const hasQuery = Boolean(search.trim());

  return (
    <>
      <div
        data-testid="sidebar-backdrop"
        aria-hidden="true"
        onClick={() => closeDrawer(true)}
        className={`fixed inset-0 z-40 bg-black/35 transition-opacity duration-200 motion-reduce:transition-none md:hidden ${
          isSidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />
      <aside
        ref={drawerRef}
        id={SIDEBAR_ID}
        aria-label="Thanh bên AgriVision"
        aria-hidden={!isSidebarOpen}
        aria-modal={isMobile && isSidebarOpen ? true : undefined}
        role={isMobile ? 'dialog' : undefined}
        inert={!isSidebarOpen}
        data-state={isSidebarOpen ? 'open' : 'closed'}
        className={`fixed inset-y-0 left-0 z-50 h-[100dvh] w-[min(19rem,calc(100vw_-_2.75rem))] shrink-0 overflow-hidden bg-[#fafafa] text-neutral-950 transition-transform duration-200 ease-out motion-reduce:transition-none dark:bg-[#191919] dark:text-neutral-100 md:relative md:z-auto md:translate-x-0 md:transition-[width] ${
          isSidebarOpen ? 'translate-x-0 shadow-2xl md:w-72 md:shadow-none' : '-translate-x-full md:w-0'
        }`}
      >
        <div
          className="flex h-full min-h-0 w-full flex-col border-r border-neutral-200 dark:border-neutral-800 md:w-72"
          style={{ paddingTop: 'max(10px, env(safe-area-inset-top))', paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <header className="flex shrink-0 items-center gap-2 px-3 pb-2.5">
            <Link
              href="/"
              onClick={closeMobileDrawer}
              className={`flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl py-1.5 pl-0.5 ${FOCUS}`}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-[13px] bg-neutral-950 text-[11px] font-bold tracking-tight text-white shadow-sm dark:bg-neutral-100 dark:text-neutral-950">
                AV
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[16px] leading-5 font-semibold tracking-[-0.035em]">AgriVision</span>
                <span className={`block truncate text-[11px] leading-4 ${SUBTLE_TEXT}`}>Trợ lý nông nghiệp</span>
              </span>
            </Link>
            <button
              ref={closeRef}
              type="button"
              title="Đóng sidebar"
              aria-label="Đóng thanh bên"
              onClick={() => closeDrawer(true)}
              className={ICON_BUTTON}
            >
              <PanelLeftClose className="size-[18px]" strokeWidth={ICON_STROKE} />
            </button>
          </header>

          <div className="shrink-0 space-y-2 px-3.5 pb-3">
            <div className="relative">
              <label htmlFor="agrivision-sidebar-search" className="sr-only">Tìm kiếm đoạn chat</label>
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" strokeWidth={ICON_STROKE} />
              <input
                ref={searchRef}
                id="agrivision-sidebar-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm kiếm lịch sử..."
                className={`h-11 w-full rounded-xl border border-neutral-200 bg-white pr-11 pl-9 text-base placeholder:text-neutral-500 [&::-webkit-search-cancel-button]:appearance-none dark:border-neutral-700 dark:bg-[#202020] dark:placeholder:text-neutral-400 md:text-[13px] ${FOCUS}`}
              />
              {search && (
                <button type="button" aria-label="Xóa tìm kiếm" onClick={() => { setSearch(''); searchRef.current?.focus(); }} className={`absolute top-0 right-0 ${ICON_BUTTON}`}>
                  <X className="size-4" strokeWidth={ICON_STROKE} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => { createNewChat(); closeMobileDrawer(); router.push('/'); }}
              className={`flex min-h-11 w-full items-center gap-3 rounded-xl bg-neutral-950 px-3 text-left text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-white ${FOCUS}`}
            >
              <SquarePen className="size-4 shrink-0" strokeWidth={ICON_STROKE} />
              <span>Đoạn chat mới</span>
            </button>
            <Link
              href="/crops"
              onClick={closeMobileDrawer}
              className={`${ACTION_ROW} border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-[#202020]`}
            >
              <BookOpen className="size-4 shrink-0" strokeWidth={ICON_STROKE} />
              <span className="min-w-0 flex-1 truncate">Toàn thư cây trồng</span>
              <ChevronRight className="size-4 shrink-0 text-neutral-500 dark:text-neutral-400" strokeWidth={ICON_STROKE} />
            </Link>
          </div>

          <section className="flex min-h-0 flex-1 flex-col border-t border-neutral-200/90 dark:border-neutral-800" aria-label="Lịch sử trò chuyện">
            <div className="flex shrink-0 items-center justify-between px-4 pt-3 pb-1.5">
              <h2 className={SECTION_LABEL}>Lịch sử trò chuyện</h2>
              {!!filtered.length && <span className={`text-[11px] tabular-nums ${SUBTLE_TEXT}`}>{filtered.length}</span>}
            </div>
            <div
              data-testid="sidebar-history"
              onScroll={() => { if (menu) closeContextMenu(); }}
              className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 pb-3 [scrollbar-width:thin]"
            >
              {filtered.length === 0 ? (
                <div className="mt-2 rounded-2xl border border-neutral-200/90 bg-white px-3.5 py-3.5 dark:border-neutral-800 dark:bg-[#202020]">
                  <span className="mb-2.5 grid size-8 place-items-center rounded-xl bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                    {hasQuery ? <Search className="size-4" strokeWidth={ICON_STROKE} /> : <MessageSquare className="size-4" strokeWidth={ICON_STROKE} />}
                  </span>
                  <p className="text-[13px] font-semibold">{hasQuery ? 'Không tìm thấy đoạn chat' : 'Chưa có đoạn chat nào'}</p>
                  <p className={`mt-0.5 text-[12px] leading-5 ${SUBTLE_TEXT}`}>
                    {hasQuery ? 'Thử dùng từ khóa khác.' : 'Các cuộc trò chuyện của bạn sẽ xuất hiện ở đây.'}
                  </p>
                </div>
              ) : (
                <>
                  {!!pinned.length && (
                    <section aria-label="Đã ghim">
                      <h3 className={`px-2.5 pb-1 ${SECTION_LABEL}`}>Đã ghim</h3>
                      <ul className="space-y-0.5">{pinned.map(renderConversation)}</ul>
                    </section>
                  )}
                  {HISTORY_BUCKETS.map((label) => grouped[label].length > 0 && (
                    <section key={label} aria-label={label}>
                      <h3 className={`px-2.5 pb-1 ${SECTION_LABEL}`}>{label}</h3>
                      <ul className="space-y-0.5">{grouped[label].map(renderConversation)}</ul>
                    </section>
                  ))}
                </>
              )}
            </div>
          </section>

          <footer className="relative shrink-0 border-t border-neutral-200 px-3.5 py-2 dark:border-neutral-800">
            <button
              type="button"
              data-testid="sidebar-help-button"
              onClick={() => { closeProfile(); closeMobileDrawer(); setIsHelpOpen(true); }}
              className={`${ACTION_ROW} mb-0.5 text-neutral-700 dark:text-neutral-300`}
            >
              <HelpCircle className="size-4 shrink-0" strokeWidth={ICON_STROKE} />
              <span>Trợ giúp &amp; Hướng dẫn</span>
            </button>
            {currentUser ? (
              <>
                <button
                  ref={accountRef}
                  type="button"
                  data-testid="profile-menu-button"
                  aria-label={`Tài khoản: ${userProfile.name}`}
                  aria-expanded={profileOpen}
                  aria-controls="agrivision-sidebar-account-menu"
                  onClick={() => { closeContextMenu(); setProfileOpen((open) => !open); }}
                  className={`${ACTION_ROW} min-h-14 border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-[#202020]`}
                >
                  <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-neutral-900 text-[11px] font-semibold text-white dark:bg-neutral-200 dark:text-neutral-950">
                    {userProfile.avatar_url ? (
                      <img src={userProfile.avatar_url} alt="" className="size-full object-cover" />
                    ) : userProfile.initials}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{userProfile.name}</span>
                    <span className={`block truncate text-[11px] ${SUBTLE_TEXT}`}>{userProfile.email || 'Tài khoản AgriVision'}</span>
                  </span>
                  <ChevronDown className={`size-4 shrink-0 text-neutral-500 transition-transform dark:text-neutral-400 ${profileOpen ? 'rotate-180' : ''}`} strokeWidth={ICON_STROKE} />
                </button>
                {profileOpen && (
                  <ProfileMenu
                    ref={profileRef}
                    onSettings={() => { closeProfile(); closeMobileDrawer(); router.push('/settings'); }}
                    onLogout={() => closeProfile()}
                  />
                )}
              </>
            ) : (
              <button
                type="button"
                data-testid="sidebar-login-button"
                onClick={() => { closeMobileDrawer(); setIsAuthModalOpen(true); }}
                className={`${ACTION_ROW} min-h-14 border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-[#202020]`}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                  <LogIn className="size-4" strokeWidth={ICON_STROKE} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold">Đăng nhập / Đăng ký</span>
                  <span className={`block text-[11px] leading-4 ${SUBTLE_TEXT}`}>Lưu lịch sử trên các thiết bị</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-neutral-500 dark:text-neutral-400" strokeWidth={ICON_STROKE} />
              </button>
            )}
          </footer>
        </div>

        {menu && selected && (
          <div
            ref={menuRef}
            aria-label="Thao tác đoạn chat"
            style={{ top: menu.top, left: menu.left, width: MENU_WIDTH }}
            className="absolute z-20 rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-neutral-700 dark:bg-[#252525]"
          >
            <button type="button" onClick={() => { togglePinConversation(menu.id); closeContextMenu(true); }} className={ACTION_ROW}>
              <Pin className={`size-4 ${selected.isPinned ? 'rotate-45' : ''}`} strokeWidth={ICON_STROKE} />
              {selected.isPinned ? 'Bỏ ghim' : 'Ghim'}
            </button>
            <button type="button" onClick={() => { setEditing({ id: menu.id, title: selected.title }); closeContextMenu(); }} className={ACTION_ROW}>
              <Pencil className="size-4" strokeWidth={ICON_STROKE} />
              Đổi tên
            </button>
            <button
              type="button"
              onClick={() => {
                deleteConversation(menu.id);
                closeContextMenu();
                requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
              }}
              className={`${ACTION_ROW} text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30`}
            >
              <Trash2 className="size-4" strokeWidth={ICON_STROKE} />
              Xoá
            </button>
          </div>
        )}
      </aside>
    </>
  );
}
