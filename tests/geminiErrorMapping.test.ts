import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApp, mapGeminiError } from '../server.ts';

test('mapGeminiError accurately classifies @google/genai ApiError JSON and network errors', () => {
  const invalidKeyErr = Object.assign(
    new Error(
      JSON.stringify({
        error: {
          code: 400,
          message: 'API key not valid. Please pass a valid API key.',
          status: 'INVALID_ARGUMENT',
          details: [{ reason: 'API_KEY_INVALID' }],
        },
      })
    ),
    { status: 400 }
  );
  assert.deepEqual(mapGeminiError(invalidKeyErr).code, 'AI_AUTH_ERROR');
  assert.equal(mapGeminiError(invalidKeyErr).status, 403);

  const badRequestErr = Object.assign(
    new Error(
      JSON.stringify({
        error: {
          code: 400,
          message: 'Invalid contents payload',
          status: 'INVALID_ARGUMENT',
        },
      })
    ),
    { status: 400 }
  );
  assert.equal(mapGeminiError(badRequestErr).code, 'AI_BAD_REQUEST');
  assert.equal(mapGeminiError(badRequestErr).status, 400);

  const quotaErr = Object.assign(
    new Error(
      JSON.stringify({
        error: {
          code: 429,
          message: 'Quota exceeded',
          status: 'RESOURCE_EXHAUSTED',
        },
      })
    ),
    { status: 429 }
  );
  assert.equal(mapGeminiError(quotaErr).code, 'AI_RATE_LIMIT');
  assert.equal(mapGeminiError(quotaErr).status, 429);

  const overloadedErr = Object.assign(
    new Error(
      JSON.stringify({
        error: {
          code: 503,
          message: 'The model is overloaded. Please try again later.',
          status: 'UNAVAILABLE',
        },
      })
    ),
    { status: 503 }
  );
  assert.equal(mapGeminiError(overloadedErr).code, 'AI_SERVICE_UNAVAILABLE');
  assert.equal(mapGeminiError(overloadedErr).status, 503);

  const internalErr = Object.assign(
    new Error(
      JSON.stringify({
        error: {
          code: 500,
          message: 'Internal error encountered.',
          status: 'INTERNAL',
        },
      })
    ),
    { status: 500 }
  );
  assert.equal(mapGeminiError(internalErr).code, 'AI_UPSTREAM_INTERNAL');
  assert.equal(mapGeminiError(internalErr).status, 502);

  const undiciNetErr = Object.assign(new TypeError('fetch failed'), {
    cause: { code: 'UND_ERR_CONNECT_TIMEOUT' },
  });
  assert.equal(mapGeminiError(undiciNetErr).code, 'AI_NETWORK_ERROR');
  assert.equal(mapGeminiError(undiciNetErr).status, 503);
});

test('API returns structured JSON for malformed JSON bodies, unknown /api routes, and 503 upstream failures', async () => {
  const { app, limiter } = createApp({
    rateLimitWindowMs: 60_000,
    rateLimitMaxRequests: 10,
    chatDeps: {
      getApiKey: () => 'test-key-placeholder',
      generateReply: async () => {
        throw Object.assign(
          new Error(
            JSON.stringify({
              error: {
                code: 503,
                message: 'The model is overloaded.',
                status: 'UNAVAILABLE',
              },
            })
          ),
          { status: 503 }
        );
      },
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Malformed JSON should return JSON 400 instead of Express HTML error page
    const badJsonRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-valid-json',
    });
    assert.equal(badJsonRes.status, 400);
    assert.match(badJsonRes.headers.get('content-type') ?? '', /application\/json/);
    const badJsonBody = (await badJsonRes.json()) as { code: string; error: string };
    assert.equal(badJsonBody.code, 'INVALID_JSON');

    // Unknown /api route should return JSON 404
    const notFoundRes = await fetch(`${baseUrl}/api/unknown-route`);
    assert.equal(notFoundRes.status, 404);
    assert.match(notFoundRes.headers.get('content-type') ?? '', /application\/json/);
    const notFoundBody = (await notFoundRes.json()) as { code: string };
    assert.equal(notFoundBody.code, 'NOT_FOUND');

    // Gemini 503 should return 503 AI_SERVICE_UNAVAILABLE
    const unavailableRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language: 'en-US',
        messages: [{ role: 'user', content: 'Hello' }],
      }),
    });
    assert.equal(unavailableRes.status, 503);
    const unavailableBody = (await unavailableRes.json()) as { code: string; error: string };
    assert.equal(unavailableBody.code, 'AI_SERVICE_UNAVAILABLE');
  } finally {
    limiter.dispose();
    server.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

