'use client';

import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { Conversation, Message, ThemeMode, User, SearchSource, FontSizeOption, ChatContextType, VisionNotice } from '@/types/chat';
import { isCandidateVisionSource } from '@/types/chat';
import { getInitials, generateId, safeSetLocalStorage } from '@/lib/utils';

import { CHAT_MODEL_STORAGE_KEY, HYDROGEN_HIGH, normalizeChatModel, type ChatModelId } from '@/lib/chatModels';

export { AVAILABLE_MODELS } from '@/lib/chatModels';

const INITIAL_CONVERSATIONS: Conversation[] = [];

const ChatContext = createContext<ChatContextType | undefined>(undefined);

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>(INITIAL_CONVERSATIONS);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [selectedModel, setSelectedModelState] = useState<ChatModelId>(HYDROGEN_HIGH);
  const [theme, setThemeState] = useState<ThemeMode>('light');
  const [fontSize, setFontSizeState] = useState<FontSizeOption>('medium');
  const [isWebSearchEnabled, setIsWebSearchEnabledState] = useState<boolean>(true);
  const [experimentalYolo, setExperimentalYoloState] = useState(false);
  const [isAutoScrollEnabled, setIsAutoScrollEnabledState] = useState<boolean>(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const [isUpgradeOpen, setIsUpgradeOpen] = useState<boolean>(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [customAvatar, setCustomAvatar] = useState<string | undefined>(undefined);

  const abortControllerRef = useRef<AbortController | null>(null);
  const isSendingRef = useRef<boolean>(false);
  const conversationsRef = useRef<Conversation[]>(conversations);
  conversationsRef.current = conversations;
  const isHydratedRef = useRef<boolean>(false);
  const hydratedUserIdRef = useRef<string | null>(null);
  const loadRevisionRef = useRef(0);
  const conversationSyncQueue = useRef(new Map<string, Promise<void>>());
  const deletedConversationIds = useRef(new Set<string>());
  const clearSyncQueue = useRef(new Map<string, Promise<unknown>>());

  const selectedModelRef = useRef<ChatModelId>(HYDROGEN_HIGH);

  const applySelectedModel = useCallback((value: unknown) => {
    const model = normalizeChatModel(value);
    selectedModelRef.current = model;
    setSelectedModelState(model);
    return model;
  }, []);

  const setSelectedModel = useCallback((value: string) => {
    const model = applySelectedModel(value);
    try {
      localStorage.setItem(CHAT_MODEL_STORAGE_KEY, model);
    } catch {}
  }, [applySelectedModel]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(CHAT_MODEL_STORAGE_KEY);
      if (stored) {
        const model = applySelectedModel(stored);
        if (model !== stored) localStorage.setItem(CHAT_MODEL_STORAGE_KEY, model);
      }
    } catch {}

    const onStorage = (event: StorageEvent) => {
      if (event.key === CHAT_MODEL_STORAGE_KEY) applySelectedModel(event.newValue);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [applySelectedModel]);

  // Safe client-only read for custom avatar to prevent Hydration Mismatch
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('agrivision_custom_avatar');
      if (saved) setCustomAvatar(saved);
    }
  }, []);

  // Helper to resolve user-scoped storage keys
  const getChatStorageKey = useCallback((userId?: string) => {
    return `agrivision_chats_${userId || 'guest'}`;
  }, []);

  const getActiveConvStorageKey = useCallback((userId?: string) => {
    return `agrivision_active_conv_${userId || 'guest'}`;
  }, []);

  const persistActiveConversationId = useCallback(
    (convId: string | null, userId?: string) => {
      if (typeof window === 'undefined') return;
      try {
        const key = getActiveConvStorageKey(userId);
        if (convId) {
          localStorage.setItem(key, convId);
        } else {
          localStorage.removeItem(key);
        }
      } catch {
        // ignore
      }
    },
    [getActiveConvStorageKey]
  );

  // Cloudflare D1 Sync Helpers
  const syncProfileToD1 = useCallback(async (user: User) => {
    try {
      await fetch('/api/db/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsertProfile',
          id: user.id,
          email: user.email.toLowerCase().trim(),
          name: user.name,
          passwordHash: user.passwordHash,
          avatar_url: user.avatar_url || null,
          role: 'farmer',
        }),
      });
    } catch (err) {
      console.warn('D1 profile sync error:', err);
    }
  }, []);

  const syncConversationToD1 = useCallback(
    async (conv: Conversation, userId?: string, messages?: Message[]) => {
      if (!userId || deletedConversationIds.current.has(conv.id)) return;
      const previous = conversationSyncQueue.current.get(conv.id) ?? Promise.resolve();
      const clearBarrier = clearSyncQueue.current.get(userId) ?? Promise.resolve();
      const task = Promise.allSettled([previous, clearBarrier]).then(async () => {
        if (deletedConversationIds.current.has(conv.id)) return;
        try {
          const response = await fetch('/api/db/conversations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: conv.id,
              userId,
              title: conv.title,
              model: conv.model || selectedModelRef.current,
              isPinned: Boolean(conv.isPinned),
              group: conv.group || 'Today',
              updatedAt: conv.updatedAt || new Date().toISOString(),
              messages: messages?.map((message) => isCandidateVisionSource(message.vision?.source)
                ? { ...message, annotatedImageUrl: undefined, visionDetailImageUrl: undefined, vision: undefined }
                : message),
            }),
            signal: AbortSignal.timeout(20000),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
        } catch (err) {
          console.warn('D1 conversation sync error:', err);
        }
      });
      conversationSyncQueue.current.set(conv.id, task);
      await task;
      if (conversationSyncQueue.current.get(conv.id) === task) conversationSyncQueue.current.delete(conv.id);
    },
    []
  );

  const deleteConversationFromD1 = useCallback(async (convId: string) => {
    try {
      await fetch(`/api/db/conversations?id=${encodeURIComponent(convId)}`, {
        method: 'DELETE',
      });
    } catch (err) {
      console.warn('D1 delete conversation error:', err);
    }
  }, []);

  // Auto-heal dangling streaming/thinking flags in loaded conversations
  const sanitizeLoadedConversations = (list: Conversation[]): Conversation[] => {
    return (list || []).map((conv) => ({
      ...conv,
      messages: (conv.messages || []).map((m) => ({
        ...m,
        isStreaming: false,
        isThinking: false,
        visionSegmenting: false,
      })),
    }));
  };

  // Merge remote D1 conversations with local-only / newer local conversations
  const mergeConversations = (remote: Conversation[], local: Conversation[]): Conversation[] => {
    const map = new Map<string, Conversation>();
    for (const conv of remote) {
      map.set(conv.id, conv);
    }

    for (const localConv of local) {
      const existing = map.get(localConv.id);
      if (!existing) {
        map.set(localConv.id, localConv);
        continue;
      }

      const msgMap = new Map<string, Message>();
      for (const m of existing.messages || []) {
        msgMap.set(m.id, m);
      }
      for (const m of localConv.messages || []) {
        const prevMsg = msgMap.get(m.id);
        if (!prevMsg || (!prevMsg.content && m.content)) {
          msgMap.set(m.id, m);
        }
      }

      const remoteTime = Date.parse(existing.updatedAt || '') || 0;
      const localTime = Date.parse(localConv.updatedAt || '') || 0;
      const useLocalMeta = localTime > remoteTime;

      map.set(localConv.id, {
        ...existing,
        title: useLocalMeta ? localConv.title : existing.title,
        isPinned: useLocalMeta ? Boolean(localConv.isPinned) : Boolean(existing.isPinned),
        group: useLocalMeta ? localConv.group : existing.group,
        updatedAt: useLocalMeta ? localConv.updatedAt : existing.updatedAt,
        messages: Array.from(msgMap.values()),
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      const ta = Date.parse(a.updatedAt || '') || 0;
      const tb = Date.parse(b.updatedAt || '') || 0;
      return tb - ta;
    });
  };

  // Load conversations for user: merge Cloudflare D1 + localStorage
  const loadConversationsForUser = useCallback(
    async (userId?: string) => {
      const revision = ++loadRevisionRef.current;
      isHydratedRef.current = false;
      setIsHydrated(false);

      const key = getChatStorageKey(userId);
      let localConvs: Conversation[] = [];
      try {
        const local = localStorage.getItem(key);
        if (local) {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed)) {
            localConvs = parsed;
          }
        }
      } catch {
        // ignore
      }

      let remoteConvs: Conversation[] = [];
      let remoteLoaded = false;
      if (userId) {
        try {
          const res = await fetch(
            `/api/db/conversations?userId=${encodeURIComponent(userId)}`,
            { cache: 'no-store', signal: AbortSignal.timeout(10000) }
          );
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data?.conversations)) {
              remoteConvs = data.conversations;
              remoteLoaded = true;
            }
          }
        } catch (d1Err) {
          console.warn('D1 load fallback to local:', d1Err);
        }
      }

      if (loadRevisionRef.current !== revision) return;
      // A different tab may have saved messages while history was loading.
      try {
        const latest = JSON.parse(localStorage.getItem(key) || '[]');
        if (Array.isArray(latest)) localConvs = latest;
      } catch {}

      const merged = sanitizeLoadedConversations(
        (userId ? mergeConversations(remoteConvs, localConvs) : localConvs).filter(c => !deletedConversationIds.current.has(c.id))
      );

      // Retry only missing messages or local metadata newer than the remote snapshot.
      // An unsuccessful read is not evidence that server-side records disappeared.
      if (userId && remoteLoaded && localConvs.length > 0) {
        const remoteById = new Map(remoteConvs.map(c => [c.id, c]));
        for (const localConv of localConvs) {
          const remote = remoteById.get(localConv.id);
          const remoteMessages = new Map((remote?.messages || []).map(m => [m.id, m]));
          const missing = localConv.messages.filter(m => {
            const saved = remoteMessages.get(m.id);
            return !saved || (!saved.content && Boolean(m.content));
          });
          const newer = (Date.parse(localConv.updatedAt || '') || 0) > (Date.parse(remote?.updatedAt || '') || 0);
          if (!remote || missing.length || newer) {
            const mergedConv = merged.find(c => c.id === localConv.id);
            if (mergedConv) void syncConversationToD1(mergedConv, userId, missing);
          }
        }
      }

      safeSetLocalStorage(key, merged);
      conversationsRef.current = merged;
      setConversations(merged);

      // Restore activeConversationId if it exists in loaded conversations
      let restoredActiveId: string | null = null;
      try {
        const savedActiveId = localStorage.getItem(getActiveConvStorageKey(userId));
        if (savedActiveId && merged.some((c) => c.id === savedActiveId)) {
          restoredActiveId = savedActiveId;
        }
      } catch {
        // ignore
      }
      setActiveConversationId(restoredActiveId);

      hydratedUserIdRef.current = userId || 'guest';
      isHydratedRef.current = true;
      setIsHydrated(true);
    },
    [getChatStorageKey, getActiveConvStorageKey, syncConversationToD1]
  );

  // Apply theme class to HTML element with persistence
  const setTheme = (newTheme: ThemeMode) => {
    setThemeState(newTheme);
    try {
      localStorage.setItem('agrivision-theme', newTheme);
      if (currentUser) {
        localStorage.setItem(`agrivision_settings_${currentUser.id}`, JSON.stringify({ theme: newTheme }));
      }
    } catch {
      // ignore
    }
    const root = document.documentElement;
    if (newTheme === 'dark') {
      root.classList.add('dark');
    } else if (newTheme === 'light') {
      root.classList.remove('dark');
    } else {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      if (prefersDark) {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
    }
  };

  // Font size setting with persistence
  const setFontSize = (size: FontSizeOption) => {
    setFontSizeState(size);
    try {
      localStorage.setItem('agrivision-font-size', size);
    } catch {
      // ignore
    }
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-font-size', size);
      const sizeMap = { small: '13px', medium: '15px', large: '17px' };
      document.documentElement.style.setProperty('--app-font-size', sizeMap[size]);
    }
  };

  const setIsWebSearchEnabled = (enabled: boolean) => {
    setIsWebSearchEnabledState(enabled);
    try {
      localStorage.setItem('agrivision-web-search', enabled ? 'true' : 'false');
    } catch {
      // ignore
    }
  };

  const setIsAutoScrollEnabled = (enabled: boolean) => {
    setIsAutoScrollEnabledState(enabled);
    try {
      localStorage.setItem('agrivision-auto-scroll', enabled ? 'true' : 'false');
    } catch {
      // ignore
    }
  };

  const setExperimentalYolo = (enabled: boolean) => {
    setExperimentalYoloState(enabled);
    try { localStorage.setItem('agrivision-experimental-yolo', enabled ? 'true' : 'false'); } catch {}
  };

  // Initial load
  useEffect(() => {
    let initialTheme: ThemeMode = 'light';
    let initialFontSize: FontSizeOption = 'medium';
    let initialWebSearch = true;
    let initialAutoScroll = true;
    let initialExperimentalYolo = false;

    try {
      const savedTheme = localStorage.getItem('agrivision-theme') as ThemeMode | null;
      if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') {
        initialTheme = savedTheme;
      }
      const savedSize = localStorage.getItem('agrivision-font-size') as FontSizeOption | null;
      if (savedSize === 'small' || savedSize === 'medium' || savedSize === 'large') {
        initialFontSize = savedSize;
      }
      const savedSearch = localStorage.getItem('agrivision-web-search');
      if (savedSearch !== null) {
        initialWebSearch = savedSearch === 'true';
      }
      initialExperimentalYolo = localStorage.getItem('agrivision-experimental-yolo') === 'true';
      const savedScroll = localStorage.getItem('agrivision-auto-scroll');
      if (savedScroll !== null) {
        initialAutoScroll = savedScroll === 'true';
      }
    } catch {
      // ignore
    }

    setTheme(initialTheme);
    setFontSize(initialFontSize);
    setIsWebSearchEnabledState(initialWebSearch);
    setIsAutoScrollEnabledState(initialAutoScroll);
    setExperimentalYoloState(initialExperimentalYolo);

    if (typeof window !== 'undefined') {
      setIsSidebarOpen(window.innerWidth >= 768);

      try {
        const rawUser = localStorage.getItem('agrivision_current_user');
        if (rawUser) {
          const user: User = JSON.parse(rawUser);
          setCurrentUser(user);
          loadConversationsForUser(user.id);
        } else {
          loadConversationsForUser();
        }
      } catch {
        loadConversationsForUser();
      }
    }
  }, [loadConversationsForUser]);

  // Synchronize across browser tabs
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (e: StorageEvent) => {
      const key = getChatStorageKey(currentUser?.id);
      if (e.key === key && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setConversations(sanitizeLoadedConversations(parsed));
          }
        } catch {}
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [currentUser?.id, getChatStorageKey]);

  // Persist conversations to localStorage via effect (guarded by isHydrated + matching user)
  useEffect(() => {
    if (!isHydrated) return;
    const activeUserKey = currentUser?.id || 'guest';
    if (hydratedUserIdRef.current !== activeUserKey) return;
    safeSetLocalStorage(getChatStorageKey(currentUser?.id), conversations);
  }, [conversations, isHydrated, currentUser?.id, getChatStorageKey]);

  // Persist activeConversationId to localStorage via effect (guarded by isHydrated + matching user)
  useEffect(() => {
    if (!isHydrated) return;
    const activeUserKey = currentUser?.id || 'guest';
    if (hydratedUserIdRef.current !== activeUserKey) return;
    persistActiveConversationId(activeConversationId, currentUser?.id);
  }, [activeConversationId, isHydrated, currentUser?.id, persistActiveConversationId]);

  // Persist conversations synchronously when hydrated
  const updateAndPersistConversations = useCallback(
    (updater: (prev: Conversation[]) => Conversation[]) => {
      if (!isHydratedRef.current || hydratedUserIdRef.current !== (currentUser?.id || 'guest')) return;
      setConversations((prev) => {
        const updated = updater(prev);
        conversationsRef.current = updated;
        if (isHydratedRef.current && hydratedUserIdRef.current === (currentUser?.id || 'guest')) {
          safeSetLocalStorage(getChatStorageKey(currentUser?.id), updated);
        }
        return updated;
      });
    },
    [currentUser?.id, getChatStorageKey]
  );

  // Authentication: Register
  const register = async (name: string, email: string, password: string) => {
    try {
      const cleanEmail = email.toLowerCase().trim();
      const cleanPass = password.trim();
      const newUserId = generateId('user');

      const res = await fetch('/api/db/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register',
          id: newUserId,
          name: name.trim(),
          email: cleanEmail,
          password: cleanPass,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        return {
          success: false,
          error: data?.error || `Lỗi kết nối máy chủ (${res.status})`,
        };
      }

      const registeredUser: User = data.user;

      if (data.healed) {
        localStorage.setItem('agrivision_current_user', JSON.stringify(registeredUser));
        setCurrentUser(registeredUser);
        await loadConversationsForUser(registeredUser.id);
        return { success: true };
      }

      // Lưu bản sao vào localStorage để hoạt động tức thì
      let users: User[] = [];
      try {
        const localUsers = localStorage.getItem('agrivision_users');
        if (localUsers) users = JSON.parse(localUsers);
      } catch {}
      users = users.filter((u) => u.email.toLowerCase() !== cleanEmail);
      users.push(registeredUser);
      localStorage.setItem('agrivision_users', JSON.stringify(users));
      localStorage.setItem('agrivision_current_user', JSON.stringify(registeredUser));

      // Di chuyển các đoạn chat khách (guest) sang tài khoản mới và đồng bộ cả conversations + messages lên D1
      const guestKey = getChatStorageKey();
      const guestChats = localStorage.getItem(guestKey);
      const guestActiveId = localStorage.getItem(getActiveConvStorageKey());

      ++loadRevisionRef.current;
      isHydratedRef.current = false;
      setIsHydrated(false);
      setCurrentUser(registeredUser);

      if (guestChats) {
        try {
          const parsed: Conversation[] = JSON.parse(guestChats);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const sanitized = sanitizeLoadedConversations(parsed);
            safeSetLocalStorage(getChatStorageKey(registeredUser.id), sanitized);
            conversationsRef.current = sanitized;
            setConversations(sanitized);

            if (guestActiveId && sanitized.some((c) => c.id === guestActiveId)) {
              setActiveConversationId(guestActiveId);
              persistActiveConversationId(guestActiveId, registeredUser.id);
            }

            hydratedUserIdRef.current = registeredUser.id;
            isHydratedRef.current = true;
            setIsHydrated(true);

            for (const conv of sanitized) {
              await syncConversationToD1(conv, registeredUser.id, conv.messages);
            }
          }
          localStorage.removeItem(guestKey);
          localStorage.removeItem(getActiveConvStorageKey());
        } catch {}
      }
      if (!isHydratedRef.current || hydratedUserIdRef.current !== registeredUser.id) {
        await loadConversationsForUser(registeredUser.id);
      }

      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: (err as Error)?.message || 'Lỗi đăng ký tài khoản' };
    }
  };

  // Authentication: Login
  const login = async (email: string, password: string) => {
    try {
      const cleanEmail = email.toLowerCase().trim();
      const cleanPass = password.trim();

      // 1. Truy vấn trực tiếp tài khoản từ Cloudflare D1
      let notFound = false;
      try {
        const res = await fetch('/api/db/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'login',
            email: cleanEmail,
            password: cleanPass,
          }),
        });
        const data = await res.json();

        if (res.ok && data?.user) {
          const loggedUser: User = data.user;

          // Lưu session vào localStorage
          localStorage.setItem('agrivision_current_user', JSON.stringify(loggedUser));
          isHydratedRef.current = false;
          setIsHydrated(false);
          setCurrentUser(loggedUser);

          // Đồng bộ danh sách users cục bộ
          try {
            let users: User[] = [];
            const localUsers = localStorage.getItem('agrivision_users');
            if (localUsers) users = JSON.parse(localUsers);
            users = users.filter((u) => u.email.toLowerCase() !== cleanEmail);
            users.push(loggedUser);
            localStorage.setItem('agrivision_users', JSON.stringify(users));
          } catch {}

          // Tải toàn bộ danh sách hội thoại từ Cloud về (merge với local)
          await loadConversationsForUser(loggedUser.id);
          return { success: true };
        }

        if (res.status === 401) {
          return { success: false, error: data?.error || 'Mật khẩu không chính xác' };
        }
        notFound = Boolean(data?.notFound) || res.status === 404;
      } catch (d1Err) {
        console.warn('D1 login query error, checking local fallback:', d1Err);
      }

      // 2. Dự phòng: Nếu mất mạng hoặc chưa kịp lên DB, kiểm tra localStorage
      let localUsers: User[] = [];
      try {
        const raw = localStorage.getItem('agrivision_users');
        if (raw) localUsers = JSON.parse(raw);
      } catch {}

      const localMatch = localUsers.find(
        (u) => u.email.toLowerCase() === cleanEmail && u.passwordHash === cleanPass
      );

      if (localMatch) {
        syncProfileToD1(localMatch);
        localStorage.setItem('agrivision_current_user', JSON.stringify(localMatch));
        isHydratedRef.current = false;
        setIsHydrated(false);
        setCurrentUser(localMatch);
        await loadConversationsForUser(localMatch.id);
        return { success: true };
      }

      return {
        success: false,
        error: notFound ? 'Email hoặc mật khẩu không chính xác' : 'Email hoặc mật khẩu không chính xác',
      };
    } catch (err: unknown) {
      return { success: false, error: (err as Error)?.message || 'Lỗi đăng nhập' };
    }
  };

  // Authentication: Logout
  const logout = () => {
    stopStreaming();
    isHydratedRef.current = false;
    setIsHydrated(false);
    setCurrentUser(null);
    setActiveConversationId(null);
    try {
      localStorage.removeItem('agrivision_current_user');
    } catch {
      // ignore
    }
    loadConversationsForUser();
  };

  // Clear chat history for current user
  const clearChatHistory = () => {
    stopStreaming();
    for (const c of conversationsRef.current) deletedConversationIds.current.add(c.id);
    if (currentUser?.id) {
      const userId = currentUser.id;
      const pending = conversationsRef.current.map(c => conversationSyncQueue.current.get(c.id) ?? Promise.resolve());
      const previousClear = clearSyncQueue.current.get(userId) ?? Promise.resolve();
      const clearTask = Promise.allSettled([...pending, previousClear]).then(() => fetch(`/api/db/conversations?userId=${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        signal: AbortSignal.timeout(20000),
      })).catch((err) => console.warn('D1 clear chat history error:', err));
      clearSyncQueue.current.set(userId, clearTask);
      void clearTask.finally(() => {
        if (clearSyncQueue.current.get(userId) === clearTask) clearSyncQueue.current.delete(userId);
      });
    }
    updateAndPersistConversations(() => []);
    setActiveConversationId(null);
    persistActiveConversationId(null, currentUser?.id);
  };

  // Export JSON Backup
  const exportBackupJson = () => {
    const backupData = {
      project: 'AgriVision',
      version: '1.0.0',
      exportDate: new Date().toISOString(),
      user: currentUser ? { id: currentUser.id, name: currentUser.name, email: currentUser.email } : null,
      conversations,
    };
    const jsonStr = JSON.stringify(backupData, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agrivision-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const toggleSidebar = () => {
    setIsSidebarOpen((prev) => !prev);
  };

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;

  // Stop active AI stream
  const stopStreaming = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    isSendingRef.current = false;
    setIsStreaming(false);
  }, []);

  const createNewChat = () => {
    stopStreaming();
    setActiveConversationId(null);
    persistActiveConversationId(null, currentUser?.id);
  };

  const selectConversation = (id: string) => {
    stopStreaming();
    setActiveConversationId(id);
    persistActiveConversationId(id, currentUser?.id);
  };

  const deleteConversation = (id: string) => {
    stopStreaming();
    deletedConversationIds.current.add(id);
    if (currentUser?.id) void (conversationSyncQueue.current.get(id) ?? Promise.resolve()).then(() => deleteConversationFromD1(id));
    updateAndPersistConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(null);
      persistActiveConversationId(null, currentUser?.id);
    }
  };

  const renameConversation = (id: string, newTitle: string) => {
    updateAndPersistConversations((prev) =>
      prev.map((c) => {
        if (c.id === id) {
          const updated = { ...c, title: newTitle, updatedAt: new Date().toISOString() };
          syncConversationToD1(updated, currentUser?.id);
          return updated;
        }
        return c;
      })
    );
  };

  const togglePinConversation = (id: string) => {
    updateAndPersistConversations((prev) =>
      prev.map((c) => {
        if (c.id === id) {
          const updated = { ...c, isPinned: !c.isPinned, updatedAt: new Date().toISOString() };
          syncConversationToD1(updated, currentUser?.id);
          return updated;
        }
        return c;
      })
    );
  };

  // Multi-step Agent Loop with Web Search & Reasoning Streaming
  const sendMessage = async (content: string, imageUrl?: string, thinkActive = false) => {
    const trimmedContent = content.trim();
    if ((!trimmedContent && !imageUrl) || isStreaming || isSendingRef.current || !isHydratedRef.current || hydratedUserIdRef.current !== (currentUser?.id || 'guest')) return;

    // Mutex lock to prevent double clicks / race conditions
    isSendingRef.current = true;

    const userMessage: Message = {
      id: generateId('msg-user'),
      role: 'user',
      content: trimmedContent || (imageUrl ? 'Chẩn đoán hình ảnh bệnh cây đính kèm' : ''),
      imageUrl: imageUrl || undefined,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    let targetConvId = activeConversationId;
    let currentMessages: Message[] = [];

    // Verify targetConvId exists in current memory state
    const existingConv = targetConvId ? conversationsRef.current.find((c) => c.id === targetConvId) : null;

    if (!targetConvId || !existingConv) {
      const titleCandidate = trimmedContent || 'Chẩn đoán hình ảnh';
      const newTitle = titleCandidate.length > 32 ? `${titleCandidate.slice(0, 32)}...` : titleCandidate;
      targetConvId = generateId('conv');
      const newConv: Conversation = {
        id: targetConvId,
        title: newTitle,
        group: 'Today',
        isPinned: false,
        updatedAt: new Date().toISOString(),
        model: selectedModelRef.current,
        messages: [userMessage],
      };
      updateAndPersistConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(targetConvId);
      persistActiveConversationId(targetConvId, currentUser?.id);
      currentMessages = [userMessage];

      // Display and stream immediately; D1 writes run in order in the background.
      void syncConversationToD1(newConv, currentUser?.id, [userMessage]);

      // Fast titling trigger
      const convIdToName = targetConvId;
      fetch('/api/chat/title', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmedContent || 'Chẩn đoán hình ảnh' }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data?.title) {
            updateAndPersistConversations((prev) =>
              prev.map((c) => {
                if (c.id === convIdToName) {
                  const updatedWithTitle = { ...c, title: data.title };
                  syncConversationToD1(updatedWithTitle, currentUser?.id);
                  return updatedWithTitle;
                }
                return c;
              })
            );
          }
        })
        .catch((err) => console.warn('Fast titling trigger error:', err));
    } else {
      currentMessages = [...existingConv.messages, userMessage];
      const nowIso = new Date().toISOString();
      const updatedConv: Conversation = {
        ...existingConv,
        messages: currentMessages,
        updatedAt: nowIso,
      };
      updateAndPersistConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                messages: [...c.messages, userMessage],
                updatedAt: nowIso,
              }
            : c
        )
      );

      void syncConversationToD1(updatedConv, currentUser?.id, [userMessage]);
    }

    // Save the parent and both messages together at completion, including when
    // the first save failed. Do not recreate a locally deleted conversation.
    const persistTurn = (assistantMessage: Message) => {
      const conversation = conversationsRef.current.find(c => c.id === targetConvId);
      if (!conversation || !currentUser?.id) return;
      void syncConversationToD1({
        ...conversation,
        updatedAt: new Date().toISOString(),
      }, currentUser.id, [userMessage, assistantMessage]);
    };

    // Set up placeholder for streaming response
    const aiMessageId = generateId('msg-ai');
    const initialAiMessage: Message = {
      id: aiMessageId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isStreaming: true,
      isThinking: true,
      thought: '',
    };

    updateAndPersistConversations((prev) =>
      prev.map((c) =>
        c.id === targetConvId
          ? { ...c, messages: [...c.messages, initialAiMessage] }
          : c
      )
    );

    setIsStreaming(true);
    abortControllerRef.current = new AbortController();

    // Prepare full API history for AI Gateway
    const apiMessages = currentMessages.map((m) => {
      if (m.imageUrl) {
        return {
          role: m.role,
          content: [
            { type: 'text', text: m.content || 'Chẩn đoán hình ảnh cây trồng' },
            { type: 'image_url', image_url: { url: m.imageUrl } },
          ],
        };
      }
      return {
        role: m.role,
        content: m.content,
      };
    });

    const startTime = Date.now();
    let accumulatedContent = '';
    let accumulatedThought = '';
    let isThinking = true;
    let thinkingSeconds = 0;
    let searchingQuery: string | undefined = undefined;
    let currentSources: SearchSource[] = [];
    let currentAnnotatedImageUrl: string | undefined = undefined;
    let isVisionSegmenting = false;
    let currentVision: VisionNotice | undefined;
    let currentVisionDetailUrl: string | undefined;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let wakeLock: any = null;
    if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
      try {
        // @ts-ignore
        wakeLock = await (navigator as any).wakeLock.request('screen');
      } catch {}
    }

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: selectedModelRef.current,
          // Experimental image checks return a deterministic candidate-only
          // response. Avoid retaining or resending older conversation photos.
          messages: imageUrl && experimentalYolo ? apiMessages.slice(-1) : apiMessages,
          webSearchEnabled: isWebSearchEnabled,
          ...(imageUrl && experimentalYolo ? { experimentalYolo: true } : {}),
        }),
        signal: abortControllerRef.current.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`AI Gateway Error (${response.status}): ${errorText || response.statusText}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder('utf-8');

      if (reader) {
        let buffer = '';
        let lastRenderTime = 0;
        let streamFinished = false;

        const syncUiMessage = (force = false) => {
          const now = Date.now();
          if (!force && now - lastRenderTime < 45) return;
          lastRenderTime = now;

          setConversations((prev) => {
            const updated = prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === aiMessageId
                        ? {
                            ...m,
                            content: accumulatedContent,
                            thought: accumulatedThought || undefined,
                            isThinking,
                            thinkingSeconds:
                              thinkingSeconds ||
                              (accumulatedThought
                                ? Math.max(1, Math.round((Date.now() - startTime) / 1000))
                                : undefined),
                            searchingQuery,
                            sources: currentSources.length > 0 ? currentSources : undefined,
                            annotatedImageUrl: currentAnnotatedImageUrl,
                            vision: currentVision,
                            visionDetailImageUrl: currentVisionDetailUrl,
                            visionSegmenting: isVisionSegmenting,
                            isStreaming: !force,
                          }
                        : m
                    ),
                  }
                : c
            );
            conversationsRef.current = updated;
            if (
              force &&
              isHydratedRef.current &&
              hydratedUserIdRef.current === (currentUser?.id || 'guest')
            ) {
              safeSetLocalStorage(getChatStorageKey(currentUser?.id), updated);
            }
            return updated;
          });
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done || streamFinished) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith(':')) continue;
            if (trimmed === 'data: [DONE]') {
              streamFinished = true;
              break;
            }
            if (trimmed.startsWith('data: ')) {
              const dataStr = trimmed.slice(6);
              try {
                const parsed = JSON.parse(dataStr);

                // 1. Thinking / Reasoning token
                if (parsed.type === 'thought' && parsed.token) {
                  isThinking = true;
                  accumulatedThought += parsed.token;
                }
                // 2. Searching indicator
                else if (parsed.type === 'searching') {
                  searchingQuery = parsed.query;
                }
                // 3. Search sources returned from Web Search
                else if (parsed.type === 'sources' && Array.isArray(parsed.sources)) {
                  const existingUrls = new Set(currentSources.map((s) => s.url));
                  const newSources = parsed.sources.filter((s: SearchSource) => !existingUrls.has(s.url));
                  currentSources = [...currentSources, ...newSources];
                  searchingQuery = undefined;
                }
                // 3b. Computer Vision Lesion Segmentation indicator
                else if (parsed.type === 'vision_segmenting') {
                  isVisionSegmenting = true;
                }
                // 3c. Computer Vision HUD Result
                else if (parsed.type === 'vision_hud') {
                  isVisionSegmenting = false;
                  currentAnnotatedImageUrl = typeof parsed.annotated_image_url === 'string' ? parsed.annotated_image_url : undefined;
                  currentVisionDetailUrl = parsed.source === 'pixel_fallback' &&
                    typeof parsed.detail_image_url === 'string' && parsed.detail_image_url.startsWith('data:image/webp;base64,')
                    ? parsed.detail_image_url : undefined;
                  if ((parsed.source === 'roboflow' || isCandidateVisionSource(parsed.source) || parsed.source === 'none') &&
                      (parsed.status === 'localized' || parsed.status === 'abstained' || parsed.status === 'failed') &&
                      typeof parsed.summary === 'string') {
                    currentVision = { source: parsed.source, status: parsed.status, summary: parsed.summary };
                  }
                  syncUiMessage();
                }
                // 4. Content token
                else if (parsed.type === 'content' && parsed.token) {
                  if (isThinking) {
                    isThinking = false;
                    thinkingSeconds = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                  }
                  accumulatedContent += parsed.token;
                }
                // 5. Fallback delta.content
                else if (parsed.choices?.[0]?.delta?.content) {
                  if (isThinking) {
                    isThinking = false;
                    thinkingSeconds = Math.max(1, Math.round((Date.now() - startTime) / 1000));
                  }
                  accumulatedContent += parsed.choices[0].delta.content;
                }

                syncUiMessage(false);
              } catch {
                // Ignore incomplete JSON chunks in SSE stream
              }
            }
          }
          if (streamFinished) break;
        }

        // Final UI synchronization after streaming ends
        syncUiMessage(true);
      }

      if (accumulatedThought && !thinkingSeconds) {
        thinkingSeconds = Math.max(1, Math.round((Date.now() - startTime) / 1000));
      }

      const finalAiMessage: Message = {
        id: aiMessageId,
        role: 'assistant',
        content: accumulatedContent,
        thought: accumulatedThought || undefined,
        isStreaming: false,
        isThinking: false,
        searchingQuery: undefined,
        thinkingSeconds:
          thinkingSeconds ||
          (accumulatedThought ? Math.max(1, Math.round((Date.now() - startTime) / 1000)) : undefined),
        sources: currentSources.length > 0 ? currentSources : undefined,
        annotatedImageUrl: currentAnnotatedImageUrl,
        vision: currentVision,
        visionDetailImageUrl: currentVisionDetailUrl,
        visionSegmenting: false,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      // Mark streaming complete and persist to storage
      updateAndPersistConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                updatedAt: new Date().toISOString(),
                messages: c.messages.map((m) => (m.id === aiMessageId ? finalAiMessage : m)),
              }
            : c
        )
      );

      persistTurn(finalAiMessage);
    } catch (err: unknown) {
      if ((err as Error)?.name === 'AbortError') {
        const abortedAiMessage: Message = {
          id: aiMessageId,
          role: 'assistant',
          content: accumulatedContent || '*(Đã dừng phản hồi)*',
          thought: accumulatedThought || undefined,
          isStreaming: false,
          isThinking: false,
          annotatedImageUrl: currentAnnotatedImageUrl,
          vision: currentVision,
          visionDetailImageUrl: currentVisionDetailUrl,
          sources: currentSources.length > 0 ? currentSources : undefined,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        // Preserving accumulated content on user cancellation
        updateAndPersistConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  messages: c.messages.map((m) => (m.id === aiMessageId ? abortedAiMessage : m)),
                }
              : c
          )
        );
        persistTurn(abortedAiMessage);
        return;
      }
      console.error('AgriVision Streaming Error:', err);
      const errorMessage = (err as Error)?.message || 'An unexpected error occurred';

      const fallbackAiMessage: Message = {
        id: aiMessageId,
        role: 'assistant',
        content:
          accumulatedContent ||
          (accumulatedThought
            ? '⚠️ **Mạng bị gián đoạn khi đang suy nghĩ**: Do bạn vừa chuyển ứng dụng hoặc mạng bị ngắt quãng. Bạn vui lòng bấm nút tạo lại bên dưới để em chẩn đoán lại nghen! 🌿'
            : `⚠️ **Mất kết nối mạng**: ${errorMessage}. Vui lòng kiểm tra lại kết nối và thử lại.`),
        thought: accumulatedThought || undefined,
        isStreaming: false,
        isThinking: false,
        thinkingSeconds:
          thinkingSeconds ||
          (accumulatedThought ? Math.max(1, Math.round((Date.now() - startTime) / 1000)) : undefined),
        sources: currentSources.length > 0 ? currentSources : undefined,
        annotatedImageUrl: currentAnnotatedImageUrl,
        vision: currentVision,
        visionDetailImageUrl: currentVisionDetailUrl,
        visionSegmenting: false,
        searchingQuery: undefined,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      // Resilient preservation: Never wipe out already streamed content, thoughts, or annotated image HUD
      updateAndPersistConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                messages: c.messages.map((m) => (m.id === aiMessageId ? fallbackAiMessage : m)),
              }
            : c
        )
      );
      persistTurn(fallbackAiMessage);
    } finally {
      if (wakeLock) {
        try {
          wakeLock.release();
        } catch {}
      }
      isSendingRef.current = false;
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  // Update user avatar & persist to D1 + localStorage
  const updateAvatar = useCallback(async (compressedBase64: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const updatedUser: User = currentUser
        ? { ...currentUser, avatar_url: compressedBase64 }
        : {
            id: 'guest',
            name: 'Khách nhà nông',
            email: '',
            passwordHash: '',
            createdAt: new Date().toISOString(),
            avatar_url: compressedBase64,
          };

      setCurrentUser(updatedUser);

      if (typeof window !== 'undefined') {
        localStorage.setItem('agrivision_current_user', JSON.stringify(updatedUser));
        localStorage.setItem('agrivision_custom_avatar', compressedBase64);
      }

      // If user has D1 account, sync directly to profiles table
      if (currentUser?.id && currentUser.id !== 'guest') {
        const res = await fetch('/api/db/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'updateAvatar',
            id: currentUser.id,
            avatar_url: compressedBase64,
          }),
        });

        if (!res.ok) {
          console.warn('D1 avatar update warning:', res.status);
        }
      }

      setCustomAvatar(compressedBase64);
      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: (err as Error)?.message || 'Lỗi lưu ảnh đại diện' };
    }
  }, [currentUser]);

  const userProfile = {
    name: currentUser?.name || 'Khách nhà nông',
    email: currentUser?.email || '',
    initials: currentUser ? getInitials(currentUser.name) : 'AV',
    avatar_url: currentUser?.avatar_url || customAvatar,
  };

  return (
    <ChatContext.Provider
      value={{
        conversations,
        activeConversationId,
        activeConversation,
        selectedModel,
        setSelectedModel,
        theme,
        setTheme,
        fontSize,
        setFontSize,
        isWebSearchEnabled,
        setIsWebSearchEnabled,
        isAutoScrollEnabled,
        setIsAutoScrollEnabled,
        experimentalYolo,
        setExperimentalYolo,
        isSidebarOpen,
        setIsSidebarOpen,
        toggleSidebar,
        isSettingsOpen,
        setIsSettingsOpen,
        isHelpOpen,
        setIsHelpOpen,
        isUpgradeOpen,
        setIsUpgradeOpen,
        isAuthModalOpen,
        setIsAuthModalOpen,
        currentUser,
        login,
        register,
        logout,
        clearChatHistory,
        exportBackupJson,
        updateAvatar,
        isStreaming,
        stopStreaming,
        isHydrated,
        createNewChat,
        selectConversation,
        deleteConversation,
        renameConversation,
        togglePinConversation,
        sendMessage,
        userProfile,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
}

export function useChat() {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error('useChat must be used within a ChatProvider');
  }
  return context;
}
