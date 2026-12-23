'use client';

import type { Ref } from 'react';
import { LogOut, Settings } from 'lucide-react';
import { useChat } from '@/context/ChatContext';

type ProfileMenuProps = {
  ref: Ref<HTMLDivElement>;
  onSettings: () => void;
  onLogout: () => void;
};

const ITEM = 'flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] font-normal transition-colors md:min-h-9 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-600 dark:focus-visible:outline-neutral-300';

export default function ProfileMenu({ ref, onSettings, onLogout }: ProfileMenuProps) {
  const { logout } = useChat();

  return (
    <div
      ref={ref}
      id="agrivision-sidebar-account-menu"
      aria-label="Thao tác tài khoản"
      className="absolute inset-x-0 bottom-[3.25rem] z-10 rounded-lg border border-neutral-200 bg-white p-1 shadow-md md:bottom-12 dark:border-neutral-700 dark:bg-[#252525]"
    >
      <button
        type="button"
        data-testid="profile-settings-button"
        onClick={onSettings}
        className={`${ITEM} hover:bg-neutral-100 dark:hover:bg-neutral-800`}
      >
        <Settings className="size-[15px] shrink-0" strokeWidth={1.6} />
        <span>Xem trang cài đặt</span>
      </button>
      <button
        type="button"
        onClick={() => { onLogout(); logout(); }}
        className={`${ITEM} text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30`}
      >
        <LogOut className="size-[15px] shrink-0" strokeWidth={1.6} />
        <span>Đăng xuất</span>
      </button>
    </div>
  );
}
