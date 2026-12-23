'use client';

import React, { useEffect, useRef } from 'react';
import { ChatProvider, useChat } from '@/context/ChatContext';
import AppSidebar, { SidebarControls, useMobileSidebar } from '@/components/sidebar/AppSidebar';
import EmptyState from '@/components/chat/EmptyState';
import MessageList from '@/components/chat/MessageList';
import FloatingInputIsland from '@/components/input/FloatingInputIsland';
import HelpModal from '@/components/modals/HelpModal';
import UpgradeModal from '@/components/modals/UpgradeModal';
import AuthModal from '@/components/modals/AuthModal';

function ChatApp() {
  const { activeConversation, isSidebarOpen, createNewChat } = useChat();
  const isMobile = useMobileSidebar();
  const sidebarTrigger = useRef<HTMLButtonElement>(null);
  const viewportRoot = useRef<HTMLDivElement>(null);

  // On browsers which resize only the visual viewport for the keyboard, keep
  // the bottom composer inside that visible area. Do not move it during pinch zoom.
  useEffect(() => {
    const root = viewportRoot.current;
    const viewport = window.visualViewport;
    if (!root || !viewport) return;
    let frame = 0;
    const update = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (Math.abs(viewport.scale - 1) < 0.02 && window.innerHeight - viewport.height > 65) {
          root.style.setProperty('--agrivision-chat-height', `${Math.round(viewport.height)}px`);
        } else {
          root.style.removeProperty('--agrivision-chat-height');
        }
      });
    };
    update();
    viewport.addEventListener('resize', update);
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
      root.style.removeProperty('--agrivision-chat-height');
    };
  }, []);

  const hasMessages = activeConversation && activeConversation.messages.length > 0;

  return (
    <div ref={viewportRoot} className="flex h-[var(--agrivision-chat-height,100dvh)] w-screen overflow-hidden bg-[#ffffff] dark:bg-[#171717] text-[#0d0d0d] dark:text-[#ececec] no-scrollbar">
      <AppSidebar isMobile={isMobile} triggerRef={sidebarTrigger} />

      <div
        inert={isMobile && isSidebarOpen}
        className="flex-1 flex flex-col h-full min-w-0 relative bg-[#ffffff] dark:bg-[#171717]"
      >
        <SidebarControls triggerRef={sidebarTrigger} onNewChat={createNewChat} />

        <main className="flex-1 flex flex-col min-h-0 overflow-hidden relative bg-[#ffffff] dark:bg-[#171717]">
          {hasMessages ? (
            <>
              <MessageList messages={activeConversation.messages} />
              <div className="shrink-0 bg-gradient-to-t from-[#ffffff] via-[#ffffff]/95 to-transparent dark:from-[#171717] dark:via-[#171717]/95 pt-2 sm:pt-4">
                <FloatingInputIsland />
              </div>
            </>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
              <EmptyState />
            </div>
          )}
        </main>

      </div>

      <HelpModal />
      <UpgradeModal />
      <AuthModal />
    </div>
  );
}

export default function Home() {
  return (
    <ChatProvider>
      <ChatApp />
    </ChatProvider>
  );
}
