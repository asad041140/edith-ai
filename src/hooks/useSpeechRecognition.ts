import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppError, MicPermissionState } from '../types/assistant';
import {
  appendSpeechFinalChunk,
  beginSpeechSession,
  consumeSpeechFinalResult,
  createInitialSpeechSessionState,
  markSpeechAborted,
  markSpeechUserStopped,
  type SpeechSessionState,
} from '../utils/speechLifecycle';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: ((ev: Event) => void) | null;
  onend: ((ev: Event) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as WindowWithSpeech;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

interface UseSpeechRecognitionOptions {
  language: string;
  conversationId: string;
  onFinalTranscript: (transcript: string, conversationId: string) => void;
}

export function useSpeechRecognition({
  language,
  conversationId,
  onFinalTranscript,
}: UseSpeechRecognitionOptions) {
  const RecognitionCtor = getSpeechRecognitionConstructor();
  const isSupported = Boolean(RecognitionCtor);

  const [isListening, setIsListening] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [permissionState, setPermissionState] = useState<MicPermissionState>(
    isSupported ? 'unknown' : 'unsupported'
  );
  const [error, setError] = useState<AppError | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const onFinalRef = useRef(onFinalTranscript);
  const activeConversationIdRef = useRef(conversationId);
  const sessionRef = useRef<SpeechSessionState>(createInitialSpeechSessionState());

  useEffect(() => {
    onFinalRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  useEffect(() => {
    activeConversationIdRef.current = conversationId;
  }, [conversationId]);

  // Query browser microphone permission state if Permissions API is available
  useEffect(() => {
    if (!isSupported) {
      setPermissionState('unsupported');
      return;
    }

    let cancelled = false;
    let permStatus: PermissionStatus | null = null;

    async function checkPermission() {
      try {
        if (!navigator.permissions?.query) return;
        permStatus = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (cancelled) return;
        if (permStatus.state === 'granted' || permStatus.state === 'denied' || permStatus.state === 'prompt') {
          setPermissionState(permStatus.state);
        }
        permStatus.onchange = () => {
          if (!permStatus || cancelled) return;
          if (permStatus.state === 'granted' || permStatus.state === 'denied' || permStatus.state === 'prompt') {
            setPermissionState(permStatus.state);
          }
        };
      } catch {
        // Safari/Firefox may not support querying 'microphone' permission
      }
    }

    checkPermission();
    return () => {
      cancelled = true;
      if (permStatus) {
        permStatus.onchange = null;
      }
    };
  }, [isSupported]);

  /**
   * Intentional user stop: keeps any buffered final transcript and emits it on end.
   */
  const stopListening = useCallback(() => {
    sessionRef.current = markSpeechUserStopped(sessionRef.current);
    setIsStarting(false);
    const instance = recognitionRef.current;
    if (instance) {
      try {
        instance.stop();
      } catch {
        // Ignore if already stopped
      }
    }
  }, []);

  /**
   * Cancellation (e.g., switching/clearing conversations): immediately aborts
   * recognition and discards any pending final transcripts.
   */
  const abortListening = useCallback(() => {
    sessionRef.current = markSpeechAborted(sessionRef.current);
    setIsStarting(false);
    setIsListening(false);
    setInterimTranscript('');

    const instance = recognitionRef.current;
    recognitionRef.current = null;
    if (instance) {
      instance.onresult = null;
      instance.onerror = null;
      instance.onend = null;
      try {
        instance.abort();
      } catch {
        // Ignore cleanup errors
      }
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const startListening = useCallback(async () => {
    setError(null);

    if (!RecognitionCtor) {
      setError({
        code: 'SPEECH_UNSUPPORTED',
        title: 'Voice input unavailable in this browser',
        message:
          'Your current browser does not support the Web Speech Recognition API. Use Chrome, Edge, or Safari for voice input, or type your message below.',
        recoverable: false,
      });
      return;
    }

    if (isListening || isStarting) {
      return;
    }

    const nextSession = beginSpeechSession(
      sessionRef.current,
      activeConversationIdRef.current
    );
    sessionRef.current = nextSession;
    const sessionId = nextSession.sessionId;

    setIsStarting(true);
    setInterimTranscript('');

    // Verify hardware availability and permission cleanly, then immediately release stream
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        setPermissionState('granted');
      } catch (mediaErr) {
        if (sessionRef.current.sessionId !== sessionId || sessionRef.current.aborted) {
          return;
        }
        setIsStarting(false);
        setIsListening(false);
        const errName = mediaErr instanceof DOMException ? mediaErr.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setPermissionState('denied');
          setError({
            code: 'MIC_PERMISSION_DENIED',
            title: 'Microphone access denied',
            message:
              'Please allow microphone access in your browser site settings to use voice input, or continue typing below.',
            recoverable: true,
          });
          return;
        }
        if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError' || errName === 'NotReadableError') {
          setError({
            code: 'MIC_UNAVAILABLE',
            title: 'No usable microphone detected',
            message:
              'Connect or enable a microphone and check that no other application is locking the audio device.',
            recoverable: true,
          });
          return;
        }
        setError({
          code: 'MIC_ACCESS_ERROR',
          title: 'Could not access microphone',
          message:
            'Your browser prevented microphone activation. Check your audio permissions or use text input instead.',
          recoverable: true,
        });
        return;
      }
    }

    // Abort check after async permission prompt
    if (sessionRef.current.sessionId !== sessionId || sessionRef.current.aborted) {
      setIsStarting(false);
      return;
    }

    try {
      const recognition = new RecognitionCtor();
      recognition.lang = language;
      // Single-turn listening: stops automatically when the user finishes speaking
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        if (sessionRef.current.sessionId !== sessionId || sessionRef.current.aborted) {
          try {
            recognition.abort();
          } catch {
            // Ignore
          }
          return;
        }
        setIsStarting(false);
        setIsListening(true);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        if (sessionRef.current.sessionId !== sessionId || sessionRef.current.aborted) {
          return;
        }
        let interim = '';
        let finalChunk = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? '';
          if (result.isFinal) {
            finalChunk += text;
          } else {
            interim += text;
          }
        }

        if (finalChunk) {
          sessionRef.current = appendSpeechFinalChunk(sessionRef.current, finalChunk);
        }
        setInterimTranscript(interim.trim());
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (sessionRef.current.sessionId !== sessionId || sessionRef.current.aborted) {
          return;
        }
        setIsStarting(false);
        setIsListening(false);
        setInterimTranscript('');

        switch (event.error) {
          case 'not-allowed':
          case 'service-not-allowed':
            setPermissionState('denied');
            setError({
              code: 'MIC_PERMISSION_DENIED',
              title: 'Microphone permission blocked',
              message:
                'Speech recognition permission was denied. Enable microphone access in your browser settings to speak.',
              recoverable: true,
            });
            break;
          case 'audio-capture':
            setError({
              code: 'MIC_UNAVAILABLE',
              title: 'Microphone unavailable',
              message:
                'No microphone input was captured. Verify your input device is connected and active.',
              recoverable: true,
            });
            break;
          case 'no-speech':
            if (!sessionRef.current.userStopped) {
              setError({
                code: 'NO_SPEECH',
                title: 'No speech detected',
                message:
                  'Nothing was heard before the microphone timed out. Tap Speak and try again.',
                recoverable: true,
              });
            }
            break;
          case 'network':
            setError({
              code: 'SPEECH_NETWORK_ERROR',
              title: 'Speech service network error',
              message:
                'Your browser could not reach its speech recognition service. Check your connection or type your message.',
              recoverable: true,
            });
            break;
          case 'language-not-supported':
            setError({
              code: 'LANGUAGE_UNSUPPORTED',
              title: 'Speech language not supported',
              message: `Your browser speech recognizer does not support ${language}. Choose another language in Voice Settings.`,
              recoverable: true,
            });
            break;
          case 'aborted':
            break;
          default:
            setError({
              code: 'SPEECH_ERROR',
              title: 'Voice recognition interrupted',
              message: `Speech recognition stopped unexpectedly (${event.error}). Please try again.`,
              recoverable: true,
            });
        }
      };

      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
        setIsStarting(false);
        setIsListening(false);
        setInterimTranscript('');

        const { nextState, transcriptToEmit } = consumeSpeechFinalResult(
          sessionRef.current,
          sessionId,
          activeConversationIdRef.current
        );
        sessionRef.current = nextState;

        if (transcriptToEmit && nextState.conversationId) {
          onFinalRef.current(transcriptToEmit, nextState.conversationId);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsStarting(false);
      setIsListening(false);
      setError({
        code: 'SPEECH_START_FAILED',
        title: 'Unable to start voice recognition',
        message: 'Speech recognition could not initialize. Please try again or type your message.',
        recoverable: true,
      });
    }
  }, [RecognitionCtor, isListening, isStarting, language]);

  // Abort recognition cleanly on unmount
  useEffect(() => {
    return () => {
      sessionRef.current = markSpeechAborted(sessionRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    isStarting,
    interimTranscript,
    permissionState,
    error,
    clearError,
    startListening,
    stopListening,
    abortListening,
  };
}
