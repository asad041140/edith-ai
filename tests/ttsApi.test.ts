import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {
  createApp,
  validateNeuralVoice,
  validateTtsText,
} from '../server.ts';

async function startTtsTestServer(options: Parameters<typeof createApp>[0]) {
  const { app, limiter, ttsLimiter } = createApp(options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    close: async () => {
      limiter.dispose();
      ttsLimiter.dispose();
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

test('validateTtsText and validateNeuralVoice enforce input constraints and allowlist', () => {
  assert.equal(validateTtsText('   Hello   EDITH!  '), 'Hello EDITH!');
  assert.equal(validateTtsText(''), null);
  assert.equal(validateTtsText('   '), null);
  assert.equal(validateTtsText(123), null);
  assert.equal(validateTtsText('a'.repeat(1501)), null);
  assert.equal(validateTtsText('a'.repeat(1500))?.length, 1500);

  assert.equal(validateNeuralVoice(undefined), 'Kore');
  assert.equal(validateNeuralVoice(''), 'Kore');
  assert.equal(validateNeuralVoice('Kore'), 'Kore');
  assert.equal(validateNeuralVoice('Zephyr'), 'Zephyr');
  assert.equal(validateNeuralVoice('Puck'), null);
  assert.equal(validateNeuralVoice('UnknownVoice'), null);
});

test('GET /api/health reports neural TTS model and voice allowlist', async () => {
  const srv = await startTtsTestServer({});
  try {
    const res = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      ttsModel: string;
      ttsVoices: string[];
    };
    assert.equal(body.ok, true);
    assert.equal(body.ttsModel, 'gemini-3.8-flash-lite-tts');
    assert.deepEqual(body.ttsVoices, ['Kore', 'Zephyr']);
  } finally {
    await srv.close();
  }
});

test('POST /api/tts returns 503 when server GEMINI_API_KEY is missing', async () => {
  const srv = await startTtsTestServer({
    ttsDeps: {
      getApiKey: () => null,
    },
  });

  try {
    const res = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello', voiceName: 'Kore', language: 'en-US' }),
    });
    assert.equal(res.status, 503);
    const body = (await res.json()) as { code: string; error: string };
    assert.equal(body.code, 'AI_NOT_CONFIGURED');
  } finally {
    await srv.close();
  }
});

test('POST /api/tts validates request body and serves binary WAV audio with no-store headers', async () => {
  let receivedArgs: {
    text: string;
    voiceName: string;
    language: string;
  } | null = null;

  const fakeWav = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'binary');

  const srv = await startTtsTestServer({
    ttsRateLimitMaxRequests: 2,
    ttsDeps: {
      getApiKey: () => 'test-key-placeholder',
      synthesizeSpeech: async ({ text, voiceName, language }) => {
        receivedArgs = { text, voiceName, language };
        return { audioBuffer: fakeWav, mimeType: 'audio/wav' };
      },
    },
  });

  try {
    // Reject empty text
    const badTextRes = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '   ', voiceName: 'Kore', language: 'en-US' }),
    });
    assert.equal(badTextRes.status, 400);
    assert.equal(((await badTextRes.json()) as { code: string }).code, 'INVALID_REQUEST');

    // Reject disallowed voice name
    const badVoiceRes = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello', voiceName: 'InvalidVoice', language: 'en-US' }),
    });
    assert.equal(badVoiceRes.status, 400);
    assert.equal(((await badVoiceRes.json()) as { code: string }).code, 'INVALID_REQUEST');

    //Wait — note badTextRes & badVoiceRes consumed the 2-request rate limit? Let's test rate limit explicitly below.
  } finally {
    await srv.close();
  }

  // Separate server instance for clean success + rate limit assertions
  const srv2 = await startTtsTestServer({
    ttsRateLimitMaxRequests: 2,
    ttsDeps: {
      getApiKey: () => 'test-key-placeholder',
      synthesizeSpeech: async ({ text, voiceName, language }) => {
        receivedArgs = { text, voiceName, language };
        return { audioBuffer: fakeWav, mimeType: 'audio/wav' };
      },
    },
  });

  try {
    const okRes = await fetch(`${srv2.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Systems are nominal.',
        voiceName: 'Zephyr',
        language: 'en-US',
      }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('content-type'), 'audio/wav');
    assert.equal(okRes.headers.get('cache-control'), 'no-store');
    const arrayBuf = await okRes.arrayBuffer();
    assert.deepEqual(Buffer.from(arrayBuf), fakeWav);
    assert.deepEqual(receivedArgs, {
      text: 'Systems are nominal.',
      voiceName: 'Zephyr',
      language: 'en-US',
    });

    const okRes2 = await fetch(`${srv2.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Second call.', voiceName: 'Kore' }),
    });
    assert.equal(okRes2.status, 200);

    // Third call exceeds per-IP TTS rate limit
    const rateLimitedRes = await fetch(`${srv2.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Third call.', voiceName: 'Kore' }),
    });
    assert.equal(rateLimitedRes.status, 429);
    const rateBody = (await rateLimitedRes.json()) as { code: string };
    assert.equal(rateBody.code, 'RATE_LIMIT_EXCEEDED');
  } finally {
    await srv2.close();
  }
});

test('POST /api/tts aborts upstream synthesis on timeout and client disconnect', async () => {
  let timeoutReason: unknown = null;
  const timeoutSrv = await startTtsTestServer({
    ttsDeps: {
      timeoutMs: 50,
      getApiKey: () => 'test-key-placeholder',
      synthesizeSpeech: ({ abortSignal }) =>
        new Promise((_resolve, reject) => {
          abortSignal.addEventListener(
            'abort',
            () => {
              timeoutReason = abortSignal.reason;
              reject(new Error('Timed out'));
            },
            { once: true }
          );
        }),
    },
  });

  try {
    const res = await fetch(`${timeoutSrv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Slow speech', voiceName: 'Kore' }),
    });
    assert.equal(res.status, 504);
    assert.equal(((await res.json()) as { code: string }).code, 'AI_TIMEOUT');
    assert.equal(timeoutReason, 'UPSTREAM_TIMEOUT');
  } finally {
    await timeoutSrv.close();
  }

  let disconnectReason: unknown = null;
  let signalReadyResolve: (() => void) | null = null;
  const signalReady = new Promise<void>((resolve) => {
    signalReadyResolve = resolve;
  });

  const disconnectSrv = await startTtsTestServer({
    ttsDeps: {
      timeoutMs: 5_000,
      getApiKey: () => 'test-key-placeholder',
      synthesizeSpeech: ({ abortSignal }) => {
        signalReadyResolve?.();
        return new Promise((_resolve, reject) => {
          abortSignal.addEventListener(
            'abort',
            () => {
              disconnectReason = abortSignal.reason;
              reject(new Error('Disconnected'));
            },
            { once: true }
          );
        });
      },
    },
  });

  try {
    const clientAbort = new AbortController();
    const fetchPromise = fetch(`${disconnectSrv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: clientAbort.signal,
      body: JSON.stringify({ text: 'Abort TTS', voiceName: 'Kore' }),
    }).catch(() => undefined);

    await signalReady;
    clientAbort.abort();
    await fetchPromise;
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(disconnectReason, 'CLIENT_DISCONNECTED');
  } finally {
    await disconnectSrv.close();
  }
});
