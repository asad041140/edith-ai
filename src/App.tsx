import {
  AlertTriangle,
  Globe,
  Menu,
  Moon,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageList } from './components/MessageList';
import { PrivacyNoticeModal } from './components/PrivacyNoticeModal';
import { Sidebar } from './components/Sidebar';
import { TextComposer } from './components/TextComposer';
import { VoiceSettingsModal } from './components/VoiceSettingsModal';
import { VoiceStage } from './components/VoiceStage';
import { DEFAULT_LIVE_VOICE, SUPPORTED_LANGUAGES } from './constants/languages';
import { useGeminiLive } from './hooks/useGeminiLive';
import { useSpeechRecognition } from './hooks/useSpeechRecognition';
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis';
import type {
  AppError,
  AppMode,
  AssistantStatus,
  ChatMessage,
  Conversation,
  ServerHealth,
  VoiceInteractionMode,
  VoiceSettings,
} from './types/assistant';
import { buildApiUrl } from './utils/apiUrl';
import { buildDemoPreviewReply } from './utils/demoResponder';
import {
  beginRequestSession,
  createInitialRequestState,
  invalidateRequestSession,
  isRequestSessionValid,
  type RequestSessionState,
  waitCancellable,
} from './utils/requestLifecycle';
import {
  createNewConversation,
  loadActiveConversationId,
  loadConversations,
  loadPrivacyAcknowledged,
  loadTheme,
  loadVoiceSettings,
  saveActiveConversationId,
  saveConversations,
  savePrivacyAcknowledged,
  saveTheme,
  saveVoiceSettings,
} from './utils/storage';

function makeMessageId(): string {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function deriveConversationTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 44) return cleaned;
  return `${cleaned.slice(0, 44).trimEnd()}…`;
}

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadTheme());
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    const saved = loadConversations();
    return saved.length > 0 ? saved : [createNewConversation()];
  });
  const [activeConversationId, setActiveConversationId] = useState<string>(() => {
    const saved = loadConversations();
    const storedId = loadActiveConversationId();
    if (storedId && saved.some((c) => c.id === storedId)) {
      return storedId;
    }
    return saved[0]?.id ?? '';
  });

  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() =>
    loadVoiceSettings()
  );
  const [appMode, setAppMode] = useState<AppMode>('ai');
  const [voiceInteractionMode, setVoiceInteractionMode] =
    useState<VoiceInteractionMode>('standard');
  const [serverHealth, setServerHealth] = useState<ServerHealth>({
    checked: false,
    aiConfigured: false,
    model: 'gemini-4-hydrogen',
    liveModel: 'gemini-4-live',
    liveAvailable: false,
    liveDefaultVoice: DEFAULT_LIVE_VOICE,
    reachable: true,
  });

  const [inputText, setInputText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [apiError, setApiError] = useState<AppError | null>(null);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState<boolean>(() =>
    loadPrivacyAcknowledged()
  );
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestStateRef = useRef<RequestSessionState>(createInitialRequestState());
  const activeConversationIdRef = useRef<string>(activeConversationId);

  // Sync activeConversationId if conversations list shifts
  const activeConversation = useMemo(() => {
    return (
      conversations.find((c) => c.id === activeConversationId) ?? conversations[0]
    );
  }, [conversations, activeConversationId]);

  useEffect(() => {
    activeConversationIdRef.current = activeConversation?.id ?? '';
    if (activeConversation && activeConversation.id !== activeConversationId) {
      setActiveConversationId(activeConversation.id);
    }
  }, [activeConversation, activeConversationId]);

  useEffect(() => {
    return () => {
      requestStateRef.current = invalidateRequestSession(requestStateRef.current);
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  // Persist theme on <html> and localStorage
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    saveTheme(theme);
  }, [theme]);

  // Persist conversations, active ID, and voice settings
  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  useEffect(() => {
    saveActiveConversationId(activeConversation?.id ?? null);
  }, [activeConversation?.id]);

  useEffect(() => {
    saveVoiceSettings(voiceSettings);
  }, [voiceSettings]);

  // Probe server health on mount to check AI availability
  useEffect(() => {
    let cancelled = false;
    async function checkHealth() {
      try {
        const res = await fetch(buildApiUrl('/api/health'));
        if (!res.ok) throw new Error('Health check failed');
        const data = (await res.json()) as {
          aiConfigured?: boolean;
          model?: string;
          ttsModel?: string;
          ttsVoices?: Array<'Kore' | 'Zephyr'>;
          liveModel?: string;
          liveAvailable?: boolean;
          liveDefaultVoice?: string;
        };
        if (cancelled) return;
        setServerHealth({
          checked: true,
          aiConfigured: Boolean(data.aiConfigured),
          model: data.model ?? 'gemini-4-hydrogen',
          ttsModel: data.ttsModel,
          ttsVoices: data.ttsVoices,
          liveModel: data.liveModel ?? 'gemini-4-live',
          liveAvailable: Boolean(data.liveAvailable),
          liveDefaultVoice: data.liveDefaultVoice ?? DEFAULT_LIVE_VOICE,
          reachable: true,
        });
      } catch {
        if (cancelled) return;
        setServerHealth({
          checked: true,
          aiConfigured: false,
          model: 'gemini-4-hydrogen',
          liveModel: 'gemini-4-live',
          liveAvailable: false,
          liveDefaultVoice: DEFAULT_LIVE_VOICE,
          reachable: false,
        });
      }
    }
    checkHealth();
    return () => {
      cancelled = true;
    };
  }, []);

  const speechSynthesis = useSpeechSynthesis();

  const handleCommitLiveTranscriptMessage = useCallback(
    ({
      role,
      content,
      conversationId,
    }: {
      role: 'user' | 'assistant';
      content: string;
      conversationId: string;
    }) => {
      const trimmed = content.trim();
      if (!trimmed) return;
      if (conversationId !== activeConversationIdRef.current) {
        return;
      }
      const message: ChatMessage = {
        id: makeMessageId(),
        role,
        content: trimmed,
        timestamp: Date.now(),
        inputSource: 'voice',
        mode: 'ai',
      };
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                title:
                  role === 'user' && c.messages.length === 0
                    ? deriveConversationTitle(trimmed)
                    : c.title,
                updatedAt: message.timestamp,
                messages: [...c.messages, message],
              }
            : c
        )
      );
    },
    []
  );

  const geminiLive = useGeminiLive({
    conversationId: activeConversation?.id ?? '',
    language: voiceSettings.language,
    voiceName: voiceSettings.liveVoice || DEFAULT_LIVE_VOICE,
    history: activeConversation?.messages ?? [],
    onCommitTranscriptMessage: handleCommitLiveTranscriptMessage,
  });

  const buildSpeakOptions = useCallback(
    () => ({
      language: voiceSettings.language,
      voiceURI: voiceSettings.voiceURI,
      rate: voiceSettings.rate,
      pitch: voiceSettings.pitch,
      ttsEngine: voiceSettings.ttsEngine,
      neuralVoice: voiceSettings.neuralVoice,
      skipNeural: serverHealth.checked && !serverHealth.aiConfigured,
    }),
    [serverHealth.aiConfigured, serverHealth.checked, voiceSettings]
  );

  const sendMessage = useCallback(
    async (
      rawText: string,
      source: 'voice' | 'text',
      explicitConversationId?: string
    ) => {
      const trimmed = rawText.trim();
      if (!trimmed || isProcessing || !activeConversation) return;
      if (
        explicitConversationId &&
        explicitConversationId !== activeConversation.id
      ) {
        return;
      }

      const targetConvId = activeConversation.id;
      setApiError(null);
      speechSynthesis.stop();
      geminiLive.interruptSpeaking();

      const userMessage: ChatMessage = {
        id: makeMessageId(),
        role: 'user',
        content: trimmed,
        timestamp: Date.now(),
        inputSource: source,
        mode: appMode,
      };

      const nextHistory = [...activeConversation.messages, userMessage];

      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                title:
                  c.messages.length === 0
                    ? deriveConversationTitle(trimmed)
                    : c.title,
                updatedAt: userMessage.timestamp,
                messages: nextHistory,
              }
            : c
        )
      );

      if (source === 'text') {
        setInputText('');
      }

      const { nextState, requestId } = beginRequestSession(
        requestStateRef.current,
        targetConvId
      );
      requestStateRef.current = nextState;

      if (appMode === 'demo') {
        const controller = new AbortController();
        abortControllerRef.current = controller;
        setIsProcessing(true);

        try {
          const completed = await waitCancellable(260, controller.signal);
          if (
            !completed ||
            controller.signal.aborted ||
            !isRequestSessionValid(
              requestStateRef.current,
              requestId,
              activeConversationIdRef.current
            )
          ) {
            return;
          }

          const demoReply = buildDemoPreviewReply(trimmed, voiceSettings.language);
          const assistantMessage: ChatMessage = {
            id: makeMessageId(),
            role: 'assistant',
            content: demoReply,
            timestamp: Date.now(),
            inputSource: 'text',
            mode: 'demo',
          };
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    updatedAt: assistantMessage.timestamp,
                    messages: [...c.messages, assistantMessage],
                  }
                : c
            )
          );

          if (voiceSettings.autoSpeak && speechSynthesis.isSupported) {
            speechSynthesis.speak(
              assistantMessage.id,
              assistantMessage.content,
              buildSpeakOptions()
            );
          }
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          if (
            requestStateRef.current.requestId === requestId &&
            !requestStateRef.current.cancelled
          ) {
            setIsProcessing(false);
          }
        }
        return;
      }

      // Live AI Mode via secure server-side Gemini endpoint
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsProcessing(true);

      try {
        const res = await fetch(buildApiUrl('/api/chat'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            language: voiceSettings.language,
            messages: nextHistory.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          reply?: string;
          error?: string;
          code?: string;
          timestamp?: number;
        };

        if (
          controller.signal.aborted ||
          !isRequestSessionValid(
            requestStateRef.current,
            requestId,
            activeConversationIdRef.current
          )
        ) {
          return;
        }

        if (!res.ok || !data.reply) {
          setApiError({
            code: data.code || `HTTP_${res.status}`,
            title:
              data.code === 'AI_NOT_CONFIGURED'
                ? 'Live AI key not configured on server'
                : 'Could not get AI response',
            message:
              data.error ||
              (!res.ok
                ? `The server returned an unexpected response (HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}). Please try again.`
                : 'The server returned an empty response. Please try again.'),
            recoverable: true,
          });
          return;
        }

        const assistantMessage: ChatMessage = {
          id: makeMessageId(),
          role: 'assistant',
          content: data.reply,
          timestamp: data.timestamp ?? Date.now(),
          inputSource: 'text',
          mode: 'ai',
        };

        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  updatedAt: assistantMessage.timestamp,
                  messages: [...c.messages, assistantMessage],
                }
              : c
          )
        );

        if (voiceSettings.autoSpeak && speechSynthesis.isSupported) {
          speechSynthesis.speak(
            assistantMessage.id,
            assistantMessage.content,
            buildSpeakOptions()
          );
        }
      } catch (err) {
        if (
          (err instanceof DOMException && err.name === 'AbortError') ||
          controller.signal.aborted ||
          !isRequestSessionValid(
            requestStateRef.current,
            requestId,
            activeConversationIdRef.current
          )
        ) {
          return;
        }
        setApiError({
          code: 'NETWORK_FAILURE',
          title: 'Network error',
          message:
            'Could not connect to the EDITH AI server. Verify your connection and try again.',
          recoverable: true,
        });
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        if (
          requestStateRef.current.requestId === requestId &&
          !requestStateRef.current.cancelled
        ) {
          setIsProcessing(false);
        }
      }
    },
    [
      activeConversation,
      appMode,
      buildSpeakOptions,
      geminiLive,
      isProcessing,
      speechSynthesis,
      voiceSettings.language,
    ]
  );

  const handleFinalVoiceTranscript = useCallback(
    (transcript: string, sourceConversationId: string) => {
      if (sourceConversationId !== activeConversation?.id) {
        return;
      }
      if (voiceSettings.autoSendVoice) {
        sendMessage(transcript, 'voice', sourceConversationId);
      } else {
        setInputText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    },
    [activeConversation?.id, sendMessage, voiceSettings.autoSendVoice]
  );

  const speechRecognition = useSpeechRecognition({
    language: voiceSettings.language,
    conversationId: activeConversation?.id ?? '',
    onFinalTranscript: handleFinalVoiceTranscript,
  });

  const handleChangeVoiceInteractionMode = useCallback(
    (mode: VoiceInteractionMode) => {
      if (mode === voiceInteractionMode) return;
      if (mode === 'live') {
        speechRecognition.abortListening();
        speechSynthesis.stop();
        if (appMode === 'demo') {
          setAppMode('ai');
        }
        geminiLive.clearError();
      } else {
        geminiLive.disconnect();
        geminiLive.clearFallbackNotice();
      }
      setVoiceInteractionMode(mode);
    },
    [
      appMode,
      geminiLive,
      speechRecognition,
      speechSynthesis,
      voiceInteractionMode,
    ]
  );

  const handleChangeAppMode = useCallback(
    (mode: AppMode) => {
      if (mode === 'demo') {
        geminiLive.disconnect();
      }
      setAppMode(mode);
      setApiError(null);
    },
    [geminiLive]
  );

  const handleToggleListening = useCallback(() => {
    if (voiceInteractionMode === 'live') {
      if (appMode === 'demo') {
        return;
      }
      if (geminiLive.isConnected || geminiLive.isConnecting) {
        geminiLive.disconnect();
        return;
      }
      speechRecognition.abortListening();
      if (speechSynthesis.isSpeaking || speechSynthesis.isLoading) {
        speechSynthesis.stop();
      }
      if (!privacyAcknowledged) {
        setShowPrivacyModal(true);
        return;
      }
      geminiLive.connect();
      return;
    }

    if (speechRecognition.isListening || speechRecognition.isStarting) {
      speechRecognition.stopListening();
      return;
    }

    // Stop active TTS playback or pending synthesis before opening microphone to prevent echo
    if (speechSynthesis.isSpeaking || speechSynthesis.isLoading) {
      speechSynthesis.stop();
    }

    if (!privacyAcknowledged) {
      setShowPrivacyModal(true);
      return;
    }

    speechRecognition.startListening();
  }, [
    appMode,
    geminiLive,
    privacyAcknowledged,
    speechRecognition,
    speechSynthesis,
    voiceInteractionMode,
  ]);

  const handleConfirmPrivacy = useCallback(() => {
    setPrivacyAcknowledged(true);
    savePrivacyAcknowledged(true);
    setShowPrivacyModal(false);
    if (voiceInteractionMode === 'live') {
      if (appMode !== 'demo') {
        geminiLive.connect();
      }
    } else {
      speechRecognition.startListening();
    }
  }, [appMode, geminiLive, speechRecognition, voiceInteractionMode]);

  const handleCancelRequest = useCallback(() => {
    requestStateRef.current = invalidateRequestSession(requestStateRef.current);
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsProcessing(false);
  }, []);

  const handleNewConversation = useCallback(() => {
    handleCancelRequest();
    geminiLive.disconnect();
    speechSynthesis.stop();
    speechRecognition.abortListening();
    setApiError(null);
    const created = createNewConversation();
    setConversations((prev) => [created, ...prev]);
    setActiveConversationId(created.id);
  }, [geminiLive, handleCancelRequest, speechRecognition, speechSynthesis]);

  const handleSelectConversation = useCallback(
    (id: string) => {
      if (id === activeConversation?.id) return;
      handleCancelRequest();
      geminiLive.disconnect();
      speechSynthesis.stop();
      speechRecognition.abortListening();
      setApiError(null);
      setActiveConversationId(id);
    },
    [
      activeConversation?.id,
      geminiLive,
      handleCancelRequest,
      speechRecognition,
      speechSynthesis,
    ]
  );

  const handleClearCurrentConversation = useCallback(() => {
    if (!activeConversation) return;
    handleCancelRequest();
    geminiLive.disconnect();
    speechSynthesis.stop();
    speechSynthesis.clearCache();
    speechRecognition.abortListening();
    setApiError(null);
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? {
              ...c,
              title: 'New Conversation',
              updatedAt: Date.now(),
              messages: [],
            }
          : c
      )
    );
  }, [
    activeConversation,
    geminiLive,
    handleCancelRequest,
    speechRecognition,
    speechSynthesis,
  ]);

  const handleDeleteConversation = useCallback(
    (id: string) => {
      speechSynthesis.stop();
      if (activeConversation?.id === id) {
        handleCancelRequest();
        geminiLive.disconnect();
        speechRecognition.abortListening();
      }
      setConversations((prev) => {
        const remaining = prev.filter((c) => c.id !== id);
        if (remaining.length === 0) {
          const fresh = createNewConversation();
          setActiveConversationId(fresh.id);
          return [fresh];
        }
        if (activeConversation?.id === id) {
          setActiveConversationId(remaining[0].id);
        }
        return remaining;
      });
    },
    [
      activeConversation?.id,
      geminiLive,
      handleCancelRequest,
      speechRecognition,
      speechSynthesis,
    ]
  );

  const handleDeleteAllHistory = useCallback(() => {
    handleCancelRequest();
    geminiLive.disconnect();
    speechSynthesis.stop();
    speechSynthesis.clearCache();
    speechRecognition.abortListening();
    setApiError(null);
    const fresh = createNewConversation();
    setConversations([fresh]);
    setActiveConversationId(fresh.id);
  }, [geminiLive, handleCancelRequest, speechRecognition, speechSynthesis]);

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      if (!activeConversation) return;
      if (speechSynthesis.activeMessageId === messageId) {
        speechSynthesis.stop();
      }
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== activeConversation.id) return c;
          const nextMessages = c.messages.filter((m) => m.id !== messageId);
          return {
            ...c,
            title:
              nextMessages.length === 0
                ? 'New Conversation'
                : deriveConversationTitle(
                    nextMessages.find((m) => m.role === 'user')?.content ??
                      c.title
                  ),
            updatedAt: Date.now(),
            messages: nextMessages,
          };
        })
      );
    },
    [activeConversation, speechSynthesis]
  );

  const activeLanguageObj = useMemo(
    () =>
      SUPPORTED_LANGUAGES.find((l) => l.code === voiceSettings.language) ??
      SUPPORTED_LANGUAGES[0],
    [voiceSettings.language]
  );

  const activeError: AppError | null =
    (voiceInteractionMode === 'live'
      ? geminiLive.error
      : speechRecognition.error || speechSynthesis.error) ||
    apiError ||
    (voiceInteractionMode === 'live'
      ? speechRecognition.error || speechSynthesis.error
      : geminiLive.error);

  const dismissActiveError = () => {
    speechRecognition.clearError();
    speechSynthesis.clearError();
    geminiLive.clearError();
    setApiError(null);
  };

  const assistantStatus: AssistantStatus =
    voiceInteractionMode === 'live'
      ? geminiLive.connectionState === 'connecting' ||
        geminiLive.connectionState === 'reconnecting'
        ? 'connecting'
        : geminiLive.connectionState === 'listening'
          ? 'listening'
          : geminiLive.connectionState === 'processing' ||
              isProcessing ||
              speechSynthesis.isLoading
            ? 'processing'
            : geminiLive.connectionState === 'speaking' ||
                speechSynthesis.isSpeaking
              ? 'speaking'
              : activeError || geminiLive.connectionState === 'error'
                ? 'error'
                : 'idle'
      : speechRecognition.isListening
        ? 'listening'
        : isProcessing || speechSynthesis.isLoading
          ? 'processing'
          : speechSynthesis.isSpeaking
            ? 'speaking'
            : activeError
              ? 'error'
              : 'idle';

  return (
    <div className="flex h-dvh w-full overflow-hidden edith-grid-canvas bg-[#F4F7FC] dark:bg-[#050814] text-slate-900 dark:text-slate-100">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversation?.id ?? ''}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        onSelectConversation={handleSelectConversation}
        onNewConversation={handleNewConversation}
        onDeleteConversation={handleDeleteConversation}
        onClearAllHistory={handleDeleteAllHistory}
      />

      <div className="flex flex-1 flex-col min-w-0 h-full">
        {/* Top Command Center Header */}
        <header className="flex items-center justify-between gap-2.5 sm:gap-4 px-3.5 sm:px-6 h-14 sm:h-16 border-b border-slate-200/90 dark:border-cyan-500/20 bg-white/85 dark:bg-[#070D1F]/90 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen(true)}
              aria-label="Open conversation history"
              className="lg:hidden inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 dark:border-cyan-500/20 bg-white/80 dark:bg-[#0B142A]/80 text-slate-600 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 hover:border-cyan-400/50 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-500"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="lg:hidden font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-cyan-700 dark:text-cyan-300 shrink-0">
                  EDITH AI
                </span>
                <span
                  className="lg:hidden text-slate-300 dark:text-cyan-500/40 shrink-0"
                  aria-hidden="true"
                >
                  ·
                </span>
                <h1 className="font-display text-sm sm:text-base font-semibold tracking-tight truncate text-slate-900 dark:text-slate-100">
                  {activeConversation?.title ?? 'New Conversation'}
                </h1>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                <span className="tabular-nums whitespace-nowrap shrink-0">
                  {activeConversation?.messages.length ?? 0}{' '}
                  {(activeConversation?.messages.length ?? 0) === 1
                    ? 'message'
                    : 'messages'}
                </span>
                <span aria-hidden="true" className="shrink-0">·</span>
                <span className="whitespace-nowrap truncate min-w-0">
                  {activeLanguageObj.label}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Explicit Working AI Mode vs Demo Mode Switch */}
            <div
              className="hidden sm:flex items-center rounded-xl border border-slate-200/90 dark:border-cyan-500/25 bg-slate-100/90 dark:bg-[#0B1328]/90 p-0.5"
              role="group"
              aria-label="Assistant execution mode"
            >
              <button
                type="button"
                onClick={() => handleChangeAppMode('ai')}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                  appMode === 'ai'
                    ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs dark:ring-1 dark:ring-cyan-400/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                AI Mode
              </button>
              <button
                type="button"
                onClick={() => handleChangeAppMode('demo')}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                  appMode === 'demo'
                    ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 ring-1 ring-amber-500/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Demo Mode
              </button>
            </div>

            {/* Quick Language Selector */}
            <div className="hidden md:flex items-center gap-1.5 rounded-xl border border-slate-200/90 dark:border-cyan-500/25 bg-slate-50/90 dark:bg-[#0B1328]/90 px-2.5 h-10">
              <Globe
                className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400 shrink-0"
                aria-hidden="true"
              />
              <select
                aria-label="Select speech language"
                value={voiceSettings.language}
                onChange={(e) => {
                  if (speechRecognition.isListening || speechRecognition.isStarting) {
                    speechRecognition.abortListening();
                  }
                  if (geminiLive.isConnected || geminiLive.isConnecting) {
                    geminiLive.disconnect();
                  }
                  setVoiceSettings((prev) => ({
                    ...prev,
                    language: e.target.value,
                    voiceURI: '',
                  }));
                }}
                className="bg-transparent text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option
                    key={lang.code}
                    value={lang.code}
                    className="bg-white dark:bg-[#081022] text-slate-900 dark:text-slate-100"
                  >
                    {lang.code}
                  </option>
                ))}
              </select>
            </div>

            {/* Voice Settings Button */}
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              aria-label="Open voice settings"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200/90 dark:border-cyan-500/25 bg-white/90 dark:bg-[#0B1328]/90 hover:bg-slate-50 dark:hover:bg-[#101C3B] hover:border-cyan-500/40 px-2.5 sm:px-3 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-500"
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-cyan-700 dark:text-cyan-400" />
              <span className="hidden sm:inline">Voice Settings</span>
            </button>

            {/* Light / Dark Theme Toggle */}
            <button
              type="button"
              onClick={() =>
                setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
              }
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 dark:border-cyan-500/25 bg-white/90 dark:bg-[#0B1328]/90 hover:bg-slate-50 dark:hover:bg-[#101C3B] hover:border-cyan-500/40 text-slate-700 dark:text-cyan-300 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-500"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Main Command Center Workspace: Central Core + Active Conversation */}
        <div className="flex-1 flex flex-col md:flex-row min-h-0 min-w-0 overflow-hidden">
          <VoiceStage
            status={assistantStatus}
            voiceInteractionMode={voiceInteractionMode}
            onChangeVoiceInteractionMode={handleChangeVoiceInteractionMode}
            isListening={speechRecognition.isListening}
            isStarting={speechRecognition.isStarting}
            isSpeechSupported={speechRecognition.isSupported}
            permissionState={
              voiceInteractionMode === 'live' &&
              geminiLive.micPermission !== 'unknown'
                ? geminiLive.micPermission
                : speechRecognition.permissionState
            }
            interimTranscript={speechRecognition.interimTranscript}
            isSpeechLoading={speechSynthesis.isLoading}
            isSpeaking={speechSynthesis.isSpeaking}
            isPaused={speechSynthesis.isPaused}
            activeSpeechEngine={speechSynthesis.activeEngine}
            ttsEngineSetting={voiceSettings.ttsEngine}
            isProcessing={isProcessing}
            activeLanguageLabel={activeLanguageObj.label}
            appMode={appMode}
            serverHealth={serverHealth}
            liveConnectionState={geminiLive.connectionState}
            isLiveSupported={geminiLive.isSupported}
            isLiveMuted={geminiLive.isMuted}
            liveVoiceName={
              geminiLive.activeVoiceName || voiceSettings.liveVoice
            }
            liveInputTranscript={geminiLive.liveInputTranscript}
            liveOutputTranscript={geminiLive.liveOutputTranscript}
            onToggleListening={handleToggleListening}
            onPauseSpeech={speechSynthesis.pause}
            onResumeSpeech={speechSynthesis.resume}
            onStopSpeech={speechSynthesis.stop}
            onToggleLiveMute={geminiLive.toggleMute}
            onInterruptLiveSpeaking={geminiLive.interruptSpeaking}
            onDisconnectLive={geminiLive.disconnect}
            onSelectPrompt={(prompt) => sendMessage(prompt, 'text')}
          />

          <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            {/* Explicit Demo Mode Distinction Banner */}
            {appMode === 'demo' && (
              <div className="bg-amber-50/90 dark:bg-amber-950/35 border-b border-amber-200 dark:border-amber-500/25 backdrop-blur-xs px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 shrink-0">
                <span>
                  <strong>Demo Mode:</strong> Replies are scripted local previews for
                  testing voice input and speech synthesis, not live Gemini AI
                  responses.
                </span>
                <button
                  type="button"
                  onClick={() => handleChangeAppMode('ai')}
                  className="font-semibold underline hover:no-underline whitespace-nowrap"
                >
                  Switch to AI Mode
                </button>
              </div>
            )}

            {/* Gemini Live Fallback Notice */}
            {geminiLive.fallbackNotice && !activeError && (
              <div
                role="status"
                className="bg-sky-50/90 dark:bg-[#0C1A36]/90 border-b border-sky-200 dark:border-cyan-500/25 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs text-sky-900 dark:text-cyan-200 shrink-0"
              >
                <span className="min-w-0 flex-1">
                  <strong>Live Voice Fallback:</strong>{' '}
                  {geminiLive.fallbackNotice}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {voiceInteractionMode === 'live' && (
                    <button
                      type="button"
                      onClick={() => handleChangeVoiceInteractionMode('standard')}
                      className="rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      Use Neural TTS Mode
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={geminiLive.clearFallbackNotice}
                    aria-label="Dismiss Live fallback notice"
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-sky-200/60 dark:hover:bg-cyan-500/15 transition-colors"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Non-blocking Neural Fallback Notice */}
            {speechSynthesis.fallbackNotice && !activeError && (
              <div
                role="status"
                className="bg-sky-50/90 dark:bg-[#0C1A36]/90 border-b border-sky-200 dark:border-cyan-500/25 px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs text-sky-900 dark:text-cyan-200 shrink-0"
              >
                <span className="min-w-0 truncate">
                  <strong>Browser Voice Fallback:</strong>{' '}
                  {speechSynthesis.fallbackNotice}
                </span>
                <button
                  type="button"
                  onClick={speechSynthesis.clearFallbackNotice}
                  aria-label="Dismiss voice fallback notice"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-sky-200/60 dark:hover:bg-cyan-500/15 transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Real Error Banner (Permissions, Hardware, Browser Support, Network, Server AI) */}
            {activeError && (
              <div
                role="alert"
                className="mx-4 sm:mx-6 mt-3 rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/95 dark:bg-rose-950/40 backdrop-blur-md px-4 py-3 text-sm text-rose-900 dark:text-rose-200 shrink-0"
              >
                <div className="mx-auto max-w-3xl flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="h-4 w-4 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <div className="font-semibold text-xs sm:text-sm">
                        {activeError.title}
                      </div>
                      <p className="text-xs leading-relaxed opacity-90">
                        {activeError.message}
                      </p>
                      {activeError.code === 'AI_NOT_CONFIGURED' &&
                        appMode === 'ai' && (
                          <button
                            type="button"
                            onClick={() => {
                              setAppMode('demo');
                              dismissActiveError();
                            }}
                            className="mt-1 inline-flex items-center rounded-lg bg-rose-700 hover:bg-rose-600 text-white px-2.5 py-1 text-xs font-medium transition-colors"
                          >
                            Switch to Demo Mode Preview
                          </button>
                        )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={dismissActiveError}
                    aria-label="Dismiss error"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-rose-200/60 dark:hover:bg-rose-900/50 transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Main Message Stream */}
            <MessageList
              messages={activeConversation?.messages ?? []}
              isProcessing={isProcessing}
              appMode={appMode}
              aiConfigured={serverHealth.aiConfigured}
              serverHealthChecked={serverHealth.checked}
              isTtsSupported={speechSynthesis.isSupported}
              speakingMessageId={speechSynthesis.activeMessageId}
              isSpeechLoading={speechSynthesis.isLoading}
              isSpeechPaused={speechSynthesis.isPaused}
              onSpeakMessage={(msg) =>
                speechSynthesis.speak(msg.id, msg.content, buildSpeakOptions())
              }
              onPauseSpeech={speechSynthesis.pause}
              onResumeSpeech={speechSynthesis.resume}
              onStopSpeech={speechSynthesis.stop}
              onDeleteMessage={handleDeleteMessage}
              onSelectPrompt={(prompt) => sendMessage(prompt, 'text')}
            />

            {/* Bottom Text Input Composer */}
            <TextComposer
              value={inputText}
              onChange={setInputText}
              onSubmit={() => sendMessage(inputText, 'text')}
              onCancelRequest={handleCancelRequest}
              onClearConversation={handleClearCurrentConversation}
              isProcessing={isProcessing}
              hasMessages={(activeConversation?.messages.length ?? 0) > 0}
              isListening={speechRecognition.isListening}
            />
          </div>
        </div>
      </div>

      <VoiceSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={voiceSettings}
        onUpdateSettings={(next) => {
          if (
            next.language !== voiceSettings.language &&
            (speechRecognition.isListening || speechRecognition.isStarting)
          ) {
            speechRecognition.abortListening();
          }
          if (
            (next.liveVoice !== voiceSettings.liveVoice ||
              next.language !== voiceSettings.language) &&
            (geminiLive.isConnected || geminiLive.isConnecting)
          ) {
            geminiLive.disconnect();
          }
          setVoiceSettings(next);
        }}
        voices={speechSynthesis.voices}
        liveVoices={geminiLive.verifiedVoices}
        liveVoicesApiVerified={geminiLive.voicesApiVerified}
        voiceInteractionMode={voiceInteractionMode}
        onChangeVoiceInteractionMode={handleChangeVoiceInteractionMode}
        isRecognitionSupported={speechRecognition.isSupported}
        isSynthesisSupported={speechSynthesis.isSupported}
        isBrowserSynthesisSupported={speechSynthesis.isBrowserSpeechSupported}
        permissionState={
          voiceInteractionMode === 'live' &&
          geminiLive.micPermission !== 'unknown'
            ? geminiLive.micPermission
            : speechRecognition.permissionState
        }
        appMode={appMode}
        onChangeAppMode={handleChangeAppMode}
        serverHealth={serverHealth}
        onTestVoice={() =>
          speechSynthesis.speak(
            'test_voice_sample',
            `Hello, this is EDITH AI speaking in ${activeLanguageObj.label}.`,
            buildSpeakOptions()
          )
        }
        onClearConversation={handleClearCurrentConversation}
        onDeleteAllHistory={handleDeleteAllHistory}
      />

      <PrivacyNoticeModal
        isOpen={showPrivacyModal}
        onConfirm={handleConfirmPrivacy}
        onCancel={() => setShowPrivacyModal(false)}
      />
    </div>
  );
}
