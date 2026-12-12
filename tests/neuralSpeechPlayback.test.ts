import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createUnifiedSpeechPlaybackController,
  type AudioPlaybackHandlers,
  type NeuralAudioPlayer,
  type NeuralSpeechFetchParams,
  type UnifiedSpeakOptions,
  type UnifiedSpeechStateSnapshot,
} from '../src/utils/neuralSpeechPlayback.ts';
import type { SpeechBackend, SpeechUtteranceHandlers } from '../src/utils/speechPlayback.ts';

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createFakeAudioPlayer() {
  const played: Array<{
    blob: Blob;
    rate: number;
    handlers: AudioPlaybackHandlers;
  }> = [];
  let pauseCount = 0;
  let resumeCount = 0;
  let stopCount = 0;

  const player: NeuralAudioPlayer = {
    playBlob: (blob, rate, handlers) => {
      played.push({ blob, rate, handlers });
    },
    pause: () => {
      pauseCount += 1;
    },
    resume: () => {
      resumeCount += 1;
    },
    stop: () => {
      stopCount += 1;
    },
  };

  return {
    player,
    played,
    getCounts: () => ({ pauseCount, resumeCount, stopCount }),
  };
}

function createFakeBrowserBackend() {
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

const neuralOptions: UnifiedSpeakOptions = {
  language: 'en-US',
  voiceURI: '',
  rate: 1.1,
  pitch: 1,
  ttsEngine: 'neural',
  neuralVoice: 'Kore',
};

test('neural lifecycle transitions loading -> speaking -> pause/resume -> complete and caches audio', async () => {
  const audioFake = createFakeAudioPlayer();
  const browserFake = createFakeBrowserBackend();
  const fetchCalls: NeuralSpeechFetchParams[] = [];
  const snapshots: UnifiedSpeechStateSnapshot[] = [];

  const pendingResolvers: Array<(blob: Blob) => void> = [];

  const controller = createUnifiedSpeechPlaybackController({
    fetchNeuralAudio: (params) => {
      fetchCalls.push(params);
      if (fetchCalls.length === 1) {
        return new Promise<Blob>((resolve) => {
          pendingResolvers.push(resolve);
        });
      }
      return Promise.resolve(new Blob(['RIFF-cached'], { type: 'audio/wav' }));
    },
    audioPlayer: audioFake.player,
    browserBackend: browserFake.backend,
    onStateChange: (s) => snapshots.push(s),
  });

  controller.speak('msg_1', 'Hello from EDITH neural voice.', neuralOptions);

  // Loading state active before audio bytes arrive; speaking is still false
  assert.equal(controller.getState().isLoading, true);
  assert.equal(controller.getState().isSpeaking, false);
  assert.equal(controller.getState().activeEngine, 'neural');
  assert.equal(controller.getState().activeMessageId, 'msg_1');
  assert.equal(fetchCalls.length, 1);
  assert.equal(pendingResolvers.length, 1);

  pendingResolvers[0](new Blob(['RIFF-audio-1'], { type: 'audio/wav' }));
  await flushMicrotasks();

  assert.equal(audioFake.played.length, 1);
  assert.equal(audioFake.played[0].rate, 1.1);
  // Orb should remain in loading until audioPlayer actually begins playing
  assert.equal(controller.getState().isLoading, true);
  assert.equal(controller.getState().isSpeaking, false);

  audioFake.played[0].handlers.onPlaying();
  assert.equal(controller.getState().isLoading, false);
  assert.equal(controller.getState().isSpeaking, true);
  assert.equal(controller.getState().isPaused, false);

  controller.pause();
  assert.equal(controller.getState().isPaused, true);
  assert.equal(audioFake.getCounts().pauseCount, 1);

  controller.resume();
  assert.equal(controller.getState().isPaused, false);
  assert.equal(audioFake.getCounts().resumeCount, 1);

  audioFake.played[0].handlers.onEnded();
  await flushMicrotasks();

  assert.equal(controller.getState().isLoading, false);
  assert.equal(controller.getState().isSpeaking, false);
  assert.equal(controller.getState().activeMessageId, null);
  assert.equal(controller.getState().activeEngine, null);

  // Replaying the same message hits ephemeral memory cache without another fetch
  controller.speak('msg_1', 'Hello from EDITH neural voice.', neuralOptions);
  await flushMicrotasks();
  assert.equal(fetchCalls.length, 1);
  assert.equal(audioFake.played.length, 2);

  audioFake.played[1].handlers.onPlaying();
  assert.equal(controller.getState().isSpeaking, true);
  controller.stop();

  // Clearing cache forces a fresh fetch on next replay
  controller.clearCache();
  controller.speak('msg_1', 'Hello from EDITH neural voice.', neuralOptions);
  await flushMicrotasks();
  assert.equal(fetchCalls.length, 2);
});

test('multi-segment neural playback prefetches next segment in background', async () => {
  const audioFake = createFakeAudioPlayer();
  const browserFake = createFakeBrowserBackend();
  const fetchedTexts: string[] = [];

  const controller = createUnifiedSpeechPlaybackController({
    fetchNeuralAudio: async (params) => {
      fetchedTexts.push(params.text);
      return new Blob([`audio-${fetchedTexts.length}`], { type: 'audio/wav' });
    },
    audioPlayer: audioFake.player,
    browserBackend: browserFake.backend,
    onStateChange: () => {},
  });

  const longText = [
    `${'Segment one explains telemetry and operational readiness in careful detail. '.repeat(8)}`,
    `${'Segment two describes environmental analysis and calm conversational phrasing. '.repeat(8)}`,
  ].join(' ');

  controller.speak('msg_long', longText, neuralOptions);
  await flushMicrotasks();

  // Segment 0 is playing and Segment 1 was prefetched while Segment 0 started
  assert.equal(audioFake.played.length, 1);
  assert.equal(fetchedTexts.length, 2);

  audioFake.played[0].handlers.onPlaying();
  audioFake.played[0].handlers.onEnded();
  await flushMicrotasks();

  // Segment 1 plays immediately from cache without a third network call
  assert.equal(audioFake.played.length, 2);
  assert.equal(fetchedTexts.length, 2);

  audioFake.played[1].handlers.onPlaying();
  audioFake.played[1].handlers.onEnded();
  await flushMicrotasks();

  assert.equal(controller.getState().isSpeaking, false);
  assert.equal(controller.getState().activeMessageId, null);
});

test('stop and superseding speak abort in-flight neural fetch without triggering fallback or stale updates', async () => {
  const audioFake = createFakeAudioPlayer();
  const browserFake = createFakeBrowserBackend();
  const signals: AbortSignal[] = [];

  const controller = createUnifiedSpeechPlaybackController({
    fetchNeuralAudio: ({ signal }) => {
      signals.push(signal);
      return new Promise<Blob>((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => reject(new Error(`Aborted: ${String(signal.reason)}`)),
          { once: true }
        );
      });
    },
    audioPlayer: audioFake.player,
    browserBackend: browserFake.backend,
    onStateChange: () => {},
  });

  controller.speak('msg_abort', 'Cancel this speech request cleanly.', neuralOptions);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, false);

  controller.stop();
  await flushMicrotasks();

  assert.equal(signals[0].aborted, true);
  assert.equal(signals[0].reason, 'USER_CANCELLED');
  assert.equal(controller.getState().isLoading, false);
  assert.equal(controller.getState().isSpeaking, false);
  assert.equal(controller.getState().fallbackNotice, null);
  assert.equal(controller.getState().error, null);
  assert.equal(browserFake.spoken.length, 0);
});

test('neural fetch or playback error falls back seamlessly to browser speech synthesis', async () => {
  const audioFake = createFakeAudioPlayer();
  const browserFake = createFakeBrowserBackend();

  const controller = createUnifiedSpeechPlaybackController({
    fetchNeuralAudio: async () => {
      throw new Error('Neural voice service temporarily unavailable.');
    },
    audioPlayer: audioFake.player,
    browserBackend: browserFake.backend,
    onStateChange: () => {},
  });

  controller.speak('msg_fallback', 'Fallback test sentence.', neuralOptions);
  await flushMicrotasks();

  assert.equal(browserFake.spoken.length, 1);
  assert.equal(browserFake.spoken[0].text, 'Fallback test sentence.');
  assert.equal(controller.getState().activeEngine, 'browser');
  assert.equal(controller.getState().isLoading, false);
  assert.equal(controller.getState().isSpeaking, true);
  assert.match(
    controller.getState().fallbackNotice ?? '',
    /Neural voice service temporarily unavailable/i
  );
  assert.equal(controller.getState().error, null);

  browserFake.spoken[0].handlers.onEnd();
  assert.equal(controller.getState().isSpeaking, false);
  assert.equal(controller.getState().activeMessageId, null);
});

test('browser voice mode skips neural fetch and plays directly on browser backend', async () => {
  const audioFake = createFakeAudioPlayer();
  const browserFake = createFakeBrowserBackend();
  let fetchCalled = false;

  const controller = createUnifiedSpeechPlaybackController({
    fetchNeuralAudio: async () => {
      fetchCalled = true;
      return new Blob(['RIFF'], { type: 'audio/wav' });
    },
    audioPlayer: audioFake.player,
    browserBackend: browserFake.backend,
    onStateChange: () => {},
  });

  controller.speak('msg_browser', 'Direct browser speech.', {
    ...neuralOptions,
    ttsEngine: 'browser',
  });
  await flushMicrotasks();

  assert.equal(fetchCalled, false);
  assert.equal(audioFake.played.length, 0);
  assert.equal(browserFake.spoken.length, 1);
  assert.equal(controller.getState().activeEngine, 'browser');
  assert.equal(controller.getState().isSpeaking, true);
});
