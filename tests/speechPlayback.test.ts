import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSpeechPlaybackController,
  type SpeechBackend,
  type SpeechSynthesisStateSnapshot,
  type SpeechUtteranceHandlers,
} from '../src/utils/speechPlayback.ts';

function createFakeSpeechBackend() {
  const spoken: Array<{ text: string; handlers: SpeechUtteranceHandlers }> = [];
  let cancelCount = 0;
  let pauseCount = 0;
  let resumeCount = 0;

  const backend: SpeechBackend = {
    getVoices: () => [],
    speakChunk: (text, _params, handlers) => {
      spoken.push({ text, handlers });
    },
    cancel: () => {
      cancelCount += 1;
    },
    pause: () => {
      pauseCount += 1;
    },
    resume: () => {
      resumeCount += 1;
    },
  };

  return {
    backend,
    spoken,
    getCounts: () => ({ cancelCount, pauseCount, resumeCount }),
  };
}

const defaultOptions = {
  language: 'en-US',
  voiceURI: '',
  rate: 1,
  pitch: 1,
};

test('external interrupted and canceled events reset speaking state without leaving UI stuck', () => {
  for (const errorCode of ['interrupted', 'canceled'] as const) {
    const fake = createFakeSpeechBackend();
    const states: SpeechSynthesisStateSnapshot[] = [];
    const controller = createSpeechPlaybackController(fake.backend, (s) =>
      states.push(s)
    );

    controller.speak('msg_1', 'Hello world. This is a test.', defaultOptions);
    assert.equal(controller.getState().isSpeaking, true);
    assert.equal(controller.getState().activeMessageId, 'msg_1');
    assert.equal(fake.spoken.length, 1);

    // Simulate OS/browser externally interrupting or canceling speech
    fake.spoken[0].handlers.onError(errorCode);

    const finalState = controller.getState();
    assert.equal(finalState.isSpeaking, false);
    assert.equal(finalState.isPaused, false);
    assert.equal(finalState.activeMessageId, null);
    assert.equal(finalState.error, null);

    // Trailing onEnd from the interrupted utterance must be ignored
    fake.spoken[0].handlers.onEnd();
    assert.equal(controller.getState().isSpeaking, false);
  }
});

test('multi-chunk continuation, pause, resume, and stop preserve normal behavior', () => {
  const fake = createFakeSpeechBackend();
  const controller = createSpeechPlaybackController(fake.backend, () => {});

  const longText = [
    'First sentence deliberately contains enough detailed explanatory wording so that combining multiple sentences exceeds two hundred twenty characters.',
    'Second sentence continues cleanly once the first utterance finishes and verifies chunk continuation in the playback controller.',
    'Third sentence wraps up the spoken response neatly so multi-chunk completion and stop behavior are both exercised cleanly.',
  ].join(' ');

  controller.speak('msg_long', longText, defaultOptions);
  assert.equal(fake.spoken.length, 1);
  assert.equal(controller.getState().isSpeaking, true);

  controller.pause();
  assert.equal(controller.getState().isPaused, true);
  assert.equal(fake.getCounts().pauseCount, 1);

  controller.resume();
  assert.equal(controller.getState().isPaused, false);
  assert.equal(fake.getCounts().resumeCount, 1);

  // Advance chunk 0 -> chunk 1
  fake.spoken[0].handlers.onEnd();
  assert.equal(fake.spoken.length, 2);
  assert.equal(controller.getState().isSpeaking, true);

  // Explicit stop cancels playback and resets state
  controller.stop();
  assert.equal(controller.getState().isSpeaking, false);
  assert.equal(controller.getState().activeMessageId, null);

  // Delayed canceled/interrupted callback from stopped utterance must not error or mutate state
  fake.spoken[1].handlers.onError('canceled');
  fake.spoken[1].handlers.onEnd();
  assert.equal(controller.getState().isSpeaking, false);
  assert.equal(controller.getState().error, null);
});

test('stale callbacks from superseded playback session do not affect a newer session', () => {
  const fake = createFakeSpeechBackend();
  const controller = createSpeechPlaybackController(fake.backend, () => {});

  controller.speak('msg_old', 'Old message audio.', defaultOptions);
  assert.equal(fake.spoken.length, 1);
  const oldUtterance = fake.spoken[0];

  // Start speaking a new message before old utterance fires async cancel callbacks
  controller.speak('msg_new', 'New message audio.', defaultOptions);
  assert.equal(fake.spoken.length, 2);
  assert.equal(controller.getState().activeMessageId, 'msg_new');
  assert.equal(controller.getState().isSpeaking, true);

  // Old utterance fires delayed interrupted, error, pause, and end events
  oldUtterance.handlers.onError('interrupted');
  oldUtterance.handlers.onError('synthesis-failed');
  oldUtterance.handlers.onPause();
  oldUtterance.handlers.onEnd();

  // Newer session must remain completely intact
  const current = controller.getState();
  assert.equal(current.isSpeaking, true);
  assert.equal(current.isPaused, false);
  assert.equal(current.activeMessageId, 'msg_new');
  assert.equal(current.error, null);
});

test('genuine playback error on active session surfaces TTS_PLAYBACK_ERROR and clears speaking state', () => {
  const fake = createFakeSpeechBackend();
  const controller = createSpeechPlaybackController(fake.backend, () => {});

  controller.speak('msg_err', 'Sample text.', defaultOptions);
  fake.spoken[0].handlers.onError('synthesis-failed');

  const current = controller.getState();
  assert.equal(current.isSpeaking, false);
  assert.equal(current.activeMessageId, null);
  assert.equal(current.error?.code, 'TTS_PLAYBACK_ERROR');
});
