import { AlertTriangle, Loader2, Mic, MicOff, Radio, Square, Volume2 } from 'lucide-react';
import type { AssistantStatus, VoiceInteractionMode } from '../types/assistant';

interface EdithCoreOrbProps {
  status: AssistantStatus;
  voiceInteractionMode?: VoiceInteractionMode;
  isListening: boolean;
  isStarting: boolean;
  isSpeechSupported: boolean;
  isSpeaking: boolean;
  isPaused: boolean;
  hasInterimSpeech: boolean;
  compact?: boolean;
  onToggleListening: () => void;
}

export function EdithCoreOrb({
  status,
  voiceInteractionMode = 'standard',
  isListening,
  isStarting,
  isSpeechSupported,
  isSpeaking,
  isPaused,
  hasInterimSpeech,
  compact = false,
  onToggleListening,
}: EdithCoreOrbProps) {
  const isLive = voiceInteractionMode === 'live';
  const isConnecting = status === 'connecting';
  const isDisabled =
    !isSpeechSupported || (!isLive && status === 'processing');
  const isActivelySpeaking = isSpeaking && !isPaused;

  const containerSize = compact
    ? 'h-[72px] w-[72px]'
    : 'h-32 w-32 lg:h-40 lg:w-40';
  const buttonSize = compact
    ? 'h-14 w-14'
    : 'h-20 w-20 lg:h-24 lg:w-24';

  const getOrbAriaLabel = () => {
    if (!isSpeechSupported) {
      return isLive
        ? 'Gemini Live audio unsupported in this browser'
        : 'Voice recognition unsupported in this browser';
    }
    if (isConnecting) return 'Connecting Gemini Live session';
    if (isLive) {
      if (isListening || isSpeaking || status === 'processing') {
        return 'Disconnect Gemini Live session';
      }
      return 'Start Gemini Live voice conversation';
    }
    if (status === 'processing') return 'Processing response';
    if (isListening) return 'Stop listening';
    return 'Activate voice input';
  };

  const ringStrokeClass =
    status === 'error'
      ? 'text-rose-500/70 dark:text-rose-400/70'
      : isConnecting
        ? 'text-amber-500 dark:text-cyan-300'
        : isListening
          ? 'text-cyan-500 dark:text-cyan-400'
          : status === 'processing'
            ? 'text-sky-500 dark:text-cyan-300'
            : isSpeaking
              ? 'text-emerald-500 dark:text-cyan-300'
              : 'text-sky-500/45 dark:text-cyan-400/45';

  return (
    <div
      className={`relative flex items-center justify-center shrink-0 select-none ${containerSize}`}
    >
      {/* Ambient Idle Halo */}
      {status === 'idle' && !isStarting && isSpeechSupported && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-2 rounded-full bg-gradient-to-tr from-sky-500/10 via-cyan-400/15 to-blue-500/10 dark:from-cyan-500/15 dark:via-sky-500/20 dark:to-blue-600/15 blur-md animate-orb-idle"
        />
      )}

      {/* Connecting Pulse Ring */}
      {isConnecting && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-1 rounded-full border border-amber-400/60 dark:border-cyan-300/60 bg-amber-400/10 dark:bg-cyan-400/10 animate-voice-ring"
        />
      )}

      {/* Listening Expanding Rings */}
      {isListening && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-1 rounded-full border border-cyan-400/60 bg-cyan-500/10 animate-voice-ring"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-1 rounded-full border border-sky-400/45 bg-sky-500/10 animate-voice-ring-delayed"
          />
        </>
      )}

      {/* Speaking Harmonic Resonance */}
      {isActivelySpeaking && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-1 rounded-full border border-cyan-400/50 bg-cyan-400/10 animate-speaking-harmonic"
        />
      )}

      {/* Concentric Holographic SVG Rings */}
      <svg
        viewBox="0 0 160 160"
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 h-full w-full ${ringStrokeClass}`}
      >
        {/* Outer Precision Calibration Ring */}
        <circle
          cx="80"
          cy="80"
          r="74"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="4 8"
          className={
            status === 'processing' || isConnecting
              ? 'origin-center animate-orb-spin-fast opacity-90'
              : 'origin-center animate-orb-spin opacity-55'
          }
        />

        {/* Inner Segmented Energy Ring */}
        <circle
          cx="80"
          cy="80"
          r="62"
          fill="none"
          stroke="currentColor"
          strokeWidth={
            status === 'processing' || isListening || isConnecting ? '2' : '1.25'
          }
          strokeDasharray={
            status === 'processing' || isConnecting ? '42 20 18 20' : '64 28'
          }
          strokeLinecap="round"
          className={
            status === 'processing' || isConnecting
              ? 'origin-center animate-orb-spin-reverse opacity-95'
              : isListening || isActivelySpeaking
                ? 'origin-center animate-orb-spin-reverse opacity-85'
                : 'opacity-45'
          }
        />

        {/* Cardinal Alignment Ticks */}
        {!compact && (
          <g stroke="currentColor" strokeWidth="1.25" className="opacity-50">
            <line x1="80" y1="2" x2="80" y2="10" />
            <line x1="80" y1="150" x2="80" y2="158" />
            <line x1="2" y1="80" x2="10" y2="80" />
            <line x1="150" y1="80" x2="158" y2="80" />
          </g>
        )}
      </svg>

      {/* Primary Interactive Core Button */}
      <button
        type="button"
        onClick={onToggleListening}
        disabled={isDisabled}
        aria-pressed={isListening}
        aria-label={getOrbAriaLabel()}
        className={`relative z-10 inline-flex items-center justify-center rounded-full border transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-400 ${buttonSize} ${
          !isSpeechSupported
            ? 'border-slate-300 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-900/90 text-slate-400 dark:text-slate-500 cursor-not-allowed'
            : status === 'error' && !isListening
              ? 'border-rose-400/70 dark:border-rose-500/70 bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 shadow-[0_0_24px_-6px_rgba(244,63,94,0.45)]'
              : isConnecting
                ? 'border-amber-400/80 dark:border-cyan-300/80 bg-amber-50/90 dark:bg-[#0E1E3B] text-amber-700 dark:text-cyan-200 shadow-[0_0_28px_-4px_rgba(34,211,238,0.5)]'
                : isListening
                  ? `border-cyan-300 bg-gradient-to-b from-cyan-500 to-sky-600 text-white ${
                      hasInterimSpeech
                        ? 'shadow-[0_0_34px_-2px_rgba(34,211,238,0.85)] scale-105'
                        : 'shadow-[0_0_26px_-4px_rgba(34,211,238,0.65)] scale-[1.03]'
                    }`
                  : status === 'processing'
                    ? 'border-sky-400/70 dark:border-cyan-400/60 bg-sky-50 dark:bg-[#0D1A35] text-sky-700 dark:text-cyan-300 cursor-wait shadow-[0_0_26px_-6px_rgba(56,189,248,0.45)]'
                    : isSpeaking
                      ? 'border-cyan-400/75 bg-gradient-to-b from-sky-600 to-cyan-700 text-white shadow-[0_0_28px_-4px_rgba(34,211,238,0.55)]'
                      : 'border-sky-300/80 dark:border-cyan-400/40 bg-gradient-to-b from-white to-slate-100 dark:from-[#12203F] dark:to-[#091126] text-sky-700 dark:text-cyan-300 hover:border-sky-500 dark:hover:border-cyan-300 hover:shadow-[0_0_28px_-6px_rgba(34,211,238,0.45)]'
        }`}
      >
        {!isSpeechSupported ? (
          <MicOff className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
        ) : isStarting || isConnecting || status === 'processing' ? (
          <Loader2
            className={`${compact ? 'h-5 w-5' : 'h-7 w-7'} animate-spin`}
          />
        ) : isListening ? (
          <Square className={compact ? 'h-4 w-4 fill-current' : 'h-6 w-6 fill-current'} />
        ) : isSpeaking ? (
          <Volume2 className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
        ) : status === 'error' ? (
          <AlertTriangle className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
        ) : isLive ? (
          <Radio className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
        ) : (
          <Mic className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
        )}
      </button>
    </div>
  );
}
