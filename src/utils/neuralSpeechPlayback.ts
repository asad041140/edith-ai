import type { AppError, NeuralVoiceId, TtsEngine } from '../types/assistant';
import type { SpeechBackend } from './speechPlayback.ts';
import { splitTextForSpeech, stripMarkdownForSpeech } from './speechText.ts';

export interface UnifiedSpeechStateSnapshot {
  isLoading: boolean;
  isSpeaking: boolean;
  isPaused: boolean;
  activeMessageId: string | null;
  activeEngine: TtsEngine | null;
  fallbackNotice: string | null;
  error: AppError | null;
}

export interface UnifiedSpeakOptions {
  language: string;
  voiceURI: string;
  rate: number;
  pitch: number;
  ttsEngine: TtsEngine;
  neuralVoice: NeuralVoiceId;
  skipNeural?: boolean;
}

export interface AudioPlaybackHandlers {
  onPlaying: () => void;
  onPause: () => void;
  onResume: () => void;
  onEnded: () => void;
  onError: (reason: string) => void;
}

export interface NeuralAudioPlayer {
  playBlob: (blob: Blob, rate: number, handlers: AudioPlaybackHandlers) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
}

export interface NeuralSpeechFetchParams {
  text: string;
  voiceName: NeuralVoiceId;
  language: string;
  signal: AbortSignal;
}

export interface UnifiedSpeechControllerDeps {
  fetchNeuralAudio: (params: NeuralSpeechFetchParams) => Promise<Blob>;
  audioPlayer: NeuralAudioPlayer | null;
  browserBackend: SpeechBackend | null;
  onStateChange: (snapshot: UnifiedSpeechStateSnapshot) => void;
  maxCacheEntries?: number;
}

const DEFAULT_MAX_CACHE_ENTRIES = 12;

export function createUnifiedSpeechPlaybackController(
  deps: UnifiedSpeechControllerDeps
) {
  const maxCacheEntries = deps.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
  const audioCache = new Map<string, Blob>();

  let sessionId = 0;
  let activeAbortController: AbortController | null = null;
  let state: UnifiedSpeechStateSnapshot = {
    isLoading: false,
    isSpeaking: false,
    isPaused: false,
    activeMessageId: null,
    activeEngine: null,
    fallbackNotice: null,
    error: null,
  };

  const emit = (next: Partial<UnifiedSpeechStateSnapshot>) => {
    state = { ...state, ...next };
    deps.onStateChange(state);
  };

  const isActiveSession = (targetSessionId: number, messageId: string) =>
    sessionId === targetSessionId && state.activeMessageId === messageId;

  const abortActiveFetch = () => {
    if (activeAbortController) {
      activeAbortController.abort('USER_CANCELLED');
      activeAbortController = null;
    }
  };

  const getCachedAudio = (key: string): Blob | null => {
    const found = audioCache.get(key);
    if (!found) return null;
    // Refresh LRU order
    audioCache.delete(key);
    audioCache.set(key, found);
    return found;
  };

  const setCachedAudio = (key: string, blob: Blob) => {
    if (maxCacheEntries <= 0) return;
    if (audioCache.has(key)) {
      audioCache.delete(key);
    } else if (audioCache.size >= maxCacheEntries) {
      const oldestKey = audioCache.keys().next().value;
      if (oldestKey !== undefined) {
        audioCache.delete(oldestKey);
      }
    }
    audioCache.set(key, blob);
  };

  const clearCache = () => {
    audioCache.clear();
  };

  const stop = () => {
    sessionId += 1;
    abortActiveFetch();
    deps.audioPlayer?.stop();
    deps.browserBackend?.cancel();
    emit({
      isLoading: false,
      isSpeaking: false,
      isPaused: false,
      activeMessageId: null,
      activeEngine: null,
    });
  };

  const pause = () => {
    if (!state.isSpeaking || state.isPaused || state.isLoading) return;
    if (state.activeEngine === 'neural') {
      deps.audioPlayer?.pause();
    } else if (state.activeEngine === 'browser') {
      deps.browserBackend?.pause();
    }
    emit({ isPaused: true });
  };

  const resume = () => {
    if (!state.isSpeaking || !state.isPaused) return;
    if (state.activeEngine === 'neural') {
      deps.audioPlayer?.resume();
    } else if (state.activeEngine === 'browser') {
      deps.browserBackend?.resume();
    }
    emit({ isPaused: false });
  };

  const clearError = () => {
    if (state.error !== null) {
      emit({ error: null });
    }
  };

  const clearFallbackNotice = () => {
    if (state.fallbackNotice !== null) {
      emit({ fallbackNotice: null });
    }
  };

  const startBrowserPlayback = (
    targetSessionId: number,
    messageId: string,
    cleanedText: string,
    options: UnifiedSpeakOptions,
    fallbackNotice: string | null
  ) => {
    const browserBackend = deps.browserBackend;
    if (!browserBackend) {
      if (isActiveSession(targetSessionId, messageId)) {
        sessionId += 1;
        emit({
          isLoading: false,
          isSpeaking: false,
          isPaused: false,
          activeMessageId: null,
          activeEngine: null,
          fallbackNotice: null,
          error: {
            code: 'TTS_UNSUPPORTED',
            title: 'Speech playback unavailable',
            message: 'Text-to-speech playback is not supported in this browser.',
            recoverable: false,
          },
        });
      }
      return;
    }

    const chunks = splitTextForSpeech(cleanedText, 220);
    if (chunks.length === 0) {
      if (isActiveSession(targetSessionId, messageId)) {
        sessionId += 1;
        emit({
          isLoading: false,
          isSpeaking: false,
          isPaused: false,
          activeMessageId: null,
          activeEngine: null,
        });
      }
      return;
    }

    const currentVoices = browserBackend.getVoices();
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
      fallbackNotice,
      activeMessageId: messageId,
      activeEngine: 'browser',
      isLoading: false,
      isSpeaking: true,
      isPaused: false,
    });

    const speakChunkAtIndex = (index: number) => {
      if (!isActiveSession(targetSessionId, messageId)) {
        return;
      }
      if (index >= chunks.length) {
        sessionId += 1;
        emit({
          isLoading: false,
          isSpeaking: false,
          isPaused: false,
          activeMessageId: null,
          activeEngine: null,
        });
        return;
      }

      browserBackend.speakChunk(
        chunks[index],
        {
          lang: options.language,
          rate: Math.min(2, Math.max(0.5, options.rate)),
          pitch: Math.min(2, Math.max(0.5, options.pitch)),
          voice: selectedVoice,
        },
        {
          onEnd: () => {
            if (!isActiveSession(targetSessionId, messageId)) {
              return;
            }
            speakChunkAtIndex(index + 1);
          },
          onPause: () => {
            if (isActiveSession(targetSessionId, messageId)) {
              emit({ isPaused: true });
            }
          },
          onResume: () => {
            if (isActiveSession(targetSessionId, messageId)) {
              emit({ isPaused: false });
            }
          },
          onError: (errorCode: string) => {
            if (!isActiveSession(targetSessionId, messageId)) {
              return;
            }
            sessionId += 1;
            if (errorCode === 'interrupted' || errorCode === 'canceled') {
              emit({
                isLoading: false,
                isSpeaking: false,
                isPaused: false,
                activeMessageId: null,
                activeEngine: null,
              });
              return;
            }
            emit({
              isLoading: false,
              isSpeaking: false,
              isPaused: false,
              activeMessageId: null,
              activeEngine: null,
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

  const speak = (
    messageId: string,
    rawText: string,
    options: UnifiedSpeakOptions
  ) => {
    const cleaned = stripMarkdownForSpeech(rawText);
    if (!cleaned) {
      clearError();
      return;
    }

    sessionId += 1;
    const currentSessionId = sessionId;
    abortActiveFetch();
    deps.audioPlayer?.stop();
    deps.browserBackend?.cancel();

    // Direct Browser Voice or pre-detected neural unavailability
    if (options.ttsEngine === 'browser' || options.skipNeural || !deps.audioPlayer) {
      const notice =
        options.ttsEngine === 'neural' && options.skipNeural
          ? 'Neural voice requires a server AI key. Using browser voice fallback.'
          : null;
      emit({
        error: null,
        fallbackNotice: notice,
        activeMessageId: messageId,
        activeEngine: 'browser',
        isLoading: false,
        isSpeaking: false,
        isPaused: false,
      });
      startBrowserPlayback(currentSessionId, messageId, cleaned, options, notice);
      return;
    }

    const neuralSegments = splitTextForSpeech(cleaned, 700);
    if (neuralSegments.length === 0) {
      clearError();
      return;
    }

    const sessionAbort = new AbortController();
    activeAbortController = sessionAbort;

    emit({
      error: null,
      fallbackNotice: null,
      activeMessageId: messageId,
      activeEngine: 'neural',
      isLoading: true,
      isSpeaking: false,
      isPaused: false,
    });

    const fetchSegment = async (segmentText: string): Promise<Blob> => {
      const cacheKey = `${options.neuralVoice}:${options.language}:${segmentText}`;
      const cached = getCachedAudio(cacheKey);
      if (cached) {
        return cached;
      }

      const blob = await deps.fetchNeuralAudio({
        text: segmentText,
        voiceName: options.neuralVoice,
        language: options.language,
        signal: sessionAbort.signal,
      });

      if (blob.size === 0) {
        throw new Error('Neural voice audio response was empty.');
      }

      setCachedAudio(cacheKey, blob);
      return blob;
    };

    const handleNeuralFailure = (failedIndex: number, reason: string) => {
      if (!isActiveSession(currentSessionId, messageId) || sessionAbort.signal.aborted) {
        return;
      }

      if (activeAbortController === sessionAbort) {
        sessionAbort.abort('FALLBACK_TRIGGERED');
        activeAbortController = null;
      }
      deps.audioPlayer?.stop();

      const remainingText = neuralSegments.slice(failedIndex).join(' ').trim();
      if (deps.browserBackend && remainingText) {
        startBrowserPlayback(
          currentSessionId,
          messageId,
          remainingText,
          options,
          reason || 'Neural voice unavailable right now. Switched to browser voice.'
        );
        return;
      }

      sessionId += 1;
      emit({
        isLoading: false,
        isSpeaking: false,
        isPaused: false,
        activeMessageId: null,
        activeEngine: null,
        error: {
          code: 'TTS_PLAYBACK_ERROR',
          title: 'Neural voice playback failed',
          message:
            reason ||
            'Unable to play neural speech audio and browser fallback is unavailable.',
          recoverable: true,
        },
      });
    };

    const playSegmentAtIndex = async (index: number) => {
      if (!isActiveSession(currentSessionId, messageId) || sessionAbort.signal.aborted) {
        return;
      }

      if (index >= neuralSegments.length) {
        if (activeAbortController === sessionAbort) {
          activeAbortController = null;
        }
        sessionId += 1;
        emit({
          isLoading: false,
          isSpeaking: false,
          isPaused: false,
          activeMessageId: null,
          activeEngine: null,
        });
        return;
      }

      const cacheKey = `${options.neuralVoice}:${options.language}:${neuralSegments[index]}`;
      if (!getCachedAudio(cacheKey)) {
        emit({ isLoading: true, isSpeaking: false, isPaused: false });
      }

      let audioBlob: Blob;
      try {
        audioBlob = await fetchSegment(neuralSegments[index]);
      } catch (err) {
        if (!isActiveSession(currentSessionId, messageId) || sessionAbort.signal.aborted) {
          return;
        }
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Neural voice request failed. Switched to browser voice.';
        handleNeuralFailure(index, message);
        return;
      }

      if (!isActiveSession(currentSessionId, messageId) || sessionAbort.signal.aborted) {
        return;
      }

      // Prefetch next segment seamlessly in the background while current plays
      if (index + 1 < neuralSegments.length) {
        void fetchSegment(neuralSegments[index + 1]).catch(() => {
          // Handled when segment index + 1 is actually reached
        });
      }

      const clampedRate = Math.min(2, Math.max(0.5, options.rate));
      deps.audioPlayer?.playBlob(audioBlob, clampedRate, {
        onPlaying: () => {
          if (!isActiveSession(currentSessionId, messageId)) return;
          emit({
            isLoading: false,
            isSpeaking: true,
            isPaused: false,
            activeEngine: 'neural',
          });
        },
        onPause: () => {
          if (!isActiveSession(currentSessionId, messageId)) return;
          emit({ isPaused: true });
        },
        onResume: () => {
          if (!isActiveSession(currentSessionId, messageId)) return;
          emit({ isPaused: false });
        },
        onEnded: () => {
          if (!isActiveSession(currentSessionId, messageId)) return;
          void playSegmentAtIndex(index + 1);
        },
        onError: (reason) => {
          handleNeuralFailure(index, reason);
        },
      });
    };

    void playSegmentAtIndex(0);
  };

  const dispose = () => {
    sessionId += 1;
    abortActiveFetch();
    deps.audioPlayer?.stop();
    deps.browserBackend?.cancel();
    clearCache();
  };

  return {
    getState: () => state,
    speak,
    pause,
    resume,
    stop,
    clearError,
    clearFallbackNotice,
    clearCache,
    dispose,
  };
}
