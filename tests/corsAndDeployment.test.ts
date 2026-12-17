import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { LiveServerMessage } from '@google/genai';
import { WebSocket } from 'ws';
import { createApp, resolveServerRuntimeMode } from '../server.ts';
import {
  isUpgradeOriginAllowed,
  resolveAllowedOrigins,
  type LiveSessionLike,
} from '../server/liveBridge.ts';

async function startCorsTestServer(options: Parameters<typeof createApp>[0]) {
  const { app, limiter, ttsLimiter, liveLimiter, ticketStore, attachLiveServer } =
    createApp(options);
  const server = http.createServer(app);
  const bridge = attachLiveServer(server);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    wsBaseUrl,
    close: async () => {
      limiter.dispose();
      ttsLimiter.dispose();
      liveLimiter.dispose();
      ticketStore.clear();
      await bridge.closeAll();
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

test('resolveServerRuntimeMode never starts Vite dev middleware in production even when dist/ is absent', () => {
  assert.equal(
    resolveServerRuntimeMode({ nodeEnv: 'production', distExists: false }),
    'prod-api-only'
  );
  assert.equal(
    resolveServerRuntimeMode({ nodeEnv: 'production', distExists: true }),
    'prod-static'
  );
  assert.equal(
    resolveServerRuntimeMode({ nodeEnv: 'development', distExists: false }),
    'dev-vite'
  );
  assert.equal(
    resolveServerRuntimeMode({ nodeEnv: undefined, distExists: true }),
    'dev-vite'
  );
});

test('resolveAllowedOrigins parses APP_URL and comma-separated CORS_ALLOWED_ORIGINS while rejecting wildcards and invalid entries', () => {
  const origins = resolveAllowedOrigins({
    appUrl: 'https://EDITH-AI.vercel.app/',
    corsAllowedOrigins:
      'https://custom.edith.example, *, https://*.vercel.app, MY_APP_URL, ftp://bad.example, http://localhost:5173/path',
  });

  assert.deepEqual(
    Array.from(origins).sort(),
    [
      'http://localhost:5173',
      'https://custom.edith.example',
      'https://edith-ai.vercel.app',
    ]
  );
});

test('HTTP CORS middleware handles preflight, allows exact APP_URL and CORS_ALLOWED_ORIGINS, and rejects unlisted origins without wildcard headers', async () => {
  const srv = await startCorsTestServer({
    trustProxy: false,
    rateLimitMaxRequests: 2,
    appUrl: 'https://edith-ai.vercel.app',
    corsAllowedOrigins: 'https://assistant.example.com, *, https://*.vercel.app',
    chatDeps: {
      getApiKey: () => 'test-key-placeholder',
      generateReply: async () => 'Verified CORS response',
    },
  });

  try {
    // 1. Preflight OPTIONS from APP_URL succeeds with 204 and exact origin (never *)
    const preflightApp = await fetch(`${srv.baseUrl}/api/chat`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://edith-ai.vercel.app',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type',
      },
    });
    assert.equal(preflightApp.status, 204);
    assert.equal(
      preflightApp.headers.get('access-control-allow-origin'),
      'https://edith-ai.vercel.app'
    );
    assert.ok(preflightApp.headers.get('vary')?.toLowerCase().includes('origin'));
    assert.equal(
      preflightApp.headers.get('access-control-allow-methods'),
      'GET, POST, OPTIONS'
    );
    assert.equal(
      preflightApp.headers.get('access-control-allow-headers'),
      'Content-Type'
    );

    // 2. Preflight OPTIONS from CORS_ALLOWED_ORIGINS also succeeds and does not burn rate limit
    const preflightExtra = await fetch(`${srv.baseUrl}/api/chat`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://assistant.example.com' },
    });
    assert.equal(preflightExtra.status, 204);
    assert.equal(
      preflightExtra.headers.get('access-control-allow-origin'),
      'https://assistant.example.com'
    );

    // 3. Actual POST /api/chat from allowed origins succeeds
    const chatRes1 = await fetch(`${srv.baseUrl}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://edith-ai.vercel.app',
      },
      body: JSON.stringify({
        language: 'en-US',
        messages: [{ role: 'user', content: 'Hello' }],
      }),
    });
    assert.equal(chatRes1.status, 200);
    assert.equal(
      chatRes1.headers.get('access-control-allow-origin'),
      'https://edith-ai.vercel.app'
    );

    const chatRes2 = await fetch(`${srv.baseUrl}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://assistant.example.com',
      },
      body: JSON.stringify({
        language: 'en-US',
        messages: [{ role: 'user', content: 'Hello again' }],
      }),
    });
    assert.equal(chatRes2.status, 200);
    assert.equal(
      chatRes2.headers.get('access-control-allow-origin'),
      'https://assistant.example.com'
    );

    // 4. Disallowed origins (including subdomain / suffix / null / wildcard attempts) are rejected with 403 and NO CORS header
    for (const badOrigin of [
      'https://evil.example',
      'https://sub.edith-ai.vercel.app',
      'https://edith-ai.vercel.app.evil.example',
      'http://edith-ai.vercel.app',
      'null',
    ]) {
      const rejectedPreflight = await fetch(`${srv.baseUrl}/api/chat`, {
        method: 'OPTIONS',
        headers: { Origin: badOrigin },
      });
      assert.equal(rejectedPreflight.status, 403);
      assert.equal(rejectedPreflight.headers.get('access-control-allow-origin'), null);

      const rejectedGet = await fetch(`${srv.baseUrl}/api/health`, {
        headers: { Origin: badOrigin },
      });
      assert.equal(rejectedGet.status, 403);
      assert.equal(rejectedGet.headers.get('access-control-allow-origin'), null);
      const body = (await rejectedGet.json()) as { code: string };
      assert.equal(body.code, 'ORIGIN_NOT_ALLOWED');
    }

    // 5. Same-origin local requests and origin-less health checks remain allowed
    const sameOriginHealth = await fetch(`${srv.baseUrl}/api/health`, {
      headers: { Origin: srv.baseUrl },
    });
    assert.equal(sameOriginHealth.status, 200);
    assert.equal(
      sameOriginHealth.headers.get('access-control-allow-origin'),
      srv.baseUrl
    );

    const noOriginHealth = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(noOriginHealth.status, 200);
    assert.equal(noOriginHealth.headers.get('access-control-allow-origin'), null);
  } finally {
    await srv.close();
  }
});

test('WebSocket /api/live enforces the exact same APP_URL and CORS_ALLOWED_ORIGINS allowlist', async () => {
  // Unit assertions for CORS_ALLOWED_ORIGINS matching and wildcard rejection
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'backend.onrender.com', origin: 'https://assistant.example.com' } },
      false,
      {
        appUrl: 'https://edith-ai.vercel.app',
        corsAllowedOrigins: 'https://assistant.example.com, https://*.vercel.app',
      }
    ),
    true
  );
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'backend.onrender.com', origin: 'https://other.vercel.app' } },
      false,
      {
        appUrl: 'https://edith-ai.vercel.app',
        corsAllowedOrigins: 'https://assistant.example.com, https://*.vercel.app, *',
      }
    ),
    false
  );

  // Live integration test over real HTTP + WebSocket server
  const srv = await startCorsTestServer({
    trustProxy: false,
    liveRateLimitMaxRequests: 10,
    appUrl: 'https://edith-ai.vercel.app',
    corsAllowedOrigins: 'https://assistant.example.com',
    liveDeps: {
      getApiKey: () => 'test-key-placeholder',
      connectLiveSession: async ({ callbacks }) => {
        const session: LiveSessionLike = {
          sendRealtimeInput: () => undefined,
          sendClientContent: () => undefined,
          close: () => undefined,
        };
        setTimeout(() => {
          callbacks.onopen?.();
          callbacks.onmessage?.({ setupComplete: {} } as unknown as LiveServerMessage);
        }, 10);
        return session;
      },
    },
  });

  try {
    // Allowed via CORS_ALLOWED_ORIGINS
    const okTicketRes = await fetch(`${srv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://assistant.example.com',
      },
      body: JSON.stringify({ conversationId: 'conv_cors_ws_ok', voiceName: 'Aoede' }),
    });
    assert.equal(okTicketRes.status, 200);
    assert.equal(
      okTicketRes.headers.get('access-control-allow-origin'),
      'https://assistant.example.com'
    );
    const { ticket } = (await okTicketRes.json()) as { ticket: string };

    const ws = new WebSocket(`${srv.wsBaseUrl}/api/live?ticket=${ticket}`, {
      headers: { Origin: 'https://assistant.example.com' },
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('error', reject);
      ws.on('message', (raw) => {
        const parsed = JSON.parse(String(raw)) as { type?: string };
        if (parsed.type === 'ready') resolve();
      });
    });
    ws.close(1000, 'Done');

    // Rejected WebSocket upgrade from unlisted origin
    const badTicketRes = await fetch(`${srv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv_cors_ws_bad', voiceName: 'Aoede' }),
    });
    assert.equal(badTicketRes.status, 200);
    const { ticket: badTicket } = (await badTicketRes.json()) as { ticket: string };

    const status = await new Promise<number>((resolve, reject) => {
      const badWs = new WebSocket(`${srv.wsBaseUrl}/api/live?ticket=${badTicket}`, {
        headers: { Origin: 'https://unlisted.vercel.app' },
      });
      badWs.once('open', () => {
        badWs.close();
        reject(new Error('Expected unlisted origin WebSocket upgrade to fail'));
      });
      badWs.once('unexpected-response', (_req, res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      badWs.once('error', () => {
        // Expected handshake rejection
      });
    });
    assert.equal(status, 403);
  } finally {
    await srv.close();
  }
});
