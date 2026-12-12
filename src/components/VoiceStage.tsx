import {
  AlertCircle,
  ArrowUpRight,
  Clock,
  Cpu,
  Loader2,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  Radio,
  Square,
  Volume2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { QUICK_STARTER_PROMPTS } from '../constants/languages';
import type {
  AppMode,
  AssistantStatus,
  LiveConnectionState,
  MicPermissionState,
  ServerHealth,
  TtsEngine,
  VoiceInteractionMode,
} from '../types/assistant';
import { EdithCoreOrb } from './EdithCoreOrb';

interface VoiceStageProps {
  status: AssistantStatus;
  voiceInteractionMode: VoiceInteractionMode;
  onChangeVoiceInteractionMode: (mode: VoiceInteractionMode) => void;
  isListening: boolean;
  isStarting: boolean;
  isSpeechSupported: boolean;
  permissionState: MicPermissionState;
  interimTranscript: string;
  isSpeechLoading: boolean;
  isSpeaking: boolean;
  isPaused: boolean;
  activeSpeechEngine: TtsEngine | null;
  ttsEngineSetting: TtsEngine;
  isProcessing: boolean;
  activeLanguageLabel: string;
  appMode: AppMode;
  serverHealth: ServerHealth;
  liveConnectionState: LiveConnectionState;
  isLiveSupported: boolean;
  isLiveMuted: boolean;
  liveVoiceName: string;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  onToggleListening: () => void;
  onPauseSpeech: () => void;
  onResumeSpeech: () => void;
  onStopSpeech: () => void;
  onToggleLiveMute: () => void;
  onInterruptLiveSpeaking: () => void;
  onDisconnectLive: () => void;
  onSelectPrompt: (prompt: string) => void;
}

export function VoiceStage({
  status,
  voiceInteractionMode,
  onChangeVoiceInteractionMode,
  isListening,
  isStarting,
  isSpeechSupported,
  permissionState,
  interimTranscript,
  isSpeechLoading,
  isSpeaking,
  isPaused,
  activeSpeechEngine,
  ttsEngineSetting,
  isProcessing,
  activeLanguageLabel,
  appMode,
  serverHealth,
  liveConnectionState,
  isLiveSupported,
  isLiveMuted,
  liveVoiceName,
  liveInputTranscript,
  liveOutputTranscript,
  onToggleListening,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onToggleLiveMute,
  onInterruptLiveSpeaking,
  onDisconnectLive,
  onSelectPrompt,
}: VoiceStageProps) {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const formattedTime = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(now);

  const formattedCompactTime = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);

  const formattedDate = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(now);

  const isLiveMode = voiceInteractionMode === 'live';
  const isLiveSessionActive =
    isLiveMode &&
    liveConnectionState !== 'idle' &&
    liveConnectionState !== 'error';
  const effectiveOrbSupported = isLiveMode
    ? isLiveSupported && appMode === 'ai'
    : isSpeechSupported;
  const effectiveIsListening = isLiveMode
    ? liveConnectionState === 'listening' && !isLiveMuted
    : isListening;
  const effectiveIsStarting = isLiveMode
    ? liveConnectionState === 'connecting' || liveConnectionState === 'reconnecting'
    : isStarting;
  const effectiveIsSpeaking = isLiveMode
    ? liveConnectionState === 'speaking'
    : isSpeaking;
  const effectiveIsPaused = isLiveMode ? false : isPaused;

  const getStatusDescriptor = () => {
    if (isLiveMode) {
      if (appMode === 'demo') {
        return {
          label: 'Live unavailable in Demo',
          detail: 'Switch to AI Mode to start real-time Gemini Live voice.',
          tone: 'text-amber-700 dark:text-amber-300',
          icon: <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />,
        };
      }
      if (!isLiveSupported) {
        return {
          label: 'Live audio unsupported',
          detail: 'Browser lacks Web Audio / WebSocket support. Use Standard Voice.',
          tone: 'text-amber-700 dark:text-amber-300',
          icon: <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />,
        };
      }
      if (liveConnectionState === 'connecting') {
        return {
          label: 'Connecting Gemini Live',
          detail: `Initializing real-time voice (${liveVoiceName})…`,
          tone: 'text-amber-700 dark:text-cyan-300',
          icon: <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />,
        };
      }
      if (liveConnectionState === 'reconnecting') {
        return {
          label: 'Reconnecting Live…',
          detail: 'Restoring real-time Gemini Live stream…',
          tone: 'text-amber-700 dark:text-cyan-300',
          icon: <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />,
        };
      }
      if (liveConnectionState === 'speaking') {
        return {
          label: `Live Speaking · ${liveVoiceName}`,
          detail: liveOutputTranscript
            ? `"${liveOutputTranscript}"`
            : 'Speak anytime to interrupt, or tap Stop.',
          tone: 'text-emerald-700 dark:text-cyan-300',
          icon: <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
        };
      }
      if (liveConnectionState === 'processing') {
        return {
          label: 'Live · Processing',
          detail: liveInputTranscript
            ? `"${liveInputTranscript}"`
            : 'Processing live voice turn…',
          tone: 'text-sky-700 dark:text-sky-300',
          icon: <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />,
        };
      }
      if (liveConnectionState === 'listening') {
        return {
          label: isLiveMuted
            ? `Live Muted · ${liveVoiceName}`
            : `Live Listening · ${liveVoiceName}`,
          detail: liveInputTranscript
            ? `"${liveInputTranscript}"`
            : isLiveMuted
              ? 'Microphone muted. Unmute to speak hands-free.'
              : 'Hands-free conversation active (English / Roman Urdu).',
          tone: isLiveMuted
            ? 'text-amber-700 dark:text-amber-300'
            : 'text-sky-700 dark:text-cyan-300',
          icon: isLiveMuted ? (
            <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
          ),
        };
      }
      if (liveConnectionState === 'error' || status === 'error') {
        return {
          label: 'Live attention required',
          detail: 'Review the alert or switch to Standard Voice for Neural TTS.',
          tone: 'text-rose-700 dark:text-rose-300',
          icon: <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />,
        };
      }
      if (permissionState === 'denied') {
        return {
          label: 'Microphone blocked',
          detail: 'Allow microphone permission in browser settings to connect Live.',
          tone: 'text-rose-700 dark:text-rose-300',
          icon: <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />,
        };
      }
      return {
        label: `Live Ready · ${liveVoiceName}`,
        detail: 'Tap the EDITH Core to start hands-free real-time voice.',
        tone: 'text-slate-700 dark:text-slate-200',
        icon: <Radio className="h-4 w-4 shrink-0 text-sky-600 dark:text-cyan-400" aria-hidden="true" />,
      };
    }

    if (!isSpeechSupported) {
      return {
        label: 'Voice input unavailable',
        detail: 'Browser SpeechRecognition unsupported. Text input and available playback remain active.',
        tone: 'text-amber-700 dark:text-amber-300',
        icon: <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />,
      };
    }
    if (isStarting) {
      return {
        label: 'Initializing microphone',
        detail: 'Waiting for browser permission confirmation…',
        tone: 'text-sky-700 dark:text-cyan-300',
        icon: <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />,
      };
    }
    if (isListening) {
      return {
        label: `Listening · ${activeLanguageLabel}`,
        detail: interimTranscript
          ? `"${interimTranscript}"`
          : 'Speak clearly. Tap the EDITH Core when finished.',
        tone: 'text-sky-700 dark:text-cyan-300',
        icon: <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />,
      };
    }
    if (isSpeechLoading) {
      return {
        label: 'Preparing EDITH voice',
        detail: 'Synthesizing natural neural audio…',
        tone: 'text-sky-700 dark:text-cyan-300',
        icon: <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />,
      };
    }
    if (status === 'processing') {
      return {
        label: 'Processing request',
        detail:
          appMode === 'demo'
            ? 'Generating Demo Mode preview response…'
            : `Generating response via ${serverHealth.model}…`,
        tone: 'text-sky-700 dark:text-sky-300',
        icon: <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />,
      };
    }
    if (isSpeaking) {
      const engineLabel =
        activeSpeechEngine === 'neural' ? 'Neural Voice' : 'Browser Voice';
      return {
        label: isPaused ? 'Speech paused' : `Speaking · ${engineLabel}`,
        detail: isPaused
          ? 'Audio playback paused. Resume or stop below.'
          : activeSpeechEngine === 'neural'
            ? 'Synchronized EDITH neural voice playback active.'
            : 'Synchronized browser text-to-speech playback active.',
        tone: 'text-emerald-700 dark:text-cyan-300',
        icon: <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
      };
    }
    if (status === 'error') {
      return {
        label: 'Attention required',
        detail: 'Review the alert message in the conversation panel.',
        tone: 'text-rose-700 dark:text-rose-300',
        icon: <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />,
      };
    }
    if (permissionState === 'denied') {
      return {
        label: 'Microphone blocked',
        detail: 'Allow microphone permission in browser settings, or type below.',
        tone: 'text-rose-700 dark:text-rose-300',
        icon: <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />,
      };
    }
    return {
      label: 'Core standing by',
      detail: 'Tap the EDITH Core to speak, or enter a prompt.',
      tone: 'text-slate-700 dark:text-slate-200',
      icon: <Mic className="h-4 w-4 shrink-0 text-sky-600 dark:text-cyan-400" aria-hidden="true" />,
    };
  };

  const getAiStatusText = () => {
    if (appMode === 'demo') return 'Demo Mode · Local preview';
    if (!serverHealth.checked) return 'Checking server status…';
    if (!serverHealth.reachable) return 'Server unreachable';
    if (!serverHealth.aiConfigured) return 'Server API key required';
    if (isLiveMode) {
      return `Live · ${serverHealth.liveModel ?? 'gemini-4-live'}`;
    }
    return `Connected · ${serverHealth.model}`;
  };

  const getMicStatusText = () => {
    if (!effectiveOrbSupported && !isLiveMode) return 'API unsupported';
    if (isLiveMode) {
      if (!isLiveSupported) return 'Audio unsupported';
      if (isLiveSessionActive) return isLiveMuted ? 'Muted (Live)' : 'Streaming 16kHz';
    }
    if (isListening) return 'Listening active';
    if (effectiveIsStarting) return 'Requesting access…';
    switch (permissionState) {
      case 'granted':
        return 'Granted · Ready';
      case 'denied':
        return 'Blocked in browser';
      case 'prompt':
        return 'Prompt on activation';
      default:
        return 'Ready on activation';
    }
  };

  const descriptor = getStatusDescriptor();
  const activeCaptionText = isLiveMode
    ? liveOutputTranscript || liveInputTranscript
    : interimTranscript;
  const hasInterimSpeech = activeCaptionText.trim().length > 0;
  const showActivityWaveform =
    effectiveIsListening || (effectiveIsSpeaking && !effectiveIsPaused);

  return (
    <>
      {/* Mobile Compact Command Core (< 768px) */}
      <section
        aria-label="EDITH Core mobile voice stage"
        className="md:hidden border-b border-slate-200/90 dark:border-cyan-500/20 bg-white/85 dark:bg-[#081022]/90 backdrop-blur-md px-3.5 py-3 shrink-0 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div
            className="inline-flex items-center rounded-lg border border-slate-200/90 dark:border-cyan-500/20 bg-slate-100/80 dark:bg-[#0B152C] p-0.5"
            role="group"
            aria-label="Voice mode"
          >
            <button
              type="button"
              onClick={() => onChangeVoiceInteractionMode('standard')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                !isLiveMode
                  ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Standard
            </button>
            <button
              type="button"
              onClick={() => onChangeVoiceInteractionMode('live')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                isLiveMode
                  ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Radio className="h-3 w-3" aria-hidden="true" />
              <span>Gemini Live</span>
            </button>
          </div>

          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
            {isLiveMode ? liveVoiceName : activeLanguageLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
          <div className="flex items-center gap-3 min-w-0 flex-1 basis-[220px]">
            <EdithCoreOrb
              status={status}
              voiceInteractionMode={voiceInteractionMode}
              isListening={effectiveIsListening}
              isStarting={effectiveIsStarting}
              isSpeechSupported={effectiveOrbSupported}
              isSpeaking={effectiveIsSpeaking}
              isPaused={effectiveIsPaused}
              hasInterimSpeech={hasInterimSpeech}
              compact
              onToggleListening={onToggleListening}
            />

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className={`flex items-center gap-1.5 text-xs font-semibold min-w-0 ${descriptor.tone}`}>
                  {descriptor.icon}
                  <span className="truncate">{descriptor.label}</span>
                </div>

                {showActivityWaveform && (
                  <div
                    className="inline-flex items-center gap-1 h-4 shrink-0"
                    aria-hidden="true"
                  >
                    {[0, 0.14, 0.28, 0.42, 0.22].map((delay, idx) => (
                      <span
                        key={idx}
                        className={`w-0.5 rounded-full animate-voice-bar ${
                          effectiveIsListening
                            ? hasInterimSpeech
                              ? 'h-4 bg-cyan-400'
                              : 'h-3.5 bg-sky-500 dark:bg-cyan-400/80'
                            : 'h-3.5 bg-emerald-500 dark:bg-cyan-300'
                        }`}
                        style={{ animationDelay: `${delay}s` }}
                      />
                    ))}
                  </div>
                )}
              </div>

              <p
                className={`mt-0.5 text-xs text-slate-600 dark:text-slate-300 ${
                  hasInterimSpeech ? 'line-clamp-2 break-words' : 'truncate'
                }`}
                aria-live="polite"
              >
                {hasInterimSpeech
                  ? descriptor.detail
                  : `${getAiStatusText()} · ${formattedCompactTime}`}
              </p>

              {!hasInterimSpeech && (
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {getMicStatusText()} · {activeLanguageLabel}
                </p>
              )}
            </div>
          </div>

          {isLiveSessionActive && (
            <div
              className="flex items-center gap-1.5 shrink-0 ml-auto"
              role="group"
              aria-label="Active Gemini Live controls"
            >
              <button
                type="button"
                onClick={onToggleLiveMute}
                aria-label={isLiveMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`inline-flex h-9 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  isLiveMuted
                    ? 'border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                    : 'border-slate-200 dark:border-cyan-500/30 bg-white dark:bg-[#0E1933] text-slate-800 dark:text-slate-100'
                }`}
              >
                {isLiveMuted ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                <span>{isLiveMuted ? 'Unmute' : 'Mute'}</span>
              </button>

              {liveConnectionState === 'speaking' && (
                <button
                  type="button"
                  onClick={onInterruptLiveSpeaking}
                  aria-label="Interrupt EDITH speech"
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-sky-200 dark:border-cyan-500/30 bg-sky-50 dark:bg-[#0E1933] px-2.5 text-xs font-medium text-sky-800 dark:text-cyan-200 transition-colors whitespace-nowrap"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              )}

              <button
                type="button"
                onClick={onDisconnectLive}
                aria-label="Disconnect Gemini Live"
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/50 px-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors whitespace-nowrap"
              >
                <PhoneOff className="h-3.5 w-3.5" />
                <span>End</span>
              </button>
            </div>
          )}

          {!isLiveMode && (isSpeaking || isSpeechLoading) && (
            <div
              className="flex items-center gap-1.5 shrink-0 ml-auto"
              role="group"
              aria-label="Active speech playback controls"
            >
              {isSpeaking && (
                isPaused ? (
                  <button
                    type="button"
                    onClick={onResumeSpeech}
                    aria-label="Resume speech"
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 dark:border-cyan-500/30 bg-white dark:bg-[#0E1933] px-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#132245] transition-colors whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Resume</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onPauseSpeech}
                    aria-label="Pause speech"
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 dark:border-cyan-500/30 bg-white dark:bg-[#0E1933] px-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#132245] transition-colors whitespace-nowrap"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </button>
                )
              )}
              <button
                type="button"
                onClick={onStopSpeech}
                aria-label="Stop speech"
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/50 px-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors whitespace-nowrap"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Tablet (reduced width) & Desktop Command Center Core Column */}
      <aside
        aria-label="EDITH Core command center"
        className="hidden md:flex md:w-[252px] lg:w-[332px] xl:w-[388px] shrink-0 flex-col border-r border-slate-200/90 dark:border-cyan-500/20 bg-white/75 dark:bg-[#081022]/80 backdrop-blur-md overflow-y-auto overflow-x-hidden"
      >
        {/* Central Core Display */}
        <div className="px-4 pt-5 pb-4 lg:px-6 lg:pt-6 lg:pb-5 border-b border-slate-200/80 dark:border-cyan-500/15 flex flex-col items-center text-center">
          <div className="w-full flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-3">
            <span className="font-display font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
              EDITH Core
            </span>
            <span className="font-mono tabular-nums text-sky-700 dark:text-cyan-300 truncate">
              {isLiveMode ? liveVoiceName : activeLanguageLabel}
            </span>
          </div>

          {/* Voice Interaction Mode Toggle */}
          <div
            className="w-full grid grid-cols-2 gap-1 rounded-xl border border-slate-200/90 dark:border-cyan-500/20 bg-slate-100/90 dark:bg-[#0B152C] p-1 mb-4"
            role="group"
            aria-label="Voice conversation mode"
          >
            <button
              type="button"
              onClick={() => onChangeVoiceInteractionMode('standard')}
              className={`rounded-lg px-2 py-1.5 text-xs font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                !isLiveMode
                  ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs dark:ring-1 dark:ring-cyan-400/35'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Standard Voice
            </button>
            <button
              type="button"
              onClick={() => onChangeVoiceInteractionMode('live')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                isLiveMode
                  ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs dark:ring-1 dark:ring-cyan-400/35'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Gemini Live</span>
            </button>
          </div>

          <EdithCoreOrb
            status={status}
            voiceInteractionMode={voiceInteractionMode}
            isListening={effectiveIsListening}
            isStarting={effectiveIsStarting}
            isSpeechSupported={effectiveOrbSupported}
            isSpeaking={effectiveIsSpeaking}
            isPaused={effectiveIsPaused}
            hasInterimSpeech={hasInterimSpeech}
            onToggleListening={onToggleListening}
          />

          {/* Synchronized Activity Waveform (shown strictly during active voice I/O) */}
          <div className="mt-3 lg:mt-4 min-h-[20px] flex items-center justify-center">
            {showActivityWaveform ? (
              <div
                className="inline-flex items-center gap-1.5 h-5"
                aria-hidden="true"
              >
                {[0, 0.14, 0.28, 0.42, 0.22].map((delay, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full animate-voice-bar ${
                      effectiveIsListening
                        ? hasInterimSpeech
                          ? 'h-5 bg-cyan-400'
                          : 'h-4 bg-sky-500 dark:bg-cyan-400/80'
                        : 'h-4 bg-emerald-500 dark:bg-cyan-300'
                    }`}
                    style={{ animationDelay: `${delay}s` }}
                  />
                ))}
              </div>
            ) : (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {isLiveMode
                  ? liveConnectionState === 'connecting'
                    ? 'Connecting Live session'
                    : liveConnectionState === 'reconnecting'
                      ? 'Reconnecting Live…'
                      : isLiveMuted
                        ? 'Microphone muted'
                        : `Live · ${liveVoiceName}`
                  : isSpeechLoading
                    ? 'Synthesizing voice'
                    : isSpeechSupported
                      ? status === 'processing'
                        ? 'Awaiting response'
                        : isPaused
                          ? 'Audio paused'
                          : ttsEngineSetting === 'neural'
                            ? 'Tap core · Neural Voice'
                            : 'Tap core · Browser Voice'
                      : 'Text mode active'}
              </span>
            )}
          </div>

          {/* Real State & Interim Transcript Readout */}
          <div className="mt-2 w-full space-y-1">
            <div className={`flex items-center justify-center gap-2 text-sm font-semibold ${descriptor.tone}`}>
              {descriptor.icon}
              <span className="truncate">{descriptor.label}</span>
            </div>
            <p
              className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 min-h-[34px] px-1 lg:px-2 break-words"
              aria-live="polite"
            >
              {descriptor.detail}
            </p>
          </div>

          {/* Gemini Live Active Controls */}
          {isLiveSessionActive && (
            <div
              className="mt-3 flex flex-wrap items-center justify-center gap-2 w-full"
              role="group"
              aria-label="Gemini Live voice controls"
            >
              <button
                type="button"
                onClick={onToggleLiveMute}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap min-h-[38px] ${
                  isLiveMuted
                    ? 'border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
                    : 'border-slate-200 dark:border-cyan-500/30 bg-white dark:bg-[#0E1933] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#132245]'
                }`}
              >
                {isLiveMuted ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                <span>{isLiveMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
              </button>

              {liveConnectionState === 'speaking' && (
                <button
                  type="button"
                  onClick={onInterruptLiveSpeaking}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 dark:border-cyan-500/35 bg-sky-50 dark:bg-[#0E1933] px-3 py-2 text-xs font-medium text-sky-800 dark:text-cyan-200 hover:bg-sky-100 dark:hover:bg-[#132245] transition-colors whitespace-nowrap min-h-[38px]"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop Audio</span>
                </button>
              )}

              <button
                type="button"
                onClick={onDisconnectLive}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors whitespace-nowrap min-h-[38px]"
              >
                <PhoneOff className="h-3.5 w-3.5" />
                <span>Disconnect</span>
              </button>
            </div>
          )}

          {/* Synchronized TTS Playback Controls (Standard Mode) */}
          {!isLiveMode && (isSpeaking || isSpeechLoading) && (
            <div
              className="mt-3 flex flex-wrap items-center justify-center gap-2 w-full"
              role="group"
              aria-label="Active speech playback controls"
            >
              {isSpeaking && (
                isPaused ? (
                  <button
                    type="button"
                    onClick={onResumeSpeech}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-cyan-500/30 bg-white dark:bg-[#0E1933] px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#132245] transition-colors whitespace-nowrap min-h-[38px]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Resume</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onPauseSpeech}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-cyan-500/30 bg-white dark:bg-[#0E1933] px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#132245] transition-colors whitespace-nowrap min-h-[38px]"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </button>
                )
              )}
              <button
                type="button"
                onClick={onStopSpeech}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors whitespace-nowrap min-h-[38px]"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>{isSpeechLoading ? 'Cancel Audio' : 'Stop Audio'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Real System & Time Status Readout */}
        <div className="px-4 py-3.5 lg:px-6 lg:py-4 border-b border-slate-200/80 dark:border-cyan-500/15 space-y-2.5 lg:space-y-3">
          <h2 className="font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
            System Status
          </h2>

          <div className="space-y-2 lg:space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 shrink-0">
                <Clock className="h-3.5 w-3.5 text-sky-600 dark:text-cyan-400 shrink-0" aria-hidden="true" />
                <span>Local Time</span>
              </span>
              <span className="font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 min-w-0 truncate">
                {formattedTime}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-slate-600 dark:text-slate-400 pl-5.5 shrink-0">
                Date
              </span>
              <span className="font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 min-w-0 truncate">
                {formattedDate}
              </span>
            </div>

            <div className="h-px bg-slate-200/80 dark:bg-cyan-500/10" />

            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 shrink-0">
                <Cpu className="h-3.5 w-3.5 text-sky-600 dark:text-cyan-400 shrink-0" aria-hidden="true" />
                <span>AI Engine</span>
              </span>
              <span
                className={`font-medium text-right min-w-0 truncate ${
                  appMode === 'demo'
                    ? 'text-amber-700 dark:text-amber-300'
                    : serverHealth.checked && (!serverHealth.reachable || !serverHealth.aiConfigured)
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-cyan-300'
                }`}
              >
                {getAiStatusText()}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 shrink-0">
                <Mic className="h-3.5 w-3.5 text-sky-600 dark:text-cyan-400 shrink-0" aria-hidden="true" />
                <span>Microphone</span>
              </span>
              <span
                className={`font-medium text-right min-w-0 truncate ${
                  permissionState === 'denied' || (!isLiveMode && !isSpeechSupported)
                    ? 'text-rose-700 dark:text-rose-300'
                    : effectiveIsListening
                      ? 'text-sky-700 dark:text-cyan-300'
                      : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {getMicStatusText()}
              </span>
            </div>
          </div>
        </div>

        {/* Quick Command Shortcuts */}
        <div className="px-4 py-3.5 lg:px-6 lg:py-4 space-y-2.5 flex-1">
          <h2 className="font-display text-xs font-semibold text-slate-500 dark:text-slate-400">
            Quick Commands
          </h2>
          <div className="space-y-2">
            {QUICK_STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isProcessing}
                onClick={() => onSelectPrompt(prompt)}
                className="group w-full flex items-start justify-between gap-2.5 text-left rounded-xl border border-slate-200/90 dark:border-cyan-500/15 bg-white/80 dark:bg-[#0D1730]/70 hover:border-sky-400 dark:hover:border-cyan-400/50 hover:bg-sky-50/70 dark:hover:bg-[#112042] disabled:opacity-50 disabled:cursor-not-allowed px-3 py-2.5 text-xs text-slate-700 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 leading-relaxed"
              >
                <span className="flex-1 min-w-0 break-words">{prompt}</span>
                <ArrowUpRight
                  className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400 dark:text-slate-500 group-hover:text-sky-600 dark:group-hover:text-cyan-300 transition-colors"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </div>
      </aside>
    </>
  );
}
