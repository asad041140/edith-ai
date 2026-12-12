import {
  CheckCircle2,
  Mic,
  Radio,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { useMemo, useRef } from 'react';
import {
  DEFAULT_VOICE_SETTINGS,
  NEURAL_VOICE_PROFILES,
  SUPPORTED_LANGUAGES,
} from '../constants/languages';
import { useFocusTrap } from '../hooks/useFocusTrap';
import type {
  AppMode,
  LiveVoiceProfile,
  MicPermissionState,
  NeuralVoiceId,
  ServerHealth,
  VoiceInteractionMode,
  VoiceSettings,
} from '../types/assistant';

interface VoiceSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: VoiceSettings;
  onUpdateSettings: (next: VoiceSettings) => void;
  voices: SpeechSynthesisVoice[];
  liveVoices: LiveVoiceProfile[];
  liveVoicesApiVerified: boolean;
  voiceInteractionMode: VoiceInteractionMode;
  onChangeVoiceInteractionMode: (mode: VoiceInteractionMode) => void;
  isRecognitionSupported: boolean;
  isSynthesisSupported: boolean;
  isBrowserSynthesisSupported: boolean;
  permissionState: MicPermissionState;
  appMode: AppMode;
  onChangeAppMode: (mode: AppMode) => void;
  serverHealth: ServerHealth;
  onTestVoice: () => void;
  onClearConversation: () => void;
  onDeleteAllHistory: () => void;
}

export function VoiceSettingsModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  voices,
  liveVoices,
  liveVoicesApiVerified,
  voiceInteractionMode,
  onChangeVoiceInteractionMode,
  isRecognitionSupported,
  isSynthesisSupported,
  isBrowserSynthesisSupported,
  permissionState,
  appMode,
  onChangeAppMode,
  serverHealth,
  onTestVoice,
  onClearConversation,
  onDeleteAllHistory,
}: VoiceSettingsModalProps) {
  const dialogPanelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap({
    isOpen,
    containerRef: dialogPanelRef,
    onClose,
  });

  const sortedVoices = useMemo(() => {
    const langPrefix = settings.language.split('-')[0].toLowerCase();
    return [...voices].sort((a, b) => {
      const aMatches = a.lang.toLowerCase().startsWith(langPrefix) ? 0 : 1;
      const bMatches = b.lang.toLowerCase().startsWith(langPrefix) ? 0 : 1;
      if (aMatches !== bMatches) return aMatches - bMatches;
      return a.name.localeCompare(b.name);
    });
  }, [voices, settings.language]);

  if (!isOpen) return null;

  const permissionLabelMap: Record<MicPermissionState, string> = {
    granted: 'Granted',
    prompt: 'Will ask when activated',
    denied: 'Denied in browser settings',
    unknown: 'Ready to request on use',
    unsupported: 'Not supported in this browser',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Voice and assistant settings"
    >
      <div
        className="fixed inset-0 bg-[#02050E]/75 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={dialogPanelRef}
        tabIndex={-1}
        className="relative z-10 flex h-full w-full max-w-md flex-col bg-white/95 dark:bg-[#081022]/95 backdrop-blur-xl border-l border-slate-200 dark:border-cyan-500/25 text-slate-900 dark:text-slate-100 shadow-2xl dark:shadow-[0_0_50px_rgba(6,182,212,0.14)] focus:outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 h-16 border-b border-slate-200/90 dark:border-cyan-500/20 shrink-0">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal
              className="h-4 w-4 text-cyan-700 dark:text-cyan-400"
              aria-hidden="true"
            />
            <h2 className="font-display text-base font-semibold tracking-tight">
              Voice &amp; Assistant Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-cyan-200 hover:bg-slate-100 dark:hover:bg-cyan-500/10 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Controls */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-7">
          {/* Assistant Mode */}
          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Response Mode
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Keep live AI mode separate from local preview testing.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100/90 dark:bg-[#0B152C] p-1 border border-slate-200 dark:border-cyan-500/20">
              <button
                type="button"
                onClick={() => onChangeAppMode('ai')}
                className={`rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                  appMode === 'ai'
                    ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs dark:ring-1 dark:ring-cyan-400/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                AI Mode (Gemini)
              </button>
              <button
                type="button"
                onClick={() => onChangeAppMode('demo')}
                className={`rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                  appMode === 'demo'
                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 ring-1 ring-amber-500/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Demo Mode (Preview)
              </button>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {appMode === 'ai' ? (
                serverHealth.checked && !serverHealth.aiConfigured ? (
                  <span className="text-amber-700 dark:text-amber-400">
                    Server AI key is not currently set. Requests in AI Mode will
                    report an error until configured, or use Demo Mode for local
                    preview.
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2
                      className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      Connected via secure server-side Gemini integration.
                    </span>
                  </span>
                )
              ) : (
                <span className="text-amber-700 dark:text-amber-400">
                  Demo Mode returns clearly labeled scripted preview replies so
                  you can test speech recognition and synthesis locally.
                </span>
              )}
            </div>
          </section>

          <hr className="border-slate-200/90 dark:border-cyan-500/15" />

          {/* Gemini Live Real-Time Voice */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Gemini Live Conversation
                </h3>
              </div>
              {liveVoicesApiVerified && (
                <span className="text-[11px] font-medium text-emerald-700 dark:text-cyan-300">
                  API Verified
                </span>
              )}
            </div>

            <div
              className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100/90 dark:bg-[#0B152C] p-1 border border-slate-200 dark:border-cyan-500/20"
              role="group"
              aria-label="Voice conversation mode"
            >
              <button
                type="button"
                onClick={() => onChangeVoiceInteractionMode('standard')}
                className={`rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                  voiceInteractionMode === 'standard'
                    ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs dark:ring-1 dark:ring-cyan-400/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Standard Voice
              </button>
              <button
                type="button"
                onClick={() => onChangeVoiceInteractionMode('live')}
                className={`rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                  voiceInteractionMode === 'live'
                    ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs dark:ring-1 dark:ring-cyan-400/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Gemini Live
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edith-live-voice-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Gemini Live Voice ({serverHealth.liveModel ?? 'gemini-4-live'})
              </label>
              <select
                id="edith-live-voice-select"
                value={settings.liveVoice}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    liveVoice: e.target.value,
                  })
                }
                className="w-full rounded-xl border border-slate-200 dark:border-cyan-500/25 bg-slate-50 dark:bg-[#0B152C] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              >
                {liveVoices.map((voice) => (
                  <option
                    key={voice.id}
                    value={voice.id}
                    className="bg-white dark:bg-[#081022]"
                  >
                    {voice.label}
                    {voice.verified ? ' · Verified' : ''} — {voice.description}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Supports real-time hands-free conversation in English and Roman Urdu with instant barge-in interruption. Neural TTS remains active in Standard Voice mode.
              </p>
            </div>
          </section>

          <hr className="border-slate-200/90 dark:border-cyan-500/15" />

          {/* Language & Speech Recognition */}
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Mic className="h-4 w-4 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Speech Recognition &amp; Language
              </h3>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edith-language-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Active Language
              </label>
              <select
                id="edith-language-select"
                value={settings.language}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    language: e.target.value,
                    voiceURI: '',
                  })
                }
                className="w-full rounded-xl border border-slate-200 dark:border-cyan-500/25 bg-slate-50 dark:bg-[#0B152C] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code} className="bg-white dark:bg-[#081022]">
                    {lang.label} — {lang.nativeLabel}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Auto-send voice transcript
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Send immediately when speech recognition finishes, or turn off
                  to edit text first.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoSendVoice}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    autoSendVoice: e.target.checked,
                  })
                }
                className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-cyan-500/40 accent-cyan-600 focus:ring-cyan-500"
              />
            </label>

            <div className="flex items-center justify-between text-xs pt-1 text-slate-500 dark:text-slate-400">
              <span>Microphone Permission</span>
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {isRecognitionSupported
                  ? permissionLabelMap[permissionState]
                  : 'Browser API unsupported'}
              </span>
            </div>
          </section>

          <hr className="border-slate-200/90 dark:border-cyan-500/15" />

          {/* Speech Synthesis */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Volume2
                  className="h-4 w-4 text-cyan-700 dark:text-cyan-400"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Text-to-Speech Playback
                </h3>
              </div>
              {isSynthesisSupported && (
                <button
                  type="button"
                  onClick={onTestVoice}
                  className="text-xs font-medium text-cyan-700 dark:text-cyan-400 hover:underline whitespace-nowrap"
                >
                  Test Voice
                </button>
              )}
            </div>

            {!isSynthesisSupported ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Speech synthesis is not supported in this browser.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Voice Engine
                  </div>
                  <div
                    className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100/90 dark:bg-[#0B152C] p-1 border border-slate-200 dark:border-cyan-500/20"
                    role="group"
                    aria-label="Text-to-speech engine"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, ttsEngine: 'neural' })
                      }
                      className={`rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                        settings.ttsEngine === 'neural'
                          ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs dark:ring-1 dark:ring-cyan-400/35'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Neural Voice
                    </button>
                    <button
                      type="button"
                      disabled={!isBrowserSynthesisSupported}
                      onClick={() =>
                        onUpdateSettings({ ...settings, ttsEngine: 'browser' })
                      }
                      className={`rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed ${
                        settings.ttsEngine === 'browser'
                          ? 'bg-white dark:bg-cyan-500/15 text-slate-900 dark:text-cyan-200 shadow-xs dark:ring-1 dark:ring-cyan-400/35'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Browser Voice
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {settings.ttsEngine === 'neural'
                      ? serverHealth.checked && !serverHealth.aiConfigured
                        ? 'Server AI key unavailable right now; browser voice fallback will be used automatically.'
                        : 'EDITH Neural Voice runs server-side and automatically falls back to browser speech if unavailable.'
                      : 'Uses built-in browser speech synthesis offline without server requests.'}
                  </p>
                </div>

                <label className="flex items-start justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                      Auto-speak replies
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Automatically read each new EDITH response aloud.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoSpeak}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        autoSpeak: e.target.checked,
                      })
                    }
                    className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-cyan-500/40 accent-cyan-600 focus:ring-cyan-500"
                  />
                </label>

                {settings.ttsEngine === 'neural' ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="edith-neural-voice-select"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      EDITH Neural Voice Identity
                    </label>
                    <select
                      id="edith-neural-voice-select"
                      value={settings.neuralVoice}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          neuralVoice: e.target.value as NeuralVoiceId,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 dark:border-cyan-500/25 bg-slate-50 dark:bg-[#0B152C] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                    >
                      {NEURAL_VOICE_PROFILES.map((profile) => (
                        <option
                          key={profile.id}
                          value={profile.id}
                          className="bg-white dark:bg-[#081022]"
                        >
                          {profile.label} — {profile.description}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="edith-voice-select"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Browser Voice ({sortedVoices.length} available)
                    </label>
                    <select
                      id="edith-voice-select"
                      value={settings.voiceURI}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          voiceURI: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 dark:border-cyan-500/25 bg-slate-50 dark:bg-[#0B152C] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                    >
                      <option value="" className="bg-white dark:bg-[#081022]">
                        System Default ({settings.language})
                      </option>
                      {sortedVoices.map((voice) => (
                        <option
                          key={voice.voiceURI}
                          value={voice.voiceURI}
                          className="bg-white dark:bg-[#081022]"
                        >
                          {voice.name} ({voice.lang})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="edith-rate-range"
                      className="font-medium text-slate-700 dark:text-slate-300"
                    >
                      Playback Speed
                    </label>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-cyan-300/80">
                      {settings.rate.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    id="edith-rate-range"
                    type="range"
                    min="0.7"
                    max="1.6"
                    step="0.05"
                    value={settings.rate}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        rate: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-cyan-500"
                  />
                </div>

                {settings.ttsEngine === 'browser' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="edith-pitch-range"
                        className="font-medium text-slate-700 dark:text-slate-300"
                      >
                        Browser Voice Pitch
                      </label>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-cyan-300/80">
                        {settings.pitch.toFixed(2)}
                      </span>
                    </div>
                    <input
                      id="edith-pitch-range"
                      type="range"
                      min="0.75"
                      max="1.25"
                      step="0.05"
                      value={settings.pitch}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          pitch: parseFloat(e.target.value),
                        })
                      }
                      className="w-full accent-cyan-500"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onUpdateSettings(DEFAULT_VOICE_SETTINGS)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-cyan-700 dark:text-slate-400 dark:hover:text-cyan-300 transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset voice defaults</span>
                </button>
              </>
            )}
          </section>

          <hr className="border-slate-200/90 dark:border-cyan-500/15" />

          {/* Privacy & Data Controls */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Privacy &amp; Data Controls
              </h3>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <li>Microphone runs only while you actively click Speak.</li>
              <li>No audio recordings are stored or uploaded to servers.</li>
              <li>AI requests use server-side credentials only.</li>
            </ul>
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  onClearConversation();
                  onClose();
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-cyan-500/25 bg-slate-50/70 dark:bg-[#0B152C]/80 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#101E3D] transition-colors min-h-[40px]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear Current Conversation</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteAllHistory();
                  onClose();
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/60 dark:bg-rose-950/35 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors min-h-[40px]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete All Conversation History</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
