import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateRmsLevel,
  decodeBase64ToPcm16,
  downsampleTo16kHzPcm16,
  encodePcm16ToBase64,
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  parseSampleRateFromMimeType,
  pcm16ToFloat32,
} from '../src/utils/liveAudio.ts';
import {
  beginLiveLifecycleSession,
  createInitialLiveLifecycleState,
  invalidateLiveLifecycleSession,
  isLiveSessionValid,
  MAX_LIVE_RECONNECT_ATTEMPTS,
  shouldAttemptLiveReconnect,
} from '../src/utils/liveSessionLifecycle.ts';

test('downsampleTo16kHzPcm16 converts 16kHz passthrough and clamps bounds', () => {
  const input = new Float32Array([0, 0.5, -0.5, 1.5, -1.5]);
  const out = downsampleTo16kHzPcm16(input, LIVE_INPUT_SAMPLE_RATE);
  assert.equal(out.length, 5);
  assert.equal(out[0], 0);
  assert.ok(out[1] > 16000 && out[1] <= 32767);
  assert.ok(out[2] < -16000 && out[2] >= -32768);
  assert.equal(out[3], 32767);
  assert.equal(out[4], -32768);
});

test('downsampleTo16kHzPcm16 accurately downsamples 48kHz to 16kHz', () => {
  const input48k = new Float32Array(4800); // 100ms at 48kHz
  for (let i = 0; i < input48k.length; i++) {
    input48k[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.6;
  }
  const pcm16 = downsampleTo16kHzPcm16(input48k, 48000);
  assert.equal(pcm16.length, 1600); // 100ms at 16kHz
});

test('PCM16 base64 encode/decode and float32 round-trip preserve waveform', () => {
  const original = new Int16Array([0, 1024, -2048, 32767, -32768]);
  const b64 = encodePcm16ToBase64(original);
  const decoded = decodeBase64ToPcm16(b64);
  assert.deepEqual(Array.from(decoded), Array.from(original));

  const float32 = pcm16ToFloat32(decoded);
  assert.equal(float32.length, 5);
  assert.equal(float32[0], 0);
  assert.ok(Math.abs(float32[3] - 1) < 0.0001);
  assert.ok(Math.abs(float32[4] + 1) < 0.0001);
});

test('parseSampleRateFromMimeType parses rate parameter or returns 24kHz default', () => {
  assert.equal(parseSampleRateFromMimeType('audio/pcm;rate=24000'), 24000);
  assert.equal(parseSampleRateFromMimeType('audio/pcm; rate=16000'), 16000);
  assert.equal(parseSampleRateFromMimeType('audio/pcm'), LIVE_OUTPUT_SAMPLE_RATE);
  assert.equal(parseSampleRateFromMimeType('audio/pcm;rate=999999'), LIVE_OUTPUT_SAMPLE_RATE);
});

test('calculateRmsLevel computes bounded signal energy', () => {
  assert.equal(calculateRmsLevel(new Float32Array(0)), 0);
  assert.equal(calculateRmsLevel(new Float32Array([0, 0, 0])), 0);
  assert.equal(calculateRmsLevel(new Float32Array([2, 2])), 1);
  const rms = calculateRmsLevel(new Float32Array([0.5, -0.5]));
  assert.ok(Math.abs(rms - 0.5) < 0.0001);
});

test('liveSessionLifecycle isolates stale sessions and caps unexpected reconnects', () => {
  let state = createInitialLiveLifecycleState();
  const started = beginLiveLifecycleSession(state, 'conv-1');
  state = started.nextState;

  assert.equal(isLiveSessionValid(state, started.sessionSeq, 'conv-1'), true);
  assert.equal(isLiveSessionValid(state, started.sessionSeq, 'conv-2'), false);
  assert.equal(isLiveSessionValid(state, started.sessionSeq - 1, 'conv-1'), false);

  // Normal close (1000) never reconnects
  const normalClose = shouldAttemptLiveReconnect(state, started.sessionSeq, 'conv-1', 1000);
  assert.equal(normalClose.shouldReconnect, false);

  // Unexpected close allows bounded exponential backoff reconnects
  for (let i = 0; i < MAX_LIVE_RECONNECT_ATTEMPTS; i++) {
    const decision = shouldAttemptLiveReconnect(state, started.sessionSeq, 'conv-1', 1006);
    assert.equal(decision.shouldReconnect, true);
    assert.equal(decision.delayMs, Math.min(8000, 1000 * Math.pow(2, i)));
    state = decision.nextState;
  }

  const exhausted = shouldAttemptLiveReconnect(state, started.sessionSeq, 'conv-1', 1006);
  assert.equal(exhausted.shouldReconnect, false);

  // Switching or disconnecting invalidates active session and blocks reconnect
  state = invalidateLiveLifecycleSession(state, true);
  assert.equal(isLiveSessionValid(state, started.sessionSeq, 'conv-1'), false);
  const afterDisconnect = shouldAttemptLiveReconnect(state, started.sessionSeq, 'conv-1', 1006);
  assert.equal(afterDisconnect.shouldReconnect, false);
});
