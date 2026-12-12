import assert from 'node:assert/strict';
import test from 'node:test';
import {
  beginRequestSession,
  createInitialRequestState,
  invalidateRequestSession,
  isRequestSessionValid,
  waitCancellable,
} from '../src/utils/requestLifecycle.ts';

async function runSimulatedDemoTurn(options: {
  delayMs: number;
  conversationId: string;
  getState: () => ReturnType<typeof createInitialRequestState>;
  setState: (next: ReturnType<typeof createInitialRequestState>) => void;
  getActiveConversationId: () => string;
  onCancel?: (abort: () => void) => void;
  onAppend: (convId: string, reply: string) => void;
}) {
  const { nextState, requestId } = beginRequestSession(
    options.getState(),
    options.conversationId
  );
  options.setState(nextState);

  const controller = new AbortController();
  options.onCancel?.(() => {
    options.setState(invalidateRequestSession(options.getState()));
    controller.abort();
  });

  const completed = await waitCancellable(options.delayMs, controller.signal);
  if (
    !completed ||
    controller.signal.aborted ||
    !isRequestSessionValid(
      options.getState(),
      requestId,
      options.getActiveConversationId()
    )
  ) {
    return false;
  }

  options.onAppend(options.conversationId, 'Demo reply');
  return true;
}

test('Demo Mode turn appends reply when uncancelled in the same conversation', async () => {
  let state = createInitialRequestState();
  const appended: Array<{ convId: string; reply: string }> = [];

  const result = await runSimulatedDemoTurn({
    delayMs: 25,
    conversationId: 'conv_1',
    getState: () => state,
    setState: (s) => {
      state = s;
    },
    getActiveConversationId: () => 'conv_1',
    onAppend: (convId, reply) => appended.push({ convId, reply }),
  });

  assert.equal(result, true);
  assert.equal(appended.length, 1);
  assert.equal(appended[0].convId, 'conv_1');
});

test('Stop, Clear, New Conversation, and conversation switch cancel pending Demo Mode replies', async () => {
  for (const scenario of ['stop', 'clear', 'new', 'switch'] as const) {
    let state = createInitialRequestState();
    let activeConversationId = 'conv_1';
    const appended: Array<{ convId: string; reply: string }> = [];
    let triggerCancel: (() => void) | null = null;
    const assignCancel = (fn: () => void) => {
      triggerCancel = fn;
    };

    const turnPromise = runSimulatedDemoTurn({
      delayMs: 260,
      conversationId: 'conv_1',
      getState: () => state,
      setState: (s) => {
        state = s;
      },
      getActiveConversationId: () => activeConversationId,
      onCancel: assignCancel,
      onAppend: (convId, reply) => appended.push({ convId, reply }),
    });

    await new Promise((resolve) => setTimeout(resolve, 15));

    if (scenario === 'new' || scenario === 'switch') {
      activeConversationId = 'conv_2';
    }
    const invokeCancel = triggerCancel as (() => void) | null;
    assert.ok(invokeCancel);
    invokeCancel();

    const start = Date.now();
    const result = await turnPromise;
    const elapsed = Date.now() - start;

    assert.equal(result, false, `${scenario} must cancel pending demo reply`);
    assert.equal(appended.length, 0, `${scenario} must never append demo reply`);
    assert.ok(elapsed < 100, `${scenario} cancellation should resolve immediately`);
  }
});

test('waitCancellable returns false immediately when signal is already aborted', async () => {
  const controller = new AbortController();
  controller.abort();
  const completed = await waitCancellable(260, controller.signal);
  assert.equal(completed, false);
});
