'use client';

import type { Ref } from 'react';
import { LogOut, Settings } from 'lucide-react';
import { useChat } from '@/context/ChatContext';

type ProfileMenuProps = {
  ref: Ref<HTMLDivElement>;
  onSettings: () => void;
  onLogout: () => void;
};

const ITEM = 'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-600 dark:focus-visible:outline-neutral-300';

export default function ProfileMenu({ ref, onSettings, onLogout }: ProfileMenuProps) {
  const { logout } = useChat();

  return (
    <div
      ref={ref}
      id="agrivision-sidebar-account-menu"
      aria-label="Thao tác tài khoản"
      className="absolute inset-x-3.5 bottom-[4.25rem] z-10 rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-neutral-700 dark:bg-[#252525]"
    >
      <p className="px-3 pt-2 pb-1 text-[10px] font-semibold tracking-[0.13em] text-neutral-600 uppercase dark:text-neutral-400">Tài khoản</p>
      <button
        type="button"
        data-testid="profile-settings-button"
        onClick={onSettings}
        className={`${ITEM} hover:bg-neutral-100 dark:hover:bg-neutral-800`}
      >
        <Settings className="size-4 shrink-0" strokeWidth={1.65} />
        <span>Xem trang cài đặt</span>
      </button>
      <button
        type="button"
        onClick={() => { onLogout(); logout(); }}
        className={`${ITEM} text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30`}
      >
        <LogOut className="size-4 shrink-0" strokeWidth={1.65} />
        <span>Đăng xuất</span>
      </button>
    </div>
  );
}
