export interface LiveSessionLifecycleState {
  sessionSeq: number;
  boundConversationId: string | null;
  reconnectAttempts: number;
  userInitiatedClose: boolean;
}

export const MAX_LIVE_RECONNECT_ATTEMPTS = 3;

export function createInitialLiveLifecycleState(): LiveSessionLifecycleState {
  return {
    sessionSeq: 0,
    boundConversationId: null,
    reconnectAttempts: 0,
    userInitiatedClose: false,
  };
}

export function beginLiveLifecycleSession(
  prev: LiveSessionLifecycleState,
  conversationId: string,
  resetReconnect = true
): { nextState: LiveSessionLifecycleState; sessionSeq: number } {
  const nextSeq = prev.sessionSeq + 1;
  return {
    sessionSeq: nextSeq,
    nextState: {
      sessionSeq: nextSeq,
      boundConversationId: conversationId,
      reconnectAttempts: resetReconnect ? 0 : prev.reconnectAttempts,
      userInitiatedClose: false,
    },
  };
}

export function invalidateLiveLifecycleSession(
  prev: LiveSessionLifecycleState,
  userInitiated = true
): LiveSessionLifecycleState {
  return {
    sessionSeq: prev.sessionSeq + 1,
    boundConversationId: null,
    reconnectAttempts: 0,
    userInitiatedClose: userInitiated,
  };
}

export function isLiveSessionValid(
  state: LiveSessionLifecycleState,
  targetSeq: number,
  activeConversationId: string | null
): boolean {
  return (
    state.sessionSeq === targetSeq &&
    Boolean(state.boundConversationId) &&
    state.boundConversationId === activeConversationId
  );
}

export function shouldAttemptLiveReconnect(
  state: LiveSessionLifecycleState,
  targetSeq: number,
  activeConversationId: string | null,
  closeCode: number
): { shouldReconnect: boolean; delayMs: number; nextState: LiveSessionLifecycleState } {
  if (
    state.userInitiatedClose ||
    !isLiveSessionValid(state, targetSeq, activeConversationId) ||
    closeCode === 1000
  ) {
    return {
      shouldReconnect: false,
      delayMs: 0,
      nextState: state,
    };
  }

  if (state.reconnectAttempts >= MAX_LIVE_RECONNECT_ATTEMPTS) {
    return {
      shouldReconnect: false,
      delayMs: 0,
      nextState: state,
    };
  }

  const nextAttempt = state.reconnectAttempts + 1;
  const delayMs = Math.min(8000, 1000 * Math.pow(2, state.reconnectAttempts));
  return {
    shouldReconnect: true,
    delayMs,
    nextState: {
      ...state,
      reconnectAttempts: nextAttempt,
    },
  };
}
