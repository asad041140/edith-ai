import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_LIVE_VOICE, LIVE_VOICE_PROFILES } from '../constants/languages';
import type {
  AppError,
  ChatMessage,
  LiveConnectionState,
  LiveVoiceProfile,
  MicPermissionState,
} from '../types/assistant';
import { buildApiUrl, buildWebSocketUrl } from '../utils/apiUrl';
import {
  calculateRmsLevel,
  createPcmPlaybackQueue,
  downsampleTo16kHzPcm16,
  encodePcm16ToBase64,
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  type PcmPlaybackQueue,
} from '../utils/liveAudio';
import {
  beginLiveLifecycleSession,
  createInitialLiveLifecycleState,
  invalidateLiveLifecycleSession,
  isLiveSessionValid,
  shouldAttemptLiveReconnect,
  type LiveSessionLifecycleState,
} from '../utils/liveSessionLifecycle';

interface UseGeminiLiveOptions {
  conversationId: string;
  language: string;
  voiceName: string;
  history: ChatMessage[];
  onCommitTranscriptMessage: (params: {
    role: 'user' | 'assistant';
    content: string;
    conversationId: string;
  }) => void;
}

interface ServerLiveEvent {
  type?: string;
  data?: string;
  mimeType?: string;
  text?: string;
  code?: string | number;
  message?: string;
  reason?: string;
  recoverable?: boolean;
  timeLeft?: string | null;
  model?: string;
  voiceName?: string;
}

function getWebSocketUrl(ticket: string): string {
  return buildWebSocketUrl(`/api/live?ticket=${encodeURIComponent(ticket)}`);
}

export function useGeminiLive({
  conversationId,
  language,
  voiceName,
  history,
  onCommitTranscriptMessage,
}: UseGeminiLiveOptions) {
  const isSupported =
    typeof window !== 'undefined' &&
    typeof WebSocket !== 'undefined' &&
    typeof AudioContext !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const [connectionState, setConnectionState] =
    useState<LiveConnectionState>('idle');
  const [micPermission, setMicPermission] = useState<MicPermissionState>(
    isSupported ? 'unknown' : 'unsupported'
  );
  const [isMuted, setIsMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [liveInputTranscript, setLiveInputTranscript] = useState('');
  const [liveOutputTranscript, setLiveOutputTranscript] = useState('');
  const [verifiedVoices, setVerifiedVoices] = useState<LiveVoiceProfile[]>(
    LIVE_VOICE_PROFILES
  );
  const [voicesApiVerified, setVoicesApiVerified] = useState(false);
  const [activeVoiceName, setActiveVoiceName] = useState<string>(
    voiceName || DEFAULT_LIVE_VOICE
  );
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  const lifecycleRef = useRef<LiveSessionLifecycleState>(
    createInitialLiveLifecycleState()
  );
  const activeConversationIdRef = useRef<string>(conversationId);
  const isMutedRef = useRef<boolean>(false);
  const onCommitRef = useRef(onCommitTranscriptMessage);
  const latestParamsRef = useRef({
    conversationId,
    language,
    voiceName,
    history,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const inputSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const inputProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const inputGainRef = useRef<GainNode | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const playbackQueueRef = useRef<PcmPlaybackQueue | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const goAwayTimerRef = useRef<number | null>(null);
  const goAwayPendingRef = useRef(false);
  const isSpeakingOutputRef = useRef(false);
  const pendingInputRef = useRef('');
  const committedInputForTurnRef = useRef(false);
  const pendingOutputRef = useRef('');

  useEffect(() => {
    activeConversationIdRef.current = conversationId;
  }, [conversationId]);

  useEffect(() => {
    onCommitRef.current = onCommitTranscriptMessage;
  }, [onCommitTranscriptMessage]);

  useEffect(() => {
    latestParamsRef.current = {
      conversationId,
      language,
      voiceName,
      history,
    };
  }, [conversationId, language, voiceName, history]);

  useEffect(() => {
    isMutedRef.current = isMuted;
    if (isMuted) {
      setMicLevel(0);
    }
  }, [isMuted]);

  // Query microphone permissions on mount
  useEffect(() => {
    if (!isSupported) {
      setMicPermission('unsupported');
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
        if (
          permStatus.state === 'granted' ||
          permStatus.state === 'denied' ||
          permStatus.state === 'prompt'
        ) {
          setMicPermission(permStatus.state);
        }
        permStatus.onchange = () => {
          if (!permStatus || cancelled) return;
          if (
            permStatus.state === 'granted' ||
            permStatus.state === 'denied' ||
            permStatus.state === 'prompt'
          ) {
            setMicPermission(permStatus.state);
          }
        };
      } catch {
        // Permissions API may not support 'microphone' query in some browsers
      }
    }

    void checkPermission();
    return () => {
      cancelled = true;
      if (permStatus) {
        permStatus.onchange = null;
      }
    };
  }, [isSupported]);

  // Fetch verified Live voices from backend catalog
  const refreshVoices = useCallback(async () => {
    try {
      const res = await fetch(buildApiUrl('/api/live/voices'));
      if (!res.ok) return;
      const data = (await res.json()) as {
        voices?: LiveVoiceProfile[];
        apiVerified?: boolean;
      };
      if (Array.isArray(data.voices) && data.voices.length > 0) {
        setVerifiedVoices(data.voices);
        setVoicesApiVerified(Boolean(data.apiVerified));
      }
    } catch {
      // Keep curated defaults cleanly
    }
  }, []);

  useEffect(() => {
    void refreshVoices();
  }, [refreshVoices]);

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (goAwayTimerRef.current !== null) {
      window.clearTimeout(goAwayTimerRef.current);
      goAwayTimerRef.current = null;
    }
  }, []);

  const resetTurnBuffers = useCallback(() => {
    pendingInputRef.current = '';
    committedInputForTurnRef.current = false;
    pendingOutputRef.current = '';
    setLiveInputTranscript('');
    setLiveOutputTranscript('');
  }, []);

  const teardownTransport = useCallback(() => {
    clearTimers();
    goAwayPendingRef.current = false;
    isSpeakingOutputRef.current = false;
    setMicLevel(0);

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        try {
          ws.close(1000, 'Client disconnect');
        } catch {
          // Ignore close errors
        }
      }
    }

    if (playbackQueueRef.current) {
      playbackQueueRef.current.dispose();
      playbackQueueRef.current = null;
    }

    if (inputProcessorRef.current) {
      inputProcessorRef.current.onaudioprocess = null;
      try {
        inputProcessorRef.current.disconnect();
      } catch {
        // Ignore
      }
      inputProcessorRef.current = null;
    }

    if (inputSourceRef.current) {
      try {
        inputSourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      inputSourceRef.current = null;
    }

    if (inputGainRef.current) {
      try {
        inputGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      inputGainRef.current = null;
    }

    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      const ctx = inputAudioCtxRef.current;
      inputAudioCtxRef.current = null;
      void ctx.close().catch(() => undefined);
    }

    if (outputAudioCtxRef.current) {
      const ctx = outputAudioCtxRef.current;
      outputAudioCtxRef.current = null;
      void ctx.close().catch(() => undefined);
    }
  }, [clearTimers]);

  const flushCompletedTurnTranscripts = useCallback(
    (targetSeq: number, boundConversationId: string) => {
      if (
        !isLiveSessionValid(
          lifecycleRef.current,
          targetSeq,
          activeConversationIdRef.current
        )
      ) {
        return;
      }

      const userText = pendingInputRef.current.trim();
      if (userText && !committedInputForTurnRef.current) {
        committedInputForTurnRef.current = true;
        onCommitRef.current({
          role: 'user',
          content: userText,
          conversationId: boundConversationId,
        });
      }

      const assistantText = pendingOutputRef.current.trim();
      if (assistantText) {
        onCommitRef.current({
          role: 'assistant',
          content: assistantText,
          conversationId: boundConversationId,
        });
      }

      resetTurnBuffers();
    },
    [resetTurnBuffers]
  );

  const disconnect = useCallback(() => {
    lifecycleRef.current = invalidateLiveLifecycleSession(
      lifecycleRef.current,
      true
    );
    teardownTransport();
    resetTurnBuffers();
    setIsMuted(false);
    setConnectionState('idle');
  }, [resetTurnBuffers, teardownTransport]);

  const interruptSpeaking = useCallback(() => {
    playbackQueueRef.current?.interrupt();
    isSpeakingOutputRef.current = false;
    setConnectionState((prev) =>
      prev === 'speaking' || prev === 'processing' ? 'listening' : prev
    );
  }, []);

  const startInternal = useCallback(
    async (isReconnectAttempt: boolean) => {
      const params = latestParamsRef.current;
      if (!params.conversationId) {
        return;
      }

      if (!isSupported) {
        setError({
          code: 'LIVE_UNSUPPORTED',
          title: 'Gemini Live unsupported in this browser',
          message:
            'Your browser lacks WebSocket or Web Audio support. Use Standard Voice mode with Neural TTS instead.',
          recoverable: false,
        });
        setFallbackNotice(
          'Gemini Live requires Web Audio & WebSocket support. Neural Voice mode remains available.'
        );
        setConnectionState('error');
        return;
      }

      teardownTransport();
      if (!isReconnectAttempt) {
        setError(null);
        setFallbackNotice(null);
        resetTurnBuffers();
      }

      const { nextState, sessionSeq } = beginLiveLifecycleSession(
        lifecycleRef.current,
        params.conversationId,
        !isReconnectAttempt
      );
      lifecycleRef.current = nextState;
      const boundConversationId = params.conversationId;
      const requestedVoice = params.voiceName || DEFAULT_LIVE_VOICE;

      setConnectionState(isReconnectAttempt ? 'reconnecting' : 'connecting');

      // 1. Acquire microphone explicitly (prevents duplicate mic streams)
      let micStream: MediaStream;
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: LIVE_INPUT_SAMPLE_RATE,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        setMicPermission('granted');
      } catch (mediaErr) {
        if (
          !isLiveSessionValid(
            lifecycleRef.current,
            sessionSeq,
            activeConversationIdRef.current
          )
        ) {
          return;
        }
        const errName = mediaErr instanceof DOMException ? mediaErr.name : '';
        if (
          errName === 'NotAllowedError' ||
          errName === 'PermissionDeniedError'
        ) {
          setMicPermission('denied');
          setError({
            code: 'MIC_PERMISSION_DENIED',
            title: 'Microphone access denied',
            message:
              'Allow microphone access in your browser site settings to use Gemini Live voice conversation.',
            recoverable: true,
          });
        } else {
          setError({
            code: 'MIC_UNAVAILABLE',
            title: 'No usable microphone detected',
            message:
              'Connect or enable a microphone and verify no other app is locking it.',
            recoverable: true,
          });
        }
        setFallbackNotice(
          'Microphone unavailable for Gemini Live. You can type or use Neural Voice playback.'
        );
        setConnectionState('error');
        lifecycleRef.current = invalidateLiveLifecycleSession(
          lifecycleRef.current,
          true
        );
        return;
      }

      if (
        !isLiveSessionValid(
          lifecycleRef.current,
          sessionSeq,
          activeConversationIdRef.current
        )
      ) {
        micStream.getTracks().forEach((t) => t.stop());
        return;
      }

      micStreamRef.current = micStream;

      // 2. Request server-minted single-use WS ticket (never exposes API keys)
      let ticket: string;
      let resolvedVoice = requestedVoice;
      try {
        const recentHistory = params.history.slice(-10).map((m) => ({
          role: m.role,
          content: m.content.slice(0, 800),
        }));
        const ticketRes = await fetch(buildApiUrl('/api/live/ticket'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            conversationId: boundConversationId,
            voiceName: requestedVoice,
            language: params.language,
            history: recentHistory,
          }),
        });
        const ticketBody = (await ticketRes.json().catch(() => ({}))) as {
          ticket?: string;
          voiceName?: string;
          error?: string;
          code?: string;
        };

        if (!ticketRes.ok || !ticketBody.ticket) {
          throw Object.assign(
            new Error(
              ticketBody.error ||
                `Unable to initialize Gemini Live session (HTTP ${ticketRes.status}).`
            ),
            {
              code: ticketBody.code || 'LIVE_TICKET_ERROR',
              recoverable: ticketRes.status !== 503,
            }
          );
        }
        ticket = ticketBody.ticket;
        if (ticketBody.voiceName) {
          resolvedVoice = ticketBody.voiceName;
        }
      } catch (ticketErr) {
        if (
          !isLiveSessionValid(
            lifecycleRef.current,
            sessionSeq,
            activeConversationIdRef.current
          )
        ) {
          teardownTransport();
          return;
        }
        teardownTransport();
        const errCode =
          ticketErr && typeof ticketErr === 'object' && 'code' in ticketErr
            ? String((ticketErr as { code?: unknown }).code)
            : 'LIVE_UNAVAILABLE';
        const message =
          ticketErr instanceof Error
            ? ticketErr.message
            : 'Could not reach the Gemini Live server endpoint.';
        setError({
          code: errCode,
          title: 'Gemini Live unavailable',
          message,
          recoverable: errCode !== 'AI_NOT_CONFIGURED',
        });
        setFallbackNotice(
          'Gemini Live is unavailable right now. Switch to Standard Voice mode for Neural TTS.'
        );
        setConnectionState('error');
        lifecycleRef.current = invalidateLiveLifecycleSession(
          lifecycleRef.current,
          true
        );
        return;
      }

      if (
        !isLiveSessionValid(
          lifecycleRef.current,
          sessionSeq,
          activeConversationIdRef.current
        )
      ) {
        teardownTransport();
        return;
      }

      setActiveVoiceName(resolvedVoice);

      // 3. Prepare 16kHz input and 24kHz output AudioContexts
      try {
        const inputCtx = new AudioContext({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
        const outputCtx = new AudioContext({
          sampleRate: LIVE_OUTPUT_SAMPLE_RATE,
        });
        inputAudioCtxRef.current = inputCtx;
        outputAudioCtxRef.current = outputCtx;

        if (outputCtx.state === 'suspended') {
          void outputCtx.resume().catch(() => undefined);
        }
        if (inputCtx.state === 'suspended') {
          void inputCtx.resume().catch(() => undefined);
        }

        const queue = createPcmPlaybackQueue(outputCtx, (playing) => {
          if (
            !isLiveSessionValid(
              lifecycleRef.current,
              sessionSeq,
              activeConversationIdRef.current
            )
          ) {
            return;
          }
          isSpeakingOutputRef.current = playing;
          setConnectionState((prev) => {
            if (prev === 'idle' || prev === 'error' || prev === 'connecting') {
              return prev;
            }
            if (playing) return 'speaking';
            return goAwayPendingRef.current ? 'reconnecting' : 'listening';
          });
          if (!playing && goAwayPendingRef.current) {
            goAwayPendingRef.current = false;
            if (goAwayTimerRef.current !== null) {
              window.clearTimeout(goAwayTimerRef.current);
              goAwayTimerRef.current = null;
            }
            void startInternal(true);
          }
        });
        playbackQueueRef.current = queue;

        const source = inputCtx.createMediaStreamSource(micStream);
        const processor = inputCtx.createScriptProcessor(2048, 1, 1);
        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;

        inputSourceRef.current = source;
        inputProcessorRef.current = processor;
        inputGainRef.current = silentGain;

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);

        // 4. Open WebSocket to our secure /api/live bridge
        const ws = new WebSocket(getWebSocketUrl(ticket));
        wsRef.current = ws;

        processor.onaudioprocess = (ev: AudioProcessingEvent) => {
          if (
            !isLiveSessionValid(
              lifecycleRef.current,
              sessionSeq,
              activeConversationIdRef.current
            ) ||
            ws.readyState !== WebSocket.OPEN ||
            isMutedRef.current
          ) {
            return;
          }

          const samples = ev.inputBuffer.getChannelData(0);
          const rms = calculateRmsLevel(samples);
          setMicLevel(rms);

          const pcm16 = downsampleTo16kHzPcm16(samples, inputCtx.sampleRate);
          if (pcm16.length === 0) return;

          const base64Audio = encodePcm16ToBase64(pcm16);
          try {
            ws.send(JSON.stringify({ type: 'audio', data: base64Audio }));
          } catch {
            // Ignore transient send errors; onclose will handle reconnect
          }
        };

        ws.onmessage = (event) => {
          if (
            !isLiveSessionValid(
              lifecycleRef.current,
              sessionSeq,
              activeConversationIdRef.current
            )
          ) {
            return;
          }

          let payload: ServerLiveEvent;
          try {
            payload = JSON.parse(String(event.data)) as ServerLiveEvent;
          } catch {
            return;
          }

          switch (payload.type) {
            case 'ready': {
              lifecycleRef.current = {
                ...lifecycleRef.current,
                reconnectAttempts: 0,
              };
              if (payload.voiceName) {
                setActiveVoiceName(payload.voiceName);
              }
              setConnectionState('listening');
              setError(null);
              break;
            }
            case 'audio': {
              if (typeof payload.data === 'string' && payload.data.length > 0) {
                playbackQueueRef.current?.enqueueBase64(
                  payload.data,
                  payload.mimeType
                );
              }
              break;
            }
            case 'interrupted': {
              // Immediate barge-in cancellation of any scheduled/active model audio
              playbackQueueRef.current?.interrupt();
              isSpeakingOutputRef.current = false;
              const partialOut = pendingOutputRef.current.trim();
              if (partialOut) {
                flushCompletedTurnTranscripts(sessionSeq, boundConversationId);
              }
              setConnectionState('listening');
              break;
            }
            case 'input_transcript': {
              if (typeof payload.text === 'string' && payload.text) {
                pendingInputRef.current = `${pendingInputRef.current}${payload.text}`;
                setLiveInputTranscript(pendingInputRef.current.trim());
                if (!isSpeakingOutputRef.current) {
                  setConnectionState('processing');
                }
              }
              break;
            }
            case 'output_transcript': {
              if (typeof payload.text === 'string' && payload.text) {
                const userText = pendingInputRef.current.trim();
                if (userText && !committedInputForTurnRef.current) {
                  committedInputForTurnRef.current = true;
                  onCommitRef.current({
                    role: 'user',
                    content: userText,
                    conversationId: boundConversationId,
                  });
                }
                pendingOutputRef.current = pendingOutputRef.current
                  ? `${pendingOutputRef.current}${payload.text}`
                  : payload.text;
                setLiveOutputTranscript(pendingOutputRef.current.trim());
              }
              break;
            }
            case 'turn_complete': {
              flushCompletedTurnTranscripts(sessionSeq, boundConversationId);
              if (!isSpeakingOutputRef.current) {
                setConnectionState('listening');
              }
              break;
            }
            case 'go_away': {
              goAwayPendingRef.current = true;
              if (!isSpeakingOutputRef.current) {
                goAwayPendingRef.current = false;
                void startInternal(true);
              } else {
                // Safety cap in case playback queue doesn't finish promptly before server drop
                goAwayTimerRef.current = window.setTimeout(() => {
                  if (
                    goAwayPendingRef.current &&
                    isLiveSessionValid(
                      lifecycleRef.current,
                      sessionSeq,
                      activeConversationIdRef.current
                    )
                  ) {
                    goAwayPendingRef.current = false;
                    void startInternal(true);
                  }
                }, 4000);
              }
              break;
            }
            case 'error': {
              const code = String(payload.code || 'LIVE_ERROR');
              const message =
                payload.message ||
                'Gemini Live encountered a session error. Neural Voice mode remains available.';
              const recoverable = Boolean(payload.recoverable);
              setError({
                code,
                title: 'Gemini Live session alert',
                message,
                recoverable,
              });
              if (!recoverable) {
                setFallbackNotice(
                  'Gemini Live is unavailable for this configuration. Switch to Standard Voice mode for Neural TTS.'
                );
                lifecycleRef.current = invalidateLiveLifecycleSession(
                  lifecycleRef.current,
                  true
                );
                teardownTransport();
                setConnectionState('error');
              }
              break;
            }
            default:
              break;
          }
        };

        ws.onerror = () => {
          // Handled cleanly in onclose for reconnect decisions
        };

        ws.onclose = (closeEvent) => {
          if (
            !isLiveSessionValid(
              lifecycleRef.current,
              sessionSeq,
              activeConversationIdRef.current
            )
          ) {
            return;
          }

          teardownTransport();

          const decision = shouldAttemptLiveReconnect(
            lifecycleRef.current,
            sessionSeq,
            activeConversationIdRef.current,
            closeEvent.code
          );

          if (decision.shouldReconnect) {
            lifecycleRef.current = decision.nextState;
            setConnectionState('reconnecting');
            reconnectTimerRef.current = window.setTimeout(() => {
              if (
                isLiveSessionValid(
                  lifecycleRef.current,
                  sessionSeq,
                  activeConversationIdRef.current
                )
              ) {
                void startInternal(true);
              }
            }, decision.delayMs);
            return;
          }

          if (closeEvent.code === 1000) {
            setConnectionState('idle');
          } else {
            setConnectionState('error');
            setError((prev) =>
              prev ?? {
                code: 'LIVE_DISCONNECTED',
                title: 'Gemini Live disconnected',
                message:
                  'Real-time voice connection ended. Reconnect or switch to Standard Voice mode for Neural TTS.',
                recoverable: true,
              }
            );
            setFallbackNotice(
              'Gemini Live disconnected. Neural Voice fallback remains ready in Standard Voice mode.'
            );
          }
          lifecycleRef.current = invalidateLiveLifecycleSession(
            lifecycleRef.current,
            true
          );
        };
      } catch {
        if (
          !isLiveSessionValid(
            lifecycleRef.current,
            sessionSeq,
            activeConversationIdRef.current
          )
        ) {
          teardownTransport();
          return;
        }
        teardownTransport();
        setError({
          code: 'LIVE_AUDIO_INIT_ERROR',
          title: 'Could not initialize Live audio',
          message:
            'Browser audio setup failed for Gemini Live. Use Standard Voice mode instead.',
          recoverable: true,
        });
        setFallbackNotice(
          'Live audio initialization failed. Neural Voice fallback remains available.'
        );
        setConnectionState('error');
        lifecycleRef.current = invalidateLiveLifecycleSession(
          lifecycleRef.current,
          true
        );
      }
    },
    [
      flushCompletedTurnTranscripts,
      isSupported,
      resetTurnBuffers,
      teardownTransport,
    ]
  );

  const connect = useCallback(() => {
    void startInternal(false);
  }, [startInternal]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (next && wsRef.current?.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'audio_end' }));
        } catch {
          // Ignore
        }
      }
      return next;
    });
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setConnectionState((prev) => (prev === 'error' ? 'idle' : prev));
  }, []);

  const clearFallbackNotice = useCallback(() => {
    setFallbackNotice(null);
  }, []);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      lifecycleRef.current = invalidateLiveLifecycleSession(
        lifecycleRef.current,
        true
      );
      teardownTransport();
    };
  }, [teardownTransport]);

  return {
    isSupported,
    connectionState,
    isConnected:
      connectionState === 'listening' ||
      connectionState === 'processing' ||
      connectionState === 'speaking',
    isConnecting:
      connectionState === 'connecting' || connectionState === 'reconnecting',
    micPermission,
    isMuted,
    micLevel,
    liveInputTranscript,
    liveOutputTranscript,
    verifiedVoices,
    voicesApiVerified,
    activeVoiceName,
    fallbackNotice,
    error,
    connect,
    disconnect,
    toggleMute,
    interruptSpeaking,
    clearError,
    clearFallbackNotice,
    refreshVoices,
  };
}
