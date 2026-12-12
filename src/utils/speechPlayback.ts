import type { AppError } from '../types/assistant';
import { splitTextForSpeech, stripMarkdownForSpeech } from './speechText.ts';

export interface SpeechSynthesisStateSnapshot {
  isSpeaking: boolean;
  isPaused: boolean;
  activeMessageId: string | null;
  error: AppError | null;
}

export interface SpeechPlaybackOptions {
  language: string;
  voiceURI: string;
  rate: number;
  pitch: number;
}

export interface SpeechUtteranceHandlers {
  onEnd: () => void;
  onPause: () => void;
  onResume: () => void;
  onError: (errorCode: string) => void;
}

export interface SpeechBackend {
  getVoices: () => SpeechSynthesisVoice[];
  speakChunk: (
    text: string,
    params: {
      lang: string;
      rate: number;
      pitch: number;
      voice: SpeechSynthesisVoice | null;
    },
    handlers: SpeechUtteranceHandlers
  ) => void;
  cancel: () => void;
  pause: () => void;
  resume: () => void;
}

export function createSpeechPlaybackController(
  backend: SpeechBackend,
  onStateChange: (snapshot: SpeechSynthesisStateSnapshot) => void
) {
  let sessionId = 0;
  let state: SpeechSynthesisStateSnapshot = {
    isSpeaking: false,
    isPaused: false,
    activeMessageId: null,
    error: null,
  };

  const emit = (next: Partial<SpeechSynthesisStateSnapshot>) => {
    state = { ...state, ...next };
    onStateChange(state);
  };

  const isActiveSession = (targetSessionId: number, messageId: string) =>
    sessionId === targetSessionId && state.activeMessageId === messageId;

  const stop = () => {
    sessionId += 1;
    backend.cancel();
    emit({
      isSpeaking: false,
      isPaused: false,
      activeMessageId: null,
    });
  };

  const pause = () => {
    if (!state.isSpeaking || state.isPaused) return;
    backend.pause();
    emit({ isPaused: true });
  };

  const resume = () => {
    if (!state.isSpeaking || !state.isPaused) return;
    backend.resume();
    emit({ isPaused: false });
  };

  const clearError = () => {
    if (state.error !== null) {
      emit({ error: null });
    }
  };

  const speak = (
    messageId: string,
    rawText: string,
    options: SpeechPlaybackOptions
  ) => {
    const cleaned = stripMarkdownForSpeech(rawText);
    const chunks = splitTextForSpeech(cleaned);
    if (chunks.length === 0) {
      clearError();
      return;
    }

    // Advance session BEFORE cancel so stale callbacks from the previous
    // utterance cannot mutate the newly started playback session.
    sessionId += 1;
    const currentSessionId = sessionId;
    backend.cancel();

    const currentVoices = backend.getVoices();
    let selectedVoice: SpeechSynthesisVoice | null = null;
    if (options.voiceURI) {
      selectedVoice =
        currentVoices.find((v) => v.voiceURI === options.voiceURI) ?? null;
    } else {
      const langPrefix = options.language.split('-')[0].toLowerCase();
      selectedVoice =
        currentVoices.find(
          (v) => v.lang.toLowerCase() === options.language.toLowerCase()
        ) ??
        currentVoices.find((v) =>
          v.lang.toLowerCase().startsWith(langPrefix)
        ) ??
        null;
    }

    emit({
      error: null,
      activeMessageId: messageId,
      isSpeaking: true,
      isPaused: false,
    });

    const speakChunkAtIndex = (index: number) => {
      if (!isActiveSession(currentSessionId, messageId)) {
        return;
      }

      if (index >= chunks.length) {
        sessionId += 1;
        emit({
          activeMessageId: null,
          isSpeaking: false,
          isPaused: false,
        });
        return;
      }

      backend.speakChunk(
        chunks[index],
        {
          lang: options.language,
          rate: Math.min(2, Math.max(0.5, options.rate)),
          pitch: Math.min(2, Math.max(0.5, options.pitch)),
          voice: selectedVoice,
        },
        {
          onEnd: () => {
            if (!isActiveSession(currentSessionId, messageId)) {
              return;
            }
            speakChunkAtIndex(index + 1);
          },
          onPause: () => {
            if (isActiveSession(currentSessionId, messageId)) {
              emit({ isPaused: true });
            }
          },
          onResume: () => {
            if (isActiveSession(currentSessionId, messageId)) {
              emit({ isPaused: false });
            }
          },
          onError: (errorCode: string) => {
            // Ignore stale callbacks from stopped or superseded playback sessions
            if (!isActiveSession(currentSessionId, messageId)) {
              return;
            }

            // End this session so trailing callbacks cannot fire
            sessionId += 1;

            // External interruption/cancellation must clear speaking state
            // rather than leaving the UI stuck or showing a spurious failure.
            if (errorCode === 'interrupted' || errorCode === 'canceled') {
              emit({
                activeMessageId: null,
                isSpeaking: false,
                isPaused: false,
              });
              return;
            }

            emit({
              activeMessageId: null,
              isSpeaking: false,
              isPaused: false,
              error: {
                code: 'TTS_PLAYBACK_ERROR',
                title: 'Speech playback error',
                message:
                  'Unable to play voice audio in your browser. Check your output audio settings.',
                recoverable: true,
              },
            });
          },
        }
      );
    };

    speakChunkAtIndex(0);
  };

  const dispose = () => {
    sessionId += 1;
    backend.cancel();
  };

  return {
    getState: () => state,
    speak,
    pause,
    resume,
    stop,
    clearError,
    dispose,
  };
}
