import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApp, resolveTrustProxySetting } from '../server.ts';
import { InMemoryRateLimiter } from '../server/rateLimit.ts';

async function startTestServer(options: Parameters<typeof createApp>[0]) {
  const { app, limiter } = createApp(options);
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
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

async function withTrustProxyEnv<T>(
  value: string | undefined,
  fn: () => Promise<T>
): Promise<T> {
  const prev = process.env.TRUST_PROXY;
  if (value === undefined) {
    delete process.env.TRUST_PROXY;
  } else {
    process.env.TRUST_PROXY = value;
  }
  try {
    return await fn();
  } finally {
    if (prev === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = prev;
    }
  }
}

test('resolveTrustProxySetting defaults to false and only enables explicit numeric proxy hops', () => {
  assert.equal(resolveTrustProxySetting(undefined), false);
  assert.equal(resolveTrustProxySetting(''), false);
  assert.equal(resolveTrustProxySetting('   '), false);
  assert.equal(resolveTrustProxySetting('false'), false);
  assert.equal(resolveTrustProxySetting('FALSE'), false);
  assert.equal(resolveTrustProxySetting('0'), false);
  assert.equal(resolveTrustProxySetting('true'), false);
  assert.equal(resolveTrustProxySetting('-1'), false);
  assert.equal(resolveTrustProxySetting('1.5'), false);
  assert.equal(resolveTrustProxySetting('1abc'), false);
  assert.equal(resolveTrustProxySetting('invalid'), false);
  assert.equal(resolveTrustProxySetting('1'), 1);
  assert.equal(resolveTrustProxySetting('2'), 2);
  assert.equal(resolveTrustProxySetting(' 3 '), 3);
});

test('InMemoryRateLimiter tracks windows, enforces limits, and resets after expiry', () => {
  let fakeNow = 1_000_000;
  const limiter = new InMemoryRateLimiter({
    windowMs: 10_000,
    maxRequests: 2,
    now: () => fakeNow,
  });

  try {
    const r1 = limiter.check('198.51.100.1');
    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);

    const r2 = limiter.check('198.51.100.1');
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);

    const r3 = limiter.check('198.51.100.1');
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);
    assert.ok(r3.retryAfterSeconds >= 1);

    // Different IP remains unaffected
    const otherIp = limiter.check('198.51.100.2');
    assert.equal(otherIp.allowed, true);

    // Advance past window
    fakeNow += 10_001;
    limiter.pruneExpired();
    const afterReset = limiter.check('198.51.100.1');
    assert.equal(afterReset.allowed, true);
    assert.equal(afterReset.remaining, 1);
  } finally {
    limiter.dispose();
  }
});

test('POST /api/chat ignores spoofed X-Forwarded-For when TRUST_PROXY is unset or false', async () => {
  for (const envVal of [undefined, 'false']) {
    await withTrustProxyEnv(envVal, async () => {
      const srv = await startTestServer({
        rateLimitWindowMs: 60_000,
        rateLimitMaxRequests: 2,
        chatDeps: {
          getApiKey: () => 'test-key-placeholder',
          generateReply: async () => 'Hello from test stub',
        },
      });

      try {
        const payload = JSON.stringify({
          language: 'en-US',
          messages: [{ role: 'user', content: 'Hi' }],
        });

        // Two requests with distinct X-Forwarded-For values share direct IP 127.0.0.1
        for (const spoofedIp of ['203.0.113.10', '203.0.113.20']) {
          const res = await fetch(`${srv.baseUrl}/api/chat`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Forwarded-For': spoofedIp,
            },
            body: payload,
          });
          assert.equal(res.status, 200);
          assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
          assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
          assert.equal(res.headers.get('x-powered-by'), null);
        }

        // Third request with yet another spoofed X-Forwarded-For is still blocked
        const blocked = await fetch(`${srv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.30',
          },
          body: payload,
        });
        assert.equal(blocked.status, 429);
        assert.ok(blocked.headers.get('retry-after'));
        const blockedBody = (await blocked.json()) as { code: string; error: string };
        assert.equal(blockedBody.code, 'RATE_LIMIT_EXCEEDED');
      } finally {
        await srv.close();
      }
    });
  }
});

test('POST /api/chat enforces per-IP rate limiting using configured numeric TRUST_PROXY hops', async () => {
  await withTrustProxyEnv('1', async () => {
    const srv = await startTestServer({
      rateLimitWindowMs: 60_000,
      rateLimitMaxRequests: 2,
      chatDeps: {
        getApiKey: () => 'test-key-placeholder',
        generateReply: async () => 'Hello from test stub',
      },
    });

    try {
      const payload = JSON.stringify({
        language: 'en-US',
        messages: [{ role: 'user', content: 'Hi' }],
      });

      // Two requests from proxy client A succeed
      for (let i = 0; i < 2; i++) {
        const res = await fetch(`${srv.baseUrl}/api/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.10',
          },
          body: payload,
        });
        assert.equal(res.status, 200);
      }

      // Third request from proxy client A (even with forged leftmost header) is rate-limited
      const blocked = await fetch(`${srv.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.99, 203.0.113.10',
        },
        body: payload,
      });
      assert.equal(blocked.status, 429);
      const blockedBody = (await blocked.json()) as { code: string; error: string };
      assert.equal(blockedBody.code, 'RATE_LIMIT_EXCEEDED');

      // Request from proxy client B still succeeds
      const clientB = await fetch(`${srv.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.20',
        },
        body: payload,
      });
      assert.equal(clientB.status, 200);
    } finally {
      await srv.close();
    }
  });

  // Verify 2-hop proxy resolution resolves the 2nd rightmost hop
  await withTrustProxyEnv('2', async () => {
    const srv = await startTestServer({
      rateLimitWindowMs: 60_000,
      rateLimitMaxRequests: 1,
      chatDeps: {
        getApiKey: () => 'test-key-placeholder',
        generateReply: async () => 'Two-hop stub',
      },
    });

    try {
      const payload = JSON.stringify({
        language: 'en-US',
        messages: [{ role: 'user', content: 'Hi' }],
      });

      const first = await fetch(`${srv.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.50, 10.0.0.2',
        },
        body: payload,
      });
      assert.equal(first.status, 200);

      // Same client behind another upstream proxy IP still resolves to 203.0.113.50
      const second = await fetch(`${srv.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.50, 10.0.0.3',
        },
        body: payload,
      });
      assert.equal(second.status, 429);
    } finally {
      await srv.close();
    }
  });
});

test('POST /api/chat aborts upstream call on timeout and returns sanitized 504 error', async () => {
  let observedSignal: AbortSignal | null = null;

  const srv = await startTestServer({
    rateLimitWindowMs: 60_000,
    rateLimitMaxRequests: 10,
    chatDeps: {
      timeoutMs: 60,
      getApiKey: () => 'test-key-placeholder',
      generateReply: ({ abortSignal }) => {
        observedSignal = abortSignal;
        return new Promise((_resolve, reject) => {
          abortSignal.addEventListener(
            'abort',
            () => reject(new Error(`Aborted: ${String(abortSignal.reason)}`)),
            { once: true }
          );
        });
      },
    },
  });

  try {
    const res = await fetch(`${srv.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language: 'en-US',
        messages: [{ role: 'user', content: 'Slow query' }],
      }),
    });

    assert.equal(res.status, 504);
    const body = (await res.json()) as { code: string; error: string };
    assert.equal(body.code, 'AI_TIMEOUT');
    assert.ok(observedSignal !== null);
    assert.equal((observedSignal as AbortSignal).aborted, true);
    assert.equal((observedSignal as AbortSignal).reason, 'UPSTREAM_TIMEOUT');
  } finally {
    await srv.close();
  }
});

test('POST /api/chat aborts upstream call when client disconnects early', async () => {
  let upstreamAbortedReason: unknown = null;
  let signalReadyResolve: (() => void) | null = null;
  const signalReady = new Promise<void>((resolve) => {
    signalReadyResolve = resolve;
  });

  const srv = await startTestServer({
    rateLimitWindowMs: 60_000,
    rateLimitMaxRequests: 10,
    chatDeps: {
      timeoutMs: 5_000,
      getApiKey: () => 'test-key-placeholder',
      generateReply: ({ abortSignal }) => {
        signalReadyResolve?.();
        return new Promise((_resolve, reject) => {
          abortSignal.addEventListener(
            'abort',
            () => {
              upstreamAbortedReason = abortSignal.reason;
              reject(new Error('Client disconnected'));
            },
            { once: true }
          );
        });
      },
    },
  });

  try {
    const clientAbort = new AbortController();
    const fetchPromise = fetch(`${srv.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: clientAbort.signal,
      body: JSON.stringify({
        language: 'en-US',
        messages: [{ role: 'user', content: 'Abort me' }],
      }),
    }).catch(() => undefined);

    await signalReady;
    clientAbort.abort();
    await fetchPromise;

    // Allow close event propagation
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(upstreamAbortedReason, 'CLIENT_DISCONNECTED');
  } finally {
    await srv.close();
  }
});
