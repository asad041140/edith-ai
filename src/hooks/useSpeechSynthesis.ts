import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppError, TtsEngine } from '../types/assistant';
import {
  createUnifiedSpeechPlaybackController,
  type AudioPlaybackHandlers,
  type NeuralAudioPlayer,
  type NeuralSpeechFetchParams,
  type UnifiedSpeakOptions,
} from '../utils/neuralSpeechPlayback';
import { buildApiUrl } from '../utils/apiUrl';
import type { SpeechBackend } from '../utils/speechPlayback';

export type SpeakOptions = UnifiedSpeakOptions;

function createHtmlAudioPlayer(): NeuralAudioPlayer {
  let activeAudio: HTMLAudioElement | null = null;
  let activeObjectUrl: string | null = null;

  const cleanupCurrentAudio = () => {
    if (activeAudio) {
      activeAudio.onplaying = null;
      activeAudio.onpause = null;
      activeAudio.onended = null;
      activeAudio.onerror = null;
      try {
        activeAudio.pause();
      } catch {
        // Ignore cleanup pause errors
      }
      activeAudio.removeAttribute('src');
      activeAudio.load();
      activeAudio = null;
    }
    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }
  };

  return {
    playBlob: (blob: Blob, rate: number, handlers: AudioPlaybackHandlers) => {
      cleanupCurrentAudio();

      const objectUrl = URL.createObjectURL(blob);
      const audio = new Audio();
      audio.preload = 'auto';
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;

      activeAudio = audio;
      activeObjectUrl = objectUrl;

      let settled = false;

      audio.onplaying = () => {
        if (activeAudio !== audio) return;
        audio.playbackRate = rate;
        handlers.onPlaying();
      };

      audio.onpause = () => {
        if (activeAudio !== audio || audio.ended || settled) return;
        handlers.onPause();
      };

      audio.onended = () => {
        if (activeAudio !== audio) return;
        settled = true;
        cleanupCurrentAudio();
        handlers.onEnded();
      };

      audio.onerror = () => {
        if (activeAudio !== audio || settled) return;
        settled = true;
        cleanupCurrentAudio();
        handlers.onError('Browser audio playback failed. Switched to browser voice.');
      };

      audio.src = objectUrl;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err: unknown) => {
          if (activeAudio !== audio || settled) return;
          settled = true;
          cleanupCurrentAudio();
          const errName =
            err && typeof err === 'object' && 'name' in err
              ? String((err as { name?: unknown }).name)
              : '';
          const reason =
            errName === 'NotAllowedError'
              ? 'Audio autoplay was blocked by the browser. Switched to browser voice.'
              : 'Unable to start neural audio playback. Switched to browser voice.';
          handlers.onError(reason);
        });
      }
    },
    pause: () => {
      if (activeAudio && !activeAudio.paused) {
        activeAudio.pause();
      }
    },
    resume: () => {
      if (activeAudio && activeAudio.paused) {
        const rate = activeAudio.defaultPlaybackRate || activeAudio.playbackRate || 1;
        activeAudio.playbackRate = rate;
        void activeAudio.play().catch(() => {
          // Handled via audio.onerror if playback fails
        });
      }
    },
    stop: () => {
      cleanupCurrentAudio();
    },
  };
}

async function fetchNeuralTtsBlob({
  text,
  voiceName,
  language,
  signal,
}: NeuralSpeechFetchParams): Promise<Blob> {
  const response = await fetch(buildApiUrl('/api/tts'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      text,
      voiceName,
      language,
    }),
  });

  if (!response.ok) {
    const errBody = (await response.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
    };
    throw new Error(
      errBody.error ||
        `Neural voice unavailable (HTTP ${response.status}). Using browser voice fallback.`
    );
  }

  return await response.blob();
}

export function useSpeechSynthesis() {
  const isBrowserSpeechSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  const isNeuralAudioSupported =
    typeof window !== 'undefined' &&
    typeof Audio !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function';

  const isSupported = isNeuralAudioSupported || isBrowserSpeechSupported;

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [activeEngine, setActiveEngine] = useState<TtsEngine | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  const controllerRef = useRef<ReturnType<
    typeof createUnifiedSpeechPlaybackController
  > | null>(null);

  useEffect(() => {
    if (!isSupported) return;

    const browserBackend: SpeechBackend | null = isBrowserSpeechSupported
      ? {
          getVoices: () => window.speechSynthesis.getVoices(),
          speakChunk: (text, params, handlers) => {
            const utterance = new SpeechSynthesisUtterance(text);
            utterance.lang = params.lang;
            utterance.rate = params.rate;
            utterance.pitch = params.pitch;
            if (params.voice) {
              utterance.voice = params.voice;
            }
            utterance.onend = () => handlers.onEnd();
            utterance.onpause = () => handlers.onPause();
            utterance.onresume = () => handlers.onResume();
            utterance.onerror = (ev) => handlers.onError(ev.error);
            window.speechSynthesis.speak(utterance);
          },
          cancel: () => {
            window.speechSynthesis.cancel();
          },
          pause: () => {
            window.speechSynthesis.pause();
          },
          resume: () => {
            window.speechSynthesis.resume();
          },
        }
      : null;

    const audioPlayer = isNeuralAudioSupported ? createHtmlAudioPlayer() : null;

    const controller = createUnifiedSpeechPlaybackController({
      fetchNeuralAudio: fetchNeuralTtsBlob,
      audioPlayer,
      browserBackend,
      onStateChange: (snapshot) => {
        setIsLoading(snapshot.isLoading);
        setIsSpeaking(snapshot.isSpeaking);
        setIsPaused(snapshot.isPaused);
        setActiveMessageId(snapshot.activeMessageId);
        setActiveEngine(snapshot.activeEngine);
        setFallbackNotice(snapshot.fallbackNotice);
        setError(snapshot.error);
      },
    });
    controllerRef.current = controller;

    const loadVoices = () => {
      if (!isBrowserSpeechSupported) return;
      const available = window.speechSynthesis.getVoices();
      setVoices(available);
    };

    if (isBrowserSpeechSupported) {
      loadVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    return () => {
      if (isBrowserSpeechSupported) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
        window.speechSynthesis.onvoiceschanged = null;
      }
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [isBrowserSpeechSupported, isNeuralAudioSupported, isSupported]);

  const stop = useCallback(() => {
    if (!isSupported) return;
    controllerRef.current?.stop();
  }, [isSupported]);

  const pause = useCallback(() => {
    if (!isSupported) return;
    controllerRef.current?.pause();
  }, [isSupported]);

  const resume = useCallback(() => {
    if (!isSupported) return;
    controllerRef.current?.resume();
  }, [isSupported]);

  const speak = useCallback(
    (messageId: string, rawText: string, options: SpeakOptions) => {
      setError(null);
      if (!isSupported) {
        setError({
          code: 'TTS_UNSUPPORTED',
          title: 'Speech synthesis unavailable',
          message: 'Your browser does not support text-to-speech playback.',
          recoverable: false,
        });
        return;
      }
      controllerRef.current?.speak(messageId, rawText, options);
    },
    [isSupported]
  );

  const clearError = useCallback(() => {
    controllerRef.current?.clearError();
    setError(null);
  }, []);

  const clearFallbackNotice = useCallback(() => {
    controllerRef.current?.clearFallbackNotice();
    setFallbackNotice(null);
  }, []);

  const clearCache = useCallback(() => {
    controllerRef.current?.clearCache();
  }, []);

  return {
    isSupported,
    isBrowserSpeechSupported,
    isNeuralAudioSupported,
    voices,
    isLoading,
    isSpeaking,
    isPaused,
    activeMessageId,
    activeEngine,
    fallbackNotice,
    error,
    clearError,
    clearFallbackNotice,
    clearCache,
    speak,
    pause,
    resume,
    stop,
  };
}
