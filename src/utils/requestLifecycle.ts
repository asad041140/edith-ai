/**
 * Pure request session state and cancellable delay helpers used to invalidate
 * pending Demo Mode and Live AI responses on Stop, Clear, New, or Switch.
 */
export interface RequestSessionState {
  requestId: number;
  conversationId: string | null;
  cancelled: boolean;
}

export function createInitialRequestState(): RequestSessionState {
  return {
    requestId: 0,
    conversationId: null,
    cancelled: false,
  };
}

export function beginRequestSession(
  prev: RequestSessionState,
  conversationId: string | null
): { nextState: RequestSessionState; requestId: number } {
  const requestId = prev.requestId + 1;
  return {
    nextState: {
      requestId,
      conversationId,
      cancelled: false,
    },
    requestId,
  };
}

export function invalidateRequestSession(
  prev: RequestSessionState
): RequestSessionState {
  return {
    requestId: prev.requestId + 1,
    conversationId: null,
    cancelled: true,
  };
}

export function isRequestSessionValid(
  state: RequestSessionState,
  requestId: number,
  currentConversationId: string | null
): boolean {
  return (
    !state.cancelled &&
    state.requestId === requestId &&
    state.conversationId !== null &&
    state.conversationId === currentConversationId
  );
}

/**
 * Waits up to `delayMs` unless `signal` aborts early.
 * Resolves `true` if the full delay elapsed uncancelled, or `false` if aborted.
 */
export function waitCancellable(
  delayMs: number,
  signal: AbortSignal
): Promise<boolean> {
  if (signal.aborted) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };

    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(!signal.aborted);
    }, delayMs);

    signal.addEventListener('abort', onAbort, { once: true });
  });
}
