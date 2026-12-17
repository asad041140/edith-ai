import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildApiUrl,
  buildWebSocketUrl,
  normalizeApiBaseUrl,
} from '../src/utils/apiUrl.ts';

test('normalizeApiBaseUrl accepts valid http(s) origins and rejects invalid or unsafe values', () => {
  assert.equal(normalizeApiBaseUrl(undefined), '');
  assert.equal(normalizeApiBaseUrl(null), '');
  assert.equal(normalizeApiBaseUrl(''), '');
  assert.equal(normalizeApiBaseUrl('   '), '');
  assert.equal(normalizeApiBaseUrl('MY_APP_URL'), '');
  assert.equal(normalizeApiBaseUrl('MY_API_URL'), '');
  assert.equal(normalizeApiBaseUrl('https://MY_API_URL'), '');
  assert.equal(normalizeApiBaseUrl('not-a-url'), '');
  assert.equal(normalizeApiBaseUrl('javascript:alert(1)'), '');
  assert.equal(normalizeApiBaseUrl('ftp://backend.example.com'), '');
  assert.equal(normalizeApiBaseUrl('ws://backend.example.com'), '');
  assert.equal(normalizeApiBaseUrl('https://user:pass@backend.example.com'), '');
  assert.equal(normalizeApiBaseUrl('https://*.example.com'), '');

  assert.equal(
    normalizeApiBaseUrl('https://edith-api.onrender.com'),
    'https://edith-api.onrender.com'
  );
  assert.equal(
    normalizeApiBaseUrl('  https://edith-api.onrender.com///  '),
    'https://edith-api.onrender.com'
  );
  assert.equal(
    normalizeApiBaseUrl('http://localhost:3000/'),
    'http://localhost:3000'
  );
  assert.equal(
    normalizeApiBaseUrl('https://edith-api.onrender.com/subpath/'),
    'https://edith-api.onrender.com/subpath'
  );
});

test('buildApiUrl uses relative same-origin paths when unset and full URLs when VITE_API_BASE_URL is configured', () => {
  // Same-origin fallback (local dev & AI Studio Preview)
  assert.equal(buildApiUrl('/api/chat', ''), '/api/chat');
  assert.equal(buildApiUrl('api/health', null), '/api/health');

  // Split deployment (Vercel frontend -> Render backend)
  assert.equal(
    buildApiUrl('/api/chat', 'https://edith-api.onrender.com'),
    'https://edith-api.onrender.com/api/chat'
  );
  assert.equal(
    buildApiUrl('/api/tts', 'https://edith-api.onrender.com/'),
    'https://edith-api.onrender.com/api/tts'
  );
  assert.equal(
    buildApiUrl('api/live/ticket', 'https://edith-api.onrender.com/v1/'),
    'https://edith-api.onrender.com/v1/api/live/ticket'
  );
  // Malformed config degrades safely to same-origin path
  assert.equal(buildApiUrl('/api/chat', 'invalid-url'), '/api/chat');
});

test('buildWebSocketUrl derives wss/ws from VITE_API_BASE_URL or falls back to window location', () => {
  // Same-origin fallback
  assert.equal(
    buildWebSocketUrl('/api/live?ticket=abc', '', {
      protocol: 'https:',
      host: 'ais-dev.run.app',
    }),
    'wss://ais-dev.run.app/api/live?ticket=abc'
  );
  assert.equal(
    buildWebSocketUrl('/api/live?ticket=abc', '', {
      protocol: 'http:',
      host: 'localhost:3000',
    }),
    'ws://localhost:3000/api/live?ticket=abc'
  );

  // Split deployment (https -> wss, http -> ws)
  assert.equal(
    buildWebSocketUrl('/api/live?ticket=abc', 'https://edith-api.onrender.com/', {
      protocol: 'https:',
      host: 'edith-ai.vercel.app',
    }),
    'wss://edith-api.onrender.com/api/live?ticket=abc'
  );
  assert.equal(
    buildWebSocketUrl('/api/live?ticket=abc', 'http://127.0.0.1:4000', {
      protocol: 'https:',
      host: 'edith-ai.vercel.app',
    }),
    'ws://127.0.0.1:4000/api/live?ticket=abc'
  );
  assert.equal(
    buildWebSocketUrl('/api/live?ticket=abc', 'https://edith-api.onrender.com/edge/', {
      protocol: 'https:',
      host: 'edith-ai.vercel.app',
    }),
    'wss://edith-api.onrender.com/edge/api/live?ticket=abc'
  );
});
