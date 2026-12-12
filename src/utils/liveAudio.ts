export const LIVE_INPUT_SAMPLE_RATE = 16_000;
export const LIVE_OUTPUT_SAMPLE_RATE = 24_000;

/**
 * Downsamples mono Float32 samples from any browser AudioContext sample rate
 * (e.g., 44100 Hz or 48000 Hz) to 16 kHz signed 16-bit PCM.
 */
export function downsampleTo16kHzPcm16(
  input: Float32Array,
  inputSampleRate: number
): Int16Array {
  if (input.length === 0) {
    return new Int16Array(0);
  }

  const safeRate = inputSampleRate > 0 ? inputSampleRate : LIVE_INPUT_SAMPLE_RATE;
  if (Math.abs(safeRate - LIVE_INPUT_SAMPLE_RATE) < 1) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    }
    return out;
  }

  const ratio = safeRate / LIVE_INPUT_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const srcPos = i * ratio;
    const low = Math.floor(srcPos);
    const high = Math.min(input.length - 1, low + 1);
    const frac = srcPos - low;
    const interpolated = input[low] * (1 - frac) + input[high] * frac;
    const clamped = Math.max(-1, Math.min(1, interpolated));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }

  return out;
}

export function encodePcm16ToBase64(pcm16: Int16Array): string {
  const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  let binary = '';
  const chunkSize = 0x2000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    let part = '';
    for (let j = 0; j < slice.length; j++) {
      part += String.fromCharCode(slice[j]);
    }
    binary += part;
  }
  return btoa(binary);
}

export function decodeBase64ToPcm16(base64: string): Int16Array {
  const binary = atob(base64);
  const byteLength = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export function pcm16ToFloat32(pcm16: Int16Array): Float32Array {
  const out = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) {
    out[i] = pcm16[i] < 0 ? pcm16[i] / 0x8000 : pcm16[i] / 0x7fff;
  }
  return out;
}

export function parseSampleRateFromMimeType(
  mimeType?: string,
  fallback = LIVE_OUTPUT_SAMPLE_RATE
): number {
  if (!mimeType) return fallback;
  const match = /rate=(\d+)/i.exec(mimeType);
  if (!match) return fallback;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000
    ? parsed
    : fallback;
}

export function calculateRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sum / samples.length));
}

export interface PcmPlaybackQueue {
  enqueueBase64: (base64Pcm: string, mimeType?: string) => void;
  interrupt: () => void;
  dispose: () => void;
  getQueuedNodeCount: () => number;
}

/**
 * Gapless sequential PCM playback queue using Web Audio API `AudioBufferSourceNode`.
 * Tracks `nextStartTime` to eliminate gaps/overlaps and supports instant barge-in cancellation.
 */
export function createPcmPlaybackQueue(
  audioContext: AudioContext,
  onPlaybackChange: (isPlaying: boolean) => void
): PcmPlaybackQueue {
  const activeNodes = new Set<AudioBufferSourceNode>();
  let nextStartTime = 0;
  let disposed = false;
  let currentlyPlaying = false;

  const setPlaying = (playing: boolean) => {
    if (currentlyPlaying !== playing) {
      currentlyPlaying = playing;
      onPlaybackChange(playing);
    }
  };

  const interrupt = () => {
    for (const node of Array.from(activeNodes)) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      try {
        node.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      activeNodes.delete(node);
    }
    nextStartTime = 0;
    setPlaying(false);
  };

  const enqueueBase64 = (base64Pcm: string, mimeType?: string) => {
    if (disposed || !base64Pcm) return;
    const pcm16 = decodeBase64ToPcm16(base64Pcm);
    if (pcm16.length === 0) return;

    const floatSamples = pcm16ToFloat32(pcm16);
    const sampleRate = parseSampleRateFromMimeType(mimeType, LIVE_OUTPUT_SAMPLE_RATE);

    if (audioContext.state === 'suspended') {
      void audioContext.resume().catch(() => {
        // Autoplay or context resume may be rejected if not user-gestured
      });
    }

    const audioBuffer = audioContext.createBuffer(1, floatSamples.length, sampleRate);
    audioBuffer.copyToChannel(new Float32Array(floatSamples), 0);

    const source = audioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(audioContext.destination);

    const now = audioContext.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTime);
    nextStartTime = startAt + audioBuffer.duration;

    activeNodes.add(source);
    setPlaying(true);

    source.onended = () => {
      activeNodes.delete(source);
      try {
        source.disconnect();
      } catch {
        // Ignore
      }
      if (activeNodes.size === 0) {
        nextStartTime = 0;
        setPlaying(false);
      }
    };

    source.start(startAt);
  };

  const dispose = () => {
    disposed = true;
    interrupt();
  };

  return {
    enqueueBase64,
    interrupt,
    dispose,
    getQueuedNodeCount: () => activeNodes.size,
  };
}
