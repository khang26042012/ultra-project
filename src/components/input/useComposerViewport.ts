'use client';

import { useEffect } from 'react';
import type { RefObject } from 'react';

/** Fit the chat to the visual rather than layout viewport while the mobile IME is open. */
export function useComposerViewport(rootRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const viewport = window.visualViewport;
    const pointer = window.matchMedia('(pointer: coarse)');
    let frame: number | undefined;
    let keyboard = false;
    let restingHeight = Math.max(window.innerHeight, viewport?.height ?? 0);
    let lastWidth = window.innerWidth;
    let lastHeight: number | undefined;
    let lastTop: number | undefined;

    const update = () => {
      frame = undefined;
      const layoutHeight = window.innerHeight;
      const visualHeight = viewport?.height || layoutHeight;
      const visualScale = viewport?.scale ?? 1;
      const isZoomed = Math.abs(visualScale - 1) >= 0.025;
      const active = document.activeElement;
      const typing = active instanceof HTMLTextAreaElement &&
        active.hasAttribute('data-composer-text-entry') && root.contains(active);

      // Orientation/large layout width changes start a new baseline; browser chrome
      // motion and small IME-toolbar resizes should not repeatedly toggle the state.
      if (Math.abs(lastWidth - window.innerWidth) > 64) {
        restingHeight = Math.max(layoutHeight, visualHeight);
      }
      lastWidth = window.innerWidth;
      const enter = Math.max(90, Math.min(130, restingHeight * 0.17));
      const occluded = Math.max(0, layoutHeight - visualHeight, restingHeight - visualHeight);
      const softInput = pointer.matches || navigator.maxTouchPoints > 0;
      const next = softInput && !isZoomed && (typing || keyboard) &&
        occluded >= (keyboard ? enter * 0.62 : enter);

      if (!next && !isZoomed) {
        if (!typing) restingHeight = Math.max(layoutHeight, visualHeight);
        else restingHeight = Math.max(restingHeight, layoutHeight, visualHeight);
      }
      if (keyboard !== next) {
        keyboard = next;
        root.dataset.keyboardOpen = String(keyboard);
      }
      const height = keyboard ? Math.round(visualHeight) : undefined;
      const top = keyboard ? Math.max(0, Math.round(viewport?.offsetTop ?? 0)) : undefined;
      if (height !== lastHeight) {
        if (height === undefined) root.style.removeProperty('--agrivision-chat-height');
        else root.style.setProperty('--agrivision-chat-height', height + 'px');
        lastHeight = height;
      }
      if (top !== lastTop) {
        if (top === undefined) root.style.removeProperty('--agrivision-chat-top');
        else root.style.setProperty('--agrivision-chat-top', top + 'px');
        lastTop = top;
      }
    };
    const schedule = () => {
      if (frame === undefined) frame = window.requestAnimationFrame(update);
    };

    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    root.addEventListener('focusin', schedule);
    root.addEventListener('focusout', schedule);
    schedule();
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      root.removeEventListener('focusin', schedule);
      root.removeEventListener('focusout', schedule);
      root.style.removeProperty('--agrivision-chat-height');
      root.style.removeProperty('--agrivision-chat-top');
      delete root.dataset.keyboardOpen;
    };
  }, [rootRef]);
}
