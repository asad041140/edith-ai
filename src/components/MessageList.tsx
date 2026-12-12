import {
  ArrowUpRight,
  Check,
  Copy,
  Loader2,
  Mic,
  Pause,
  Play,
  Shield,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { QUICK_STARTER_PROMPTS } from '../constants/languages';
import type { AppMode, ChatMessage } from '../types/assistant';
import { formatTime } from '../utils/storage';

interface MessageListProps {
  messages: ChatMessage[];
  isProcessing: boolean;
  appMode: AppMode;
  aiConfigured: boolean;
  serverHealthChecked: boolean;
  isTtsSupported: boolean;
  speakingMessageId: string | null;
  isSpeechLoading: boolean;
  isSpeechPaused: boolean;
  onSpeakMessage: (message: ChatMessage) => void;
  onPauseSpeech: () => void;
  onResumeSpeech: () => void;
  onStopSpeech: () => void;
  onDeleteMessage: (messageId: string) => void;
  onSelectPrompt: (prompt: string) => void;
}

export function MessageList({
  messages,
  isProcessing,
  appMode,
  aiConfigured,
  serverHealthChecked,
  isTtsSupported,
  speakingMessageId,
  isSpeechLoading,
  isSpeechPaused,
  onSpeakMessage,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onDeleteMessage,
  onSelectPrompt,
}: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isProcessing]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Clipboard write unavailable
    }
  };

  if (messages.length === 0 && !isProcessing) {
    return (
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-3.5 sm:px-6 lg:px-8 py-5 sm:py-8">
        <div className="mx-auto max-w-2xl space-y-6 sm:space-y-7">
          <div className="space-y-2.5 sm:space-y-3">
            <h1 className="font-display text-xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
              Ready when you speak or type.
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              Your Personal AI Assistant with browser voice recognition,
              synchronized speech playback, and private local conversation
              history.
            </p>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-sky-700 dark:text-cyan-300">
                {appMode === 'demo'
                  ? 'Demo Mode active (scripted local previews)'
                  : !serverHealthChecked
                    ? 'Checking server AI status…'
                    : aiConfigured
                      ? 'AI Mode active via server-side Gemini'
                      : 'AI Mode selected · Server key required for live replies'}
              </span>
              <span aria-hidden="true">·</span>
              <span>No background microphone recording</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2 gap-3">
            {QUICK_STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => onSelectPrompt(prompt)}
                className="group flex items-start justify-between gap-3 text-left rounded-2xl border border-slate-200/90 dark:border-cyan-500/20 bg-white/85 dark:bg-[#0B1224]/75 backdrop-blur-sm hover:border-sky-400 dark:hover:border-cyan-400/60 hover:bg-sky-50/70 dark:hover:bg-[#101C3A]/85 px-4 py-3.5 text-sm text-slate-700 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 leading-relaxed"
              >
                <span className="flex-1 min-w-0 break-words">{prompt}</span>
                <ArrowUpRight
                  className="h-4 w-4 shrink-0 mt-0.5 text-slate-400 dark:text-slate-500 group-hover:text-sky-600 dark:group-hover:text-cyan-300 transition-colors"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200/90 dark:border-cyan-500/15 bg-white/70 dark:bg-[#0B1224]/60 backdrop-blur-sm p-4 flex items-start gap-3">
            <Shield
              className="h-5 w-5 text-sky-600 dark:text-cyan-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="text-sm text-slate-600 dark:text-slate-300 space-y-1 min-w-0">
              <div className="font-medium text-slate-900 dark:text-slate-100">
                Microphone &amp; Conversation Privacy
              </div>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                The microphone activates only when you engage the EDITH Core
                and stops automatically when your phrase finishes. Audio is
                never recorded or saved by EDITH AI.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex-1 overflow-y-auto overflow-x-hidden px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6"
      role="log"
      aria-live="polite"
      aria-label="Conversation messages"
    >
      <div className="mx-auto max-w-3xl space-y-4 sm:space-y-5">
        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          const isThisSpeaking = speakingMessageId === msg.id;

          return (
            <article
              key={msg.id}
              className={`group min-w-0 animate-message-arrive rounded-2xl border p-3.5 sm:p-5 backdrop-blur-sm transition-colors ${
                isUser
                  ? 'ml-auto max-w-[94%] sm:max-w-[82%] lg:max-w-[78%] border-sky-300/80 dark:border-sky-400/30 bg-sky-50/85 dark:bg-[#0E2044]/75 shadow-[0_4px_24px_-12px_rgba(14,165,233,0.28)]'
                  : `mr-auto max-w-full sm:max-w-[92%] ${
                      isThisSpeaking
                        ? 'border-cyan-400/75 dark:border-cyan-400/55 bg-white/95 dark:bg-[#0B1630]/90 shadow-[0_0_26px_-8px_rgba(34,211,238,0.38)]'
                        : 'border-slate-200/90 dark:border-cyan-500/20 bg-white/90 dark:bg-[#0B1224]/80'
                    }`
              }`}
            >
              {/* Message Header Metadata */}
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 mb-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                  <span
                    className={`font-display font-semibold ${
                      isUser
                        ? 'text-sky-800 dark:text-sky-200'
                        : 'text-slate-900 dark:text-cyan-300'
                    }`}
                  >
                    {isUser ? 'You' : 'EDITH'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <time
                    dateTime={new Date(msg.timestamp).toISOString()}
                    className="font-mono tabular-nums whitespace-nowrap"
                  >
                    {formatTime(msg.timestamp)}
                  </time>
                  {isUser && msg.inputSource === 'voice' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-sky-700 dark:text-cyan-300 whitespace-nowrap">
                        <Mic className="h-3 w-3" aria-hidden="true" />
                        <span>Voice</span>
                      </span>
                    </>
                  )}
                  {!isUser && msg.mode === 'demo' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700 dark:text-amber-300 font-medium whitespace-nowrap">
                        Demo Preview
                      </span>
                    </>
                  )}
                </div>

                {/* Message Actions */}
                <div className="flex items-center gap-1 shrink-0 ml-auto">
                  {!isUser && isTtsSupported && (
                    <>
                      {isThisSpeaking ? (
                        isSpeechLoading ? (
                          <>
                            <span
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-600 dark:text-cyan-300"
                              aria-label="Preparing neural voice audio"
                              title="Preparing voice audio"
                            >
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            </span>
                            <button
                              type="button"
                              onClick={onStopSpeech}
                              aria-label="Cancel voice synthesis"
                              title="Cancel audio"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-600 dark:text-rose-400 hover:bg-slate-100 dark:hover:bg-rose-500/15 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
                            >
                              <Square className="h-3.5 w-3.5 fill-current" />
                            </button>
                          </>
                        ) : (
                          <>
                            {isSpeechPaused ? (
                              <button
                                type="button"
                                onClick={onResumeSpeech}
                                aria-label="Resume reading message"
                                title="Resume speech"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-600 dark:text-cyan-300 hover:bg-slate-100 dark:hover:bg-cyan-500/15 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
                              >
                                <Play className="h-3.5 w-3.5 fill-current" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={onPauseSpeech}
                                aria-label="Pause reading message"
                                title="Pause speech"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-600 dark:text-cyan-300 hover:bg-slate-100 dark:hover:bg-cyan-500/15 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
                              >
                                <Pause className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={onStopSpeech}
                              aria-label="Stop reading message"
                              title="Stop speech"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-600 dark:text-rose-400 hover:bg-slate-100 dark:hover:bg-rose-500/15 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
                            >
                              <Square className="h-3.5 w-3.5 fill-current" />
                            </button>
                          </>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSpeakMessage(msg)}
                          aria-label="Read message aloud"
                          title="Read aloud"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-cyan-300 hover:bg-slate-100 dark:hover:bg-cyan-500/15 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
                        >
                          <Volume2 className="h-4 w-4" />
                        </button>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopy(msg.id, msg.content)}
                    aria-label="Copy message text"
                    title="Copy message"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-cyan-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
                  >
                    {copiedId === msg.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteMessage(msg.id)}
                    aria-label="Delete message"
                    title="Delete message"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:text-slate-500 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-rose-500/15 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Message Content */}
              <div className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {msg.content}
              </div>
            </article>
          );
        })}

        {isProcessing && (
          <div
            className="mr-auto max-w-full sm:max-w-[92%] rounded-2xl border border-sky-200 dark:border-cyan-500/30 bg-white/90 dark:bg-[#0B1224]/85 backdrop-blur-sm p-3.5 sm:p-5"
            aria-label="EDITH is generating a response"
          >
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-3">
              <span className="font-display font-semibold text-slate-900 dark:text-cyan-300">
                EDITH
              </span>
              <span aria-hidden="true">·</span>
              <span>Processing response…</span>
            </div>
            <div className="space-y-2.5 animate-pulse">
              <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-cyan-500/15" />
              <div className="h-3.5 w-1/2 rounded bg-slate-200 dark:bg-sky-500/15" />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
