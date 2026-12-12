import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import type { LiveCallbacks, LiveServerMessage } from '@google/genai';
import { createApp } from '../server.ts';
import {
  DEFAULT_LIVE_VOICE,
  isUpgradeOriginAllowed,
  LIVE_MODEL_NAME,
  LiveTicketStore,
  parseClientLiveMessage,
  resolveConfiguredAppOrigin,
  resolveUpgradeClientIp,
  validateConversationId,
  validateLiveHistory,
  validateLiveVoiceName,
  type LiveSessionLike,
} from '../server/liveBridge.ts';

async function startLiveTestServer(options: Parameters<typeof createApp>[0]) {
  const { app, limiter, ttsLimiter, liveLimiter, ticketStore, attachLiveServer } =
    createApp(options);
  const httpServer = http.createServer(app);
  const bridge = attachLiveServer(httpServer, options?.liveDeps);

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = httpServer.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    wsBaseUrl,
    bridge,
    close: async () => {
      await bridge.closeAll();
      ticketStore.clear();
      limiter.dispose();
      ttsLimiter.dispose();
      liveLimiter.dispose();
      httpServer.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

test('Live validation helpers enforce strict input and frame constraints', () => {
  assert.equal(validateConversationId('conv_123-abc'), 'conv_123-abc');
  assert.equal(validateConversationId(''), null);
  assert.equal(validateConversationId('../etc/passwd'), null);
  assert.equal(validateConversationId('x'.repeat(81)), null);

  assert.equal(validateLiveVoiceName(undefined), DEFAULT_LIVE_VOICE);
  assert.equal(validateLiveVoiceName('Aoede'), 'Aoede');
  assert.equal(validateLiveVoiceName('Kore'), 'Kore');
  assert.equal(validateLiveVoiceName('UnknownVoice'), null);
  assert.equal(
    validateLiveVoiceName('Leda', new Set(['Aoede', 'Leda'])),
    'Leda'
  );

  const sanitizedHistory = validateLiveHistory([
    { role: 'user', content: 'Hi\x00 EDITH' },
    { role: 'system', content: 'should be ignored' },
    { role: 'assistant', content: 'Hello!' },
  ]);
  assert.deepEqual(sanitizedHistory, [
    { role: 'user', content: 'Hi EDITH' },
    { role: 'assistant', content: 'Hello!' },
  ]);

  assert.equal(parseClientLiveMessage('{bad').kind, 'invalid');
  assert.equal(parseClientLiveMessage(JSON.stringify({ type: 'audio', data: 'not*base64!' })).kind, 'invalid');
  assert.deepEqual(
    parseClientLiveMessage(JSON.stringify({ type: 'audio', data: 'AAAA' })),
    { kind: 'audio', data: 'AAAA' }
  );
  assert.deepEqual(
    parseClientLiveMessage(JSON.stringify({ type: 'text', text: 'Salaam EDITH' })),
    { kind: 'text', text: 'Salaam EDITH' }
  );
  assert.equal(parseClientLiveMessage(JSON.stringify({ type: 'ping' })).kind, 'ping');
});

test('LiveTicketStore enforces single-use consumption, TTL expiration, and IP binding', () => {
  let fakeNow = 50_000;
  const store = new LiveTicketStore(() => fakeNow);

  const t1 = store.issue({
    clientIp: '127.0.0.1',
    voiceName: 'Aoede',
    language: 'en-US',
    conversationId: 'conv-1',
    history: [],
  });

  // Wrong IP rejects AND burns the ticket
  assert.equal(store.consume(t1.id, '203.0.113.99'), null);
  assert.equal(store.consume(t1.id, '127.0.0.1'), null);

  const t2 = store.issue({
    clientIp: '127.0.0.1',
    voiceName: 'Aoede',
    language: 'en-US',
    conversationId: 'conv-1',
    history: [],
  });
  fakeNow += 31_000;
  assert.equal(store.consume(t2.id, '127.0.0.1'), null);

  const t3 = store.issue({
    clientIp: '127.0.0.1',
    voiceName: 'Aoede',
    language: 'en-US',
    conversationId: 'conv-1',
    history: [],
  });
  const consumed = store.consume(t3.id, '127.0.0.1');
  assert.ok(consumed);
  assert.equal(consumed.voiceName, 'Aoede');
  assert.equal(store.consume(t3.id, '127.0.0.1'), null);
});

test('Origin and proxy IP helpers reject cross-origin upgrades and spoofed headers', () => {
  assert.equal(
    resolveUpgradeClientIp(
      {
        headers: { 'x-forwarded-for': '203.0.113.88' },
        socket: { remoteAddress: '127.0.0.1' } as http.IncomingMessage['socket'],
      },
      false
    ),
    '127.0.0.1'
  );
  assert.equal(
    resolveUpgradeClientIp(
      {
        headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.88' },
        socket: { remoteAddress: '10.0.0.1' } as http.IncomingMessage['socket'],
      },
      1
    ),
    '203.0.113.88'
  );

  // Direct Host validation (no APP_URL)
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'localhost:3000', origin: 'http://localhost:3000' } },
      false,
      { appUrl: null }
    ),
    true
  );
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'localhost:3000', origin: 'https://evil.example' } },
      false,
      { appUrl: null }
    ),
    false
  );
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'localhost:3000', origin: 'null' } },
      false,
      { appUrl: null }
    ),
    false
  );
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { origin: 'https://ais-dev-preview.run.app' } },
      false,
      { appUrl: 'https://ais-dev-preview.run.app' }
    ),
    false
  );

  // Trusted proxy X-Forwarded-Host behavior preserved
  assert.equal(
    isUpgradeOriginAllowed(
      {
        headers: {
          host: 'localhost:3000',
          'x-forwarded-host': 'proxy.example.com',
          origin: 'https://proxy.example.com',
        },
      },
      1,
      { appUrl: null }
    ),
    true
  );

  // Untrusted X-Forwarded-Host must NOT be trusted when trustProxy is false
  assert.equal(
    isUpgradeOriginAllowed(
      {
        headers: {
          host: 'localhost:3000',
          'x-forwarded-host': 'spoofed.example.com',
          origin: 'https://spoofed.example.com',
        },
      },
      false,
      { appUrl: 'https://ais-dev-preview.run.app' }
    ),
    false
  );

  // Valid matching APP_URL Origin (with rewritten Host: localhost:3000)
  assert.equal(
    isUpgradeOriginAllowed(
      {
        headers: {
          host: 'localhost:3000',
          origin: 'https://ais-dev-preview.run.app',
        },
      },
      false,
      { appUrl: 'https://ais-dev-preview.run.app/some/path' }
    ),
    true
  );

  // Exact origin comparison: reject scheme mismatch, port mismatch, subdomain, and suffix spoof
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'localhost:3000', origin: 'http://ais-dev-preview.run.app' } },
      false,
      { appUrl: 'https://ais-dev-preview.run.app' }
    ),
    false
  );
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'localhost:3000', origin: 'https://ais-dev-preview.run.app:8443' } },
      false,
      { appUrl: 'https://ais-dev-preview.run.app' }
    ),
    false
  );
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'localhost:3000', origin: 'https://sub.ais-dev-preview.run.app' } },
      false,
      { appUrl: 'https://ais-dev-preview.run.app' }
    ),
    false
  );
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'localhost:3000', origin: 'https://ais-dev-preview.run.app.evil.com' } },
      false,
      { appUrl: 'https://ais-dev-preview.run.app' }
    ),
    false
  );

  // Missing, malformed, non-HTTP(S), credentialed, or placeholder APP_URL values are rejected
  assert.equal(resolveConfiguredAppOrigin(undefined), null);
  assert.equal(resolveConfiguredAppOrigin(null), null);
  assert.equal(resolveConfiguredAppOrigin('   '), null);
  assert.equal(resolveConfiguredAppOrigin('MY_APP_URL'), null);
  assert.equal(resolveConfiguredAppOrigin('https://MY_APP_URL'), null);
  assert.equal(resolveConfiguredAppOrigin('not-a-valid-url'), null);
  assert.equal(resolveConfiguredAppOrigin('ftp://ais-dev-preview.run.app'), null);
  assert.equal(resolveConfiguredAppOrigin('ws://ais-dev-preview.run.app'), null);
  assert.equal(resolveConfiguredAppOrigin('https://user:pass@ais-dev-preview.run.app'), null);
  assert.equal(
    resolveConfiguredAppOrigin('https://AIS-DEV-Preview.run.app/'),
    'https://ais-dev-preview.run.app'
  );
  assert.equal(
    isUpgradeOriginAllowed(
      { headers: { host: 'localhost:3000', origin: 'https://MY_APP_URL' } },
      false,
      { appUrl: 'https://MY_APP_URL' }
    ),
    false
  );
});

test('GET /api/live/voices and POST /api/live/ticket enforce config, validation, and rate limits', async () => {
  const noKeySrv = await startLiveTestServer({
    liveDeps: {
      getApiKey: () => null,
    },
  });
  try {
    const voicesRes = await fetch(`${noKeySrv.baseUrl}/api/live/voices`);
    assert.equal(voicesRes.status, 200);
    const voicesBody = (await voicesRes.json()) as {
      model: string;
      defaultVoice: string;
      apiVerified: boolean;
      voices: Array<{ id: string }>;
    };
    assert.equal(voicesBody.model, LIVE_MODEL_NAME);
    assert.equal(voicesBody.defaultVoice, 'Aoede');
    assert.equal(voicesBody.apiVerified, false);
    assert.ok(voicesBody.voices.some((v) => v.id === 'Aoede'));

    const ticketRes = await fetch(`${noKeySrv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv_1', voiceName: 'Aoede' }),
    });
    assert.equal(ticketRes.status, 503);
    assert.equal(((await ticketRes.json()) as { code: string }).code, 'AI_NOT_CONFIGURED');
  } finally {
    await noKeySrv.close();
  }

  const verifiedSrv = await startLiveTestServer({
    liveRateLimitMaxRequests: 2,
    liveDeps: {
      getApiKey: () => 'test-key-placeholder',
      listPrebuiltVoices: async () => [
        { id: 'Aoede', label: 'Aoede', description: 'Live default', verified: true },
        { id: 'Kore', label: 'Kore', description: 'Warm voice', verified: true },
      ],
    },
  });

  try {
    const voicesRes = await fetch(`${verifiedSrv.baseUrl}/api/live/voices`);
    const voicesBody = (await voicesRes.json()) as {
      apiVerified: boolean;
      voices: Array<{ id: string; verified: boolean }>;
    };
    assert.equal(voicesBody.apiVerified, true);
    assert.equal(voicesBody.voices.find((v) => v.id === 'Aoede')?.verified, true);

    const badConv = await fetch(`${verifiedSrv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: '../bad', voiceName: 'Aoede' }),
    });
    assert.equal(badConv.status, 400);

    // 2nd request hits rate limit count=2 (badConv counted as 1)
    const okTicket = await fetch(`${verifiedSrv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv_abc', voiceName: 'Aoede' }),
    });
    assert.equal(okTicket.status, 200);
    const ticketBody = (await okTicket.json()) as {
      ticket: string;
      model: string;
      voiceName: string;
    };
    assert.equal(ticketBody.model, LIVE_MODEL_NAME);
    assert.equal(ticketBody.voiceName, 'Aoede');
    assert.ok(ticketBody.ticket.length === 64);

    // 3rd request hits rate limit
    const rateLimited = await fetch(`${verifiedSrv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv_abc', voiceName: 'Aoede' }),
    });
    assert.equal(rateLimited.status, 429);
  } finally {
    await verifiedSrv.close();
  }
});

test('WebSocket /api/live rejects unauthorized upgrades and relays audio, transcripts, barge-in, and cleanup', async () => {
  const sentAudioChunks: Array<{ data: string; mimeType: string }> = [];
  const sentClientContent: unknown[] = [];
  let upstreamClosed = false;
  const captured: { callbacks: LiveCallbacks | null } = { callbacks: null };
  let capturedVoiceName = '';
  let capturedModel = '';

  const srv = await startLiveTestServer({
    liveRateLimitMaxRequests: 10,
    liveDeps: {
      getApiKey: () => 'test-key-placeholder',
      maxSessionsPerIp: 1,
      connectLiveSession: async ({ model, voiceName, callbacks }) => {
        capturedModel = model;
        capturedVoiceName = voiceName;
        captured.callbacks = callbacks;

        const session: LiveSessionLike = {
          sendRealtimeInput: (params) => {
            if (params.audio) {
              sentAudioChunks.push(params.audio);
            }
          },
          sendClientContent: (params) => {
            sentClientContent.push(params);
          },
          close: () => {
            upstreamClosed = true;
          },
        };

        setTimeout(() => {
          callbacks.onopen?.();
          callbacks.onmessage?.({
            setupComplete: {},
          } as unknown as LiveServerMessage);
        }, 10);

        return session;
      },
    },
  });

  try {
    // 1. Missing ticket fails upgrade handshake
    await assert.rejects(
      () =>
        new Promise<void>((resolve, reject) => {
          const badWs = new WebSocket(`${srv.wsBaseUrl}/api/live`);
          badWs.once('open', () => {
            badWs.close();
            resolve();
          });
          badWs.once('error', reject);
        })
    );

    // 2. Forged Origin fails upgrade handshake even with valid ticket
    const ticketRes1 = await fetch(`${srv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: 'conv_live_1',
        voiceName: 'Aoede',
        language: 'en-US',
        history: [{ role: 'user', content: 'Previous question' }],
      }),
    });
    assert.equal(ticketRes1.status, 200);
    const { ticket: forgedTicket } = (await ticketRes1.json()) as { ticket: string };

    await assert.rejects(
      () =>
        new Promise<void>((resolve, reject) => {
          const crossOriginWs = new WebSocket(
            `${srv.wsBaseUrl}/api/live?ticket=${forgedTicket}`,
            { headers: { Origin: 'https://malicious.example' } }
          );
          crossOriginWs.once('open', () => {
            crossOriginWs.close();
            resolve();
          });
          crossOriginWs.once('error', reject);
        })
    );

    // 3. Valid ticket connects, relays audio, barge-in, transcripts, GoAway, and cleans up
    const ticketRes2 = await fetch(`${srv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: 'conv_live_1',
        voiceName: 'Aoede',
        language: 'en-US',
        history: [{ role: 'user', content: 'Previous context' }],
      }),
    });
    assert.equal(ticketRes2.status, 200);
    const { ticket } = (await ticketRes2.json()) as { ticket: string };

    const receivedEvents: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`${srv.wsBaseUrl}/api/live?ticket=${ticket}`);

    await new Promise<void>((resolve, reject) => {
      ws.once('error', reject);
      ws.on('message', (raw) => {
        const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
        receivedEvents.push(parsed);
        if (parsed.type === 'ready') {
          resolve();
        }
      });
    });

    assert.equal(capturedModel, 'gemini-4-live');
    assert.equal(capturedVoiceName, 'Aoede');
    assert.ok(sentClientContent.length >= 1); // Context prefill sent

    // Per-IP active session cap (maxSessionsPerIp = 1) blocks a second concurrent connection
    const ticketResCap = await fetch(`${srv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv_live_1', voiceName: 'Aoede' }),
    });
    assert.equal(ticketResCap.status, 429);

    // Send 16kHz PCM16 audio chunk from client to bridge
    ws.send(JSON.stringify({ type: 'audio', data: 'AQIDBA==' }));
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(sentAudioChunks, [
      { data: 'AQIDBA==', mimeType: 'audio/pcm;rate=16000' },
    ]);

    // Simulate upstream Gemini Live output: input transcript, audio chunk, output transcript, barge-in, goAway, turnComplete
    captured.callbacks?.onmessage?.({
      serverContent: {
        inputTranscription: { text: 'Hello EDITH' },
        outputTranscription: { text: 'Hello, how can I help?' },
        modelTurn: {
          parts: [
            {
              inlineData: {
                data: 'AAAA',
                mimeType: 'audio/pcm;rate=24000',
              },
            },
          ],
        },
      },
    } as unknown as LiveServerMessage);

    captured.callbacks?.onmessage?.({
      serverContent: { interrupted: true },
    } as unknown as LiveServerMessage);

    captured.callbacks?.onmessage?.({
      goAway: { timeLeft: '5s' },
    } as unknown as LiveServerMessage);

    captured.callbacks?.onmessage?.({
      serverContent: { turnComplete: true },
    } as unknown as LiveServerMessage);

    await new Promise((r) => setTimeout(r, 30));

    assert.ok(receivedEvents.some((e) => e.type === 'input_transcript' && e.text === 'Hello EDITH'));
    assert.ok(receivedEvents.some((e) => e.type === 'output_transcript' && e.text === 'Hello, how can I help?'));
    assert.ok(receivedEvents.some((e) => e.type === 'audio' && e.mimeType === 'audio/pcm;rate=24000'));
    assert.ok(receivedEvents.some((e) => e.type === 'interrupted'));
    assert.ok(receivedEvents.some((e) => e.type === 'go_away' && e.timeLeft === '5s'));
    assert.ok(receivedEvents.some((e) => e.type === 'turn_complete'));

    // Client close cleanly closes upstream Gemini Live session
    ws.close(1000, 'Done');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(upstreamClosed, true);
  } finally {
    await srv.close();
  }
});

test('WebSocket /api/live allows configured APP_URL Origin with rewritten Host while rejecting wrong Origin', async () => {
  const prevAppUrl = process.env.APP_URL;
  process.env.APP_URL = 'https://ais-dev-preview.run.app';

  const srv = await startLiveTestServer({
    trustProxy: false,
    liveRateLimitMaxRequests: 10,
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
    // 1. Valid APP_URL Origin succeeds even when proxy Host is rewritten (127.0.0.1:<port>)
    const okTicketRes = await fetch(`${srv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv_preview_ok', voiceName: 'Aoede' }),
    });
    assert.equal(okTicketRes.status, 200);
    const { ticket: okTicket } = (await okTicketRes.json()) as { ticket: string };

    const ws = new WebSocket(`${srv.wsBaseUrl}/api/live?ticket=${okTicket}`, {
      headers: { Origin: 'https://ais-dev-preview.run.app' },
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('error', reject);
      ws.on('message', (raw) => {
        const parsed = JSON.parse(String(raw)) as { type?: string };
        if (parsed.type === 'ready') {
          resolve();
        }
      });
    });
    ws.close(1000, 'Done');

    // 2. Wrong Origin still rejected with HTTP 403 even with valid ticket and spoofed X-Forwarded-Host
    const badTicketRes = await fetch(`${srv.baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: 'conv_preview_bad', voiceName: 'Aoede' }),
    });
    assert.equal(badTicketRes.status, 200);
    const { ticket: badTicket } = (await badTicketRes.json()) as { ticket: string };

    const rejectedStatus = await new Promise<number>((resolve, reject) => {
      const badWs = new WebSocket(`${srv.wsBaseUrl}/api/live?ticket=${badTicket}`, {
        headers: {
          Origin: 'https://evil.example',
          'X-Forwarded-Host': 'evil.example',
        },
      });
      badWs.once('open', () => {
        badWs.close();
        reject(new Error('Expected cross-origin WebSocket upgrade to fail'));
      });
      badWs.once('unexpected-response', (_req, res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      badWs.once('error', () => {
        // Ignore expected handshake rejection error after unexpected-response
      });
    });
    assert.equal(rejectedStatus, 403);
  } finally {
    if (prevAppUrl === undefined) {
      delete process.env.APP_URL;
    } else {
      process.env.APP_URL = prevAppUrl;
    }
    await srv.close();
  }
});

