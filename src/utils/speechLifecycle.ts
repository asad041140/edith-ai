/**
 * Pure state machine governing a single speech recognition turn so intentional
 * stop emits buffered final text while aborting/switching conversations discards it.
 */
export interface SpeechSessionState {
  sessionId: number;
  conversationId: string | null;
  aborted: boolean;
  userStopped: boolean;
  finalBuffer: string;
}

export function createInitialSpeechSessionState(): SpeechSessionState {
  return {
    sessionId: 0,
    conversationId: null,
    aborted: false,
    userStopped: false,
    finalBuffer: '',
  };
}

export function beginSpeechSession(
  prev: SpeechSessionState,
  conversationId: string | null
): SpeechSessionState {
  return {
    sessionId: prev.sessionId + 1,
    conversationId,
    aborted: false,
    userStopped: false,
    finalBuffer: '',
  };
}

export function appendSpeechFinalChunk(
  state: SpeechSessionState,
  chunk: string
): SpeechSessionState {
  if (state.aborted) return state;
  const trimmed = chunk.trim();
  if (!trimmed) return state;
  return {
    ...state,
    finalBuffer: state.finalBuffer ? `${state.finalBuffer} ${trimmed}` : trimmed,
  };
}

export function markSpeechUserStopped(state: SpeechSessionState): SpeechSessionState {
  return {
    ...state,
    userStopped: true,
  };
}

export function markSpeechAborted(state: SpeechSessionState): SpeechSessionState {
  return {
    ...state,
    aborted: true,
    userStopped: false,
    finalBuffer: '',
  };
}

export function consumeSpeechFinalResult(
  state: SpeechSessionState,
  sessionId: number,
  currentConversationId: string | null
): { nextState: SpeechSessionState; transcriptToEmit: string | null } {
  const transcript = state.finalBuffer.trim();
  const cleared: SpeechSessionState = {
    ...state,
    finalBuffer: '',
  };

  if (
    state.aborted ||
    state.sessionId !== sessionId ||
    !transcript ||
    state.conversationId !== currentConversationId
  ) {
    return { nextState: cleared, transcriptToEmit: null };
  }

  return { nextState: cleared, transcriptToEmit: transcript };
}
