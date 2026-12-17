import crypto from 'crypto';
import type http from 'http';
import type { Duplex } from 'stream';
import {
  GoogleGenAI,
  Modality,
  type LiveCallbacks,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';

export const LIVE_MODEL_NAME = 'gemini-4-live';
export const DEFAULT_LIVE_VOICE = 'Aoede';
export const MAX_LIVE_AUDIO_BASE64_LEN = 131_072; // ~96KB decoded PCM per frame
export const MAX_WS_PAYLOAD_BYTES = 262_144; // 256KB max frame
export const MAX_LIVE_TEXT_LENGTH = 2000;
export const MAX_LIVE_HISTORY_TURNS = 12;
export const MAX_LIVE_HISTORY_CHARS = 800;
export const DEFAULT_LIVE_CONNECT_TIMEOUT_MS = 15_000;
export const DEFAULT_LIVE_IDLE_TIMEOUT_MS = 120_000;
export const DEFAULT_MAX_LIVE_SESSIONS = 20;
export const DEFAULT_MAX_LIVE_SESSIONS_PER_IP = 2;
const TICKET_TTL_MS = 30_000;
const HEARTBEAT_INTERVAL_MS = 25_000;
const MAX_AUDIO_FRAMES_PER_SECOND = 60;

export interface LiveVoiceOption {
  id: string;
  label: string;
  description: string;
  gender?: string;
  verified: boolean;
}

export const CURATED_LIVE_VOICES: ReadonlyArray<Omit<LiveVoiceOption, 'verified'>> = [
  {
    id: 'Aoede',
    label: 'Aoede (Default Live)',
    description: 'Warm, articulate, poised female conversational voice',
    gender: 'female',
  },
  {
    id: 'Kore',
    label: 'Kore',
    description: 'Mature, calm, confident female voice',
    gender: 'female',
  },
  {
    id: 'Zephyr',
    label: 'Zephyr',
    description: 'Bright, crisp, natural conversational voice',
    gender: 'female',
  },
  {
    id: 'Puck',
    label: 'Puck',
    description: 'Energetic, approachable conversational voice',
    gender: 'male',
  },
  {
    id: 'Charon',
    label: 'Charon',
    description: 'Deep, composed, informative voice',
    gender: 'male',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir',
    description: 'Expressive, clear conversational voice',
    gender: 'male',
  },
];

export interface LiveHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface LiveSessionTicket {
  id: string;
  clientIp: string;
  voiceName: string;
  language: string;
  conversationId: string;
  history: LiveHistoryTurn[];
  createdAt: number;
  expiresAt: number;
}

export interface LiveSessionLike {
  setupComplete?: unknown;
  sendRealtimeInput: (params: {
    audio?: { data: string; mimeType: string };
    audioStreamEnd?: boolean;
  }) => void;
  sendClientContent: (params: {
    turns?: Array<{ role: string; parts: Array<{ text: string }> }>;
    turnComplete?: boolean;
  }) => void;
  close: () => void;
}

export interface LiveBridgeDeps {
  getApiKey?: () => string | null;
  trustProxy?: boolean | number;
  connectLiveSession?: (params: {
    apiKey: string;
    model: string;
    voiceName: string;
    language: string;
    systemInstruction: string;
    callbacks: LiveCallbacks;
  }) => Promise<LiveSessionLike>;
  listPrebuiltVoices?: (apiKey: string) => Promise<LiveVoiceOption[]>;
  connectTimeoutMs?: number;
  idleTimeoutMs?: number;
  maxSessions?: number;
  maxSessionsPerIp?: number;
  appUrl?: string | null;
  corsAllowedOrigins?: string | null;
}

let cachedLiveClient: { apiKey: string; client: GoogleGenAI } | null = null;

export function getSharedLiveClient(apiKey: string): GoogleGenAI {
  if (cachedLiveClient && cachedLiveClient.apiKey === apiKey) {
    return cachedLiveClient.client;
  }
  // Live API (BidiGenerateContent) and /voices require v1beta (SDK 3.0+ defaults to v1).
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedLiveClient = { apiKey, client };
  return client;
}

export function sanitizeControlChars(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateConversationId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function validateLiveVoiceName(
  raw: unknown,
  allowedVoices?: ReadonlySet<string>
): string | null {
  if (raw === undefined || raw === null || raw === '') {
    return DEFAULT_LIVE_VOICE;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(trimmed)) {
    return null;
  }
  if (allowedVoices && allowedVoices.size > 0) {
    return allowedVoices.has(trimmed) ? trimmed : null;
  }
  return CURATED_LIVE_VOICES.some((v) => v.id === trimmed) ? trimmed : null;
}

export function validateLiveHistory(raw: unknown): LiveHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const sliced = raw.slice(-MAX_LIVE_HISTORY_TURNS);
  const valid: LiveHistoryTurn[] = [];
  for (const item of sliced) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    if (candidate.role !== 'user' && candidate.role !== 'assistant') continue;
    if (typeof candidate.content !== 'string') continue;
    const cleaned = sanitizeControlChars(candidate.content);
    if (!cleaned) continue;
    valid.push({
      role: candidate.role,
      content: cleaned.slice(0, MAX_LIVE_HISTORY_CHARS),
    });
  }
  return valid;
}

export function buildEdithLiveSystemInstruction(language: string): string {
  return [
    'You are EDITH AI, an intelligent, friendly, calm, and professional personal AI assistant.',
    'Keep spoken responses concise, clear, natural, and directly helpful for real-time voice conversation.',
    'Avoid markdown syntax, bullet symbols, or verbose monologues unless specifically asked for detail.',
    `The user's selected locale is ${language}. Support both English and Roman Urdu naturally: if the user speaks in English, reply in clear English; if the user speaks in Roman Urdu or mixes Urdu with English, respond naturally in polite, easy-to-follow Roman Urdu or matching mixed phrasing.`,
    'Maintain a warm, respectful, intelligent assistant tone without romantic or overly casual slang.',
  ].join(' ');
}

export function resolveUpgradeClientIp(
  req: Pick<http.IncomingMessage, 'headers' | 'socket'>,
  trustProxy: boolean | number
): string {
  const socketIp = (req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');
  if (typeof trustProxy === 'number' && trustProxy > 0) {
    const xff = req.headers['x-forwarded-for'];
    const rawHeader = Array.isArray(xff) ? xff[0] : xff;
    if (typeof rawHeader === 'string' && rawHeader.trim()) {
      const hops = rawHeader
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      if (hops.length > 0) {
        // With N trusted proxies, client IP sits at hops[hops.length - N] (clamped to 0)
        const targetIndex = Math.max(0, hops.length - trustProxy);
        return hops[targetIndex].replace(/^::ffff:/, '');
      }
    }
  }
  return socketIp;
}

export interface OriginPolicyOptions {
  appUrl?: string | null;
  corsAllowedOrigins?: string | null;
}

export interface RequestOriginEvaluation {
  present: boolean;
  allowed: boolean;
  normalizedOrigin: string | null;
}

const PLACEHOLDER_ORIGIN_VALUES = new Set(['MY_APP_URL', 'MY_API_URL']);

export function resolveConfiguredAppOrigin(rawAppUrl?: string | null): string | null {
  const trimmed = rawAppUrl?.trim();
  if (
    !trimmed ||
    trimmed.includes('*') ||
    PLACEHOLDER_ORIGIN_VALUES.has(trimmed.toUpperCase())
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (
    !parsed.host ||
    parsed.hostname.includes('*') ||
    PLACEHOLDER_ORIGIN_VALUES.has(parsed.hostname.toUpperCase()) ||
    parsed.username ||
    parsed.password
  ) {
    return null;
  }

  return parsed.origin.toLowerCase();
}

export function resolveAllowedOrigins(options?: OriginPolicyOptions): Set<string> {
  const allowed = new Set<string>();

  const rawAppUrl =
    options && 'appUrl' in options ? options.appUrl : process.env.APP_URL;
  const appOrigin = resolveConfiguredAppOrigin(rawAppUrl);
  if (appOrigin) {
    allowed.add(appOrigin);
  }

  const rawCorsOrigins =
    options && 'corsAllowedOrigins' in options
      ? options.corsAllowedOrigins
      : process.env.CORS_ALLOWED_ORIGINS;
  if (typeof rawCorsOrigins === 'string' && rawCorsOrigins.trim()) {
    for (const candidate of rawCorsOrigins.split(',')) {
      const origin = resolveConfiguredAppOrigin(candidate);
      if (origin) {
        allowed.add(origin);
      }
    }
  }

  return allowed;
}

export function evaluateRequestOrigin(
  req: Pick<http.IncomingMessage, 'headers'>,
  trustProxy: boolean | number,
  options?: OriginPolicyOptions
): RequestOriginEvaluation {
  const originHeader = req.headers.origin;
  if (originHeader === undefined) {
    // Non-browser / server-to-server request without an Origin header
    return { present: false, allowed: true, normalizedOrigin: null };
  }
  if (
    typeof originHeader !== 'string' ||
    !originHeader ||
    originHeader === 'null' ||
    originHeader.includes('*')
  ) {
    return { present: true, allowed: false, normalizedOrigin: null };
  }
  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    return { present: true, allowed: false, normalizedOrigin: null };
  }
  if (
    (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') ||
    !originUrl.host ||
    originUrl.hostname.includes('*') ||
    originUrl.username ||
    originUrl.password
  ) {
    return { present: true, allowed: false, normalizedOrigin: null };
  }

  let expectedHost: string | undefined;
  if (typeof trustProxy === 'number' && trustProxy > 0) {
    const forwardedHost = req.headers['x-forwarded-host'];
    const rawForwarded = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost;
    if (typeof rawForwarded === 'string' && rawForwarded.trim()) {
      expectedHost = rawForwarded.split(',')[0].trim();
    }
  }
  if (!expectedHost && typeof req.headers.host === 'string') {
    expectedHost = req.headers.host.trim();
  }
  if (!expectedHost) {
    return { present: true, allowed: false, normalizedOrigin: null };
  }

  const normalizedOrigin = originUrl.origin.toLowerCase();
  if (originUrl.host.toLowerCase() === expectedHost.toLowerCase()) {
    return { present: true, allowed: true, normalizedOrigin };
  }

  const allowedOrigins = resolveAllowedOrigins(options);
  if (allowedOrigins.has(normalizedOrigin)) {
    return { present: true, allowed: true, normalizedOrigin };
  }

  return { present: true, allowed: false, normalizedOrigin: null };
}

export function isUpgradeOriginAllowed(
  req: Pick<http.IncomingMessage, 'headers'>,
  trustProxy: boolean | number,
  options?: OriginPolicyOptions
): boolean {
  return evaluateRequestOrigin(req, trustProxy, options).allowed;
}

export function parseClientLiveMessage(rawData: string):
  | { kind: 'audio'; data: string }
  | { kind: 'audio_end' }
  | { kind: 'text'; text: string }
  | { kind: 'ping' }
  | { kind: 'invalid'; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    return { kind: 'invalid', reason: 'Malformed JSON payload.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { kind: 'invalid', reason: 'Message must be a JSON object.' };
  }

  const msg = parsed as Record<string, unknown>;
  if (msg.type === 'audio') {
    if (typeof msg.data !== 'string' || msg.data.length === 0) {
      return { kind: 'invalid', reason: 'Missing audio data.' };
    }
    if (msg.data.length > MAX_LIVE_AUDIO_BASE64_LEN) {
      return { kind: 'invalid', reason: 'Audio chunk exceeds size limit.' };
    }
    if (!/^[A-Za-z0-9+/=]+$/.test(msg.data)) {
      return { kind: 'invalid', reason: 'Audio payload must be base64 encoded.' };
    }
    return { kind: 'audio', data: msg.data };
  }

  if (msg.type === 'audio_end') {
    return { kind: 'audio_end' };
  }

  if (msg.type === 'text') {
    if (typeof msg.text !== 'string') {
      return { kind: 'invalid', reason: 'Text message must be a string.' };
    }
    const cleaned = sanitizeControlChars(msg.text);
    if (!cleaned || cleaned.length > MAX_LIVE_TEXT_LENGTH) {
      return { kind: 'invalid', reason: 'Text message length invalid.' };
    }
    return { kind: 'text', text: cleaned };
  }

  if (msg.type === 'ping') {
    return { kind: 'ping' };
  }

  return { kind: 'invalid', reason: 'Unsupported message type.' };
}

export function mapLiveErrorMessage(err: unknown): {
  code: string;
  message: string;
  recoverable: boolean;
} {
  const raw =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message ?? '')
      : String(err ?? '');
  const upper = raw.toUpperCase();

  if (
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('UNAUTHENTICATED')
  ) {
    return {
      code: 'AI_AUTH_ERROR',
      message:
        'Gemini Live authentication failed on the server. Check GEMINI_API_KEY in Settings > Secrets.',
      recoverable: false,
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('QUOTA') || upper.includes('429')) {
    return {
      code: 'AI_RATE_LIMIT',
      message:
        'Gemini Live rate limit or quota reached. Falling back or try again shortly.',
      recoverable: true,
    };
  }
  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return {
      code: 'LIVE_MODEL_UNAVAILABLE',
      message:
        'The configured Gemini Live model is unavailable right now. Neural Voice mode remains available.',
      recoverable: false,
    };
  }
  if (upper.includes('TIMEOUT') || upper.includes('ABORT')) {
    return {
      code: 'LIVE_TIMEOUT',
      message: 'Gemini Live connection timed out. Attempting to reconnect or use Neural Voice.',
      recoverable: true,
    };
  }
  return {
    code: 'LIVE_CONNECTION_ERROR',
    message: 'Gemini Live session encountered an error. You can reconnect or use Neural Voice mode.',
    recoverable: true,
  };
}

export class LiveTicketStore {
  private readonly tickets = new Map<string, LiveSessionTicket>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  issue(params: {
    clientIp: string;
    voiceName: string;
    language: string;
    conversationId: string;
    history: LiveHistoryTurn[];
  }): LiveSessionTicket {
    this.pruneExpired();
    const createdAt = this.now();
    const ticket: LiveSessionTicket = {
      id: crypto.randomBytes(32).toString('hex'),
      clientIp: params.clientIp,
      voiceName: params.voiceName,
      language: params.language,
      conversationId: params.conversationId,
      history: params.history,
      createdAt,
      expiresAt: createdAt + TICKET_TTL_MS,
    };
    this.tickets.set(ticket.id, ticket);
    return ticket;
  }

  consume(ticketId: string, clientIp: string): LiveSessionTicket | null {
    this.pruneExpired();
    const ticket = this.tickets.get(ticketId);
    if (!ticket) {
      return null;
    }
    // Single-use consumption regardless of IP check result
    this.tickets.delete(ticketId);
    if (ticket.expiresAt < this.now()) {
      return null;
    }
    if (ticket.clientIp !== clientIp) {
      return null;
    }
    return ticket;
  }

  pruneExpired(): void {
    const current = this.now();
    for (const [key, ticket] of this.tickets.entries()) {
      if (ticket.expiresAt < current) {
        this.tickets.delete(key);
      }
    }
  }

  clear(): void {
    this.tickets.clear();
  }
}

export class LiveVoiceCatalog {
  private cachedAt = 0;
  private cachedVoices: LiveVoiceOption[] | null = null;
  private readonly cacheTtlMs = 5 * 60_000;

  async getVoices(
    apiKey: string | null,
    fetcher?: (apiKey: string) => Promise<LiveVoiceOption[]>
  ): Promise<{ voices: LiveVoiceOption[]; apiVerified: boolean }> {
    const now = Date.now();
    if (this.cachedVoices && now - this.cachedAt < this.cacheTtlMs) {
      return {
        voices: this.cachedVoices,
        apiVerified: this.cachedVoices.some((v) => v.verified),
      };
    }

    if (!apiKey) {
      return {
        voices: CURATED_LIVE_VOICES.map((v) => ({ ...v, verified: false })),
        apiVerified: false,
      };
    }

    try {
      const remoteVoices = fetcher
        ? await fetcher(apiKey)
        : await this.fetchFromGeminiApi(apiKey);

      if (remoteVoices.length > 0) {
        const byId = new Map<string, LiveVoiceOption>();
        const seenLower = new Set<string>();

        for (const curated of CURATED_LIVE_VOICES) {
          const lowerId = curated.id.toLowerCase();
          const matched = remoteVoices.find(
            (rv) => rv.id.toLowerCase() === lowerId
          );
          if (matched) {
            seenLower.add(lowerId);
            byId.set(curated.id, {
              id: curated.id,
              label: curated.label,
              description: curated.description || matched.description,
              gender: curated.gender || matched.gender,
              verified: true,
            });
          }
        }

        // Append additional core prebuilt Gemini voices (excluding hyphenated regional catalog IDs)
        for (const rv of remoteVoices) {
          if (byId.size >= 16) break;
          const lowerId = rv.id.toLowerCase();
          if (rv.id.includes('-') || seenLower.has(lowerId)) continue;
          seenLower.add(lowerId);
          byId.set(rv.id, { ...rv, verified: true });
        }

        // Keep curated defaults selectable even if paginated catalog omits them
        for (const curated of CURATED_LIVE_VOICES) {
          const lowerId = curated.id.toLowerCase();
          if (!seenLower.has(lowerId)) {
            seenLower.add(lowerId);
            byId.set(curated.id, { ...curated, verified: false });
          }
        }

        const merged = Array.from(byId.values());
        this.cachedVoices = merged;
        this.cachedAt = now;
        return { voices: merged, apiVerified: merged.some((v) => v.verified) };
      }
    } catch {
      // Fall back to curated voice definitions cleanly
    }

    return {
      voices: CURATED_LIVE_VOICES.map((v) => ({ ...v, verified: false })),
      apiVerified: false,
    };
  }

  getAllowedVoiceSet(): Set<string> {
    const set = new Set<string>(CURATED_LIVE_VOICES.map((v) => v.id));
    if (this.cachedVoices) {
      for (const v of this.cachedVoices) {
        set.add(v.id);
      }
    }
    return set;
  }

  private async fetchFromGeminiApi(apiKey: string): Promise<LiveVoiceOption[]> {
    const client = getSharedLiveClient(apiKey);
    const results: LiveVoiceOption[] = [];
    let pageToken: string | undefined;

    for (let page = 0; page < 8; page++) {
      const res = await client.voices.list({
        type: ['prebuilt'],
        page_size: 100,
        ...(pageToken ? { page_token: pageToken } : {}),
      });
      const list = res.voices ?? [];
      for (const item of list) {
        const id = typeof item.id === 'string' ? item.id.trim() : '';
        if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) continue;
        results.push({
          id,
          label: item.display_name || id,
          description: item.description || 'Prebuilt Gemini Live voice',
          gender: item.gender,
          verified: true,
        });
      }
      if (!res.next_page_token) break;
      pageToken = res.next_page_token;
    }

    return results;
  }
}

export function attachLiveWebSocketServer(
  httpServer: http.Server,
  deps: LiveBridgeDeps & { ticketStore: LiveTicketStore }
) {
  const trustProxy = deps.trustProxy ?? false;
  const connectTimeoutMs = deps.connectTimeoutMs ?? DEFAULT_LIVE_CONNECT_TIMEOUT_MS;
  const idleTimeoutMs = deps.idleTimeoutMs ?? DEFAULT_LIVE_IDLE_TIMEOUT_MS;
  const maxSessions = deps.maxSessions ?? DEFAULT_MAX_LIVE_SESSIONS;
  const maxSessionsPerIp = deps.maxSessionsPerIp ?? DEFAULT_MAX_LIVE_SESSIONS_PER_IP;
  const getApiKey = deps.getApiKey ?? (() => null);

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  const activeSockets = new Set<WebSocket>();
  const activeSessionsByIp = new Map<string, number>();

  const getTotalActiveSessions = () => activeSockets.size;
  const getIpActiveSessions = (ip: string) => activeSessionsByIp.get(ip) ?? 0;

  const incrementIpSession = (ip: string) => {
    activeSessionsByIp.set(ip, getIpActiveSessions(ip) + 1);
  };
  const decrementIpSession = (ip: string) => {
    const current = getIpActiveSessions(ip);
    if (current <= 1) {
      activeSessionsByIp.delete(ip);
    } else {
      activeSessionsByIp.set(ip, current - 1);
    }
  };

  const rejectUpgrade = (socket: Duplex, statusLine: string, reason: string) => {
    try {
      socket.write(
        `HTTP/1.1 ${statusLine}\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n${reason}`
      );
    } catch {
      // Ignore write failures on broken socket
    }
    socket.destroy();
  };

  const connectLiveSession =
    deps.connectLiveSession ??
    (async ({ apiKey, model, voiceName, systemInstruction, callbacks }) => {
      const liveAi = getSharedLiveClient(apiKey);
      const session: Session = await liveAi.live.connect({
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction,
        },
        callbacks,
      });
      return session as unknown as LiveSessionLike;
    });

  const handleUpgrade = (
    req: http.IncomingMessage,
    socket: Duplex,
    head: Buffer
  ) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      rejectUpgrade(socket, '400 Bad Request', 'Invalid request URL.');
      return;
    }

    if (parsedUrl.pathname !== '/api/live') {
      return;
    }

    const originOptions: OriginPolicyOptions = {
      ...('appUrl' in deps ? { appUrl: deps.appUrl } : {}),
      ...('corsAllowedOrigins' in deps ? { corsAllowedOrigins: deps.corsAllowedOrigins } : {}),
    };
    if (!isUpgradeOriginAllowed(req, trustProxy, originOptions)) {
      rejectUpgrade(socket, '403 Forbidden', 'Origin not permitted.');
      return;
    }

    const clientIp = resolveUpgradeClientIp(req, trustProxy);
    const ticketParam = parsedUrl.searchParams.get('ticket') ?? '';
    const ticket = deps.ticketStore.consume(ticketParam, clientIp);
    if (!ticket) {
      rejectUpgrade(socket, '401 Unauthorized', 'Invalid or expired Live session ticket.');
      return;
    }

    if (
      getTotalActiveSessions() >= maxSessions ||
      getIpActiveSessions(clientIp) >= maxSessionsPerIp
    ) {
      rejectUpgrade(socket, '429 Too Many Requests', 'Too many active Live sessions.');
      return;
    }

    const apiKey = getApiKey();
    if (!apiKey) {
      rejectUpgrade(socket, '503 Service Unavailable', 'Server AI key is not configured.');
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, ticket, apiKey);
    });
  };

  httpServer.on('upgrade', handleUpgrade);

  wss.on(
    'connection',
    async (
      clientWs: WebSocket,
      _req: http.IncomingMessage,
      ticket: LiveSessionTicket,
      apiKey: string
    ) => {
      activeSockets.add(clientWs);
      incrementIpSession(ticket.clientIp);

      let closed = false;
      let upstreamSession: LiveSessionLike | null = null;
      let connectTimer: ReturnType<typeof setTimeout> | null = null;
      let idleTimer: ReturnType<typeof setTimeout> | null = null;
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
      let isAlive = true;
      let malformedCount = 0;
      let audioFramesInCurrentSec = 0;
      let audioWindowStartMs = Date.now();
      let readySent = false;

      const sendJson = (payload: Record<string, unknown>) => {
        if (closed || clientWs.readyState !== WebSocket.OPEN) return;
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // Ignore send errors on closing socket
        }
      };

      const cleanup = (closeCode = 1000, closeReason = 'Session closed') => {
        if (closed) return;
        closed = true;

        activeSockets.delete(clientWs);
        decrementIpSession(ticket.clientIp);

        if (connectTimer) {
          clearTimeout(connectTimer);
          connectTimer = null;
        }
        if (idleTimer) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }

        if (upstreamSession) {
          const s = upstreamSession;
          upstreamSession = null;
          try {
            s.close();
          } catch {
            // Ignore upstream close failures
          }
        }

        if (
          clientWs.readyState === WebSocket.OPEN ||
          clientWs.readyState === WebSocket.CONNECTING
        ) {
          try {
            clientWs.close(closeCode, closeReason.slice(0, 120));
          } catch {
            // Ignore client close errors
          }
        }
      };

      const resetIdleTimer = () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          sendJson({
            type: 'error',
            code: 'LIVE_IDLE_TIMEOUT',
            message: 'Gemini Live session closed due to inactivity.',
            recoverable: true,
          });
          cleanup(1000, 'Idle timeout');
        }, idleTimeoutMs);
        if (typeof idleTimer.unref === 'function') {
          idleTimer.unref();
        }
      };

      resetIdleTimer();

      clientWs.on('pong', () => {
        isAlive = true;
      });

      heartbeatTimer = setInterval(() => {
        if (closed) return;
        if (!isAlive) {
          cleanup(1001, 'Heartbeat timeout');
          return;
        }
        isAlive = false;
        try {
          clientWs.ping();
        } catch {
          cleanup(1001, 'Heartbeat error');
        }
      }, HEARTBEAT_INTERVAL_MS);
      if (typeof heartbeatTimer.unref === 'function') {
        heartbeatTimer.unref();
      }

      clientWs.on('close', () => {
        cleanup(1000, 'Client disconnected');
      });

      clientWs.on('error', () => {
        cleanup(1011, 'WebSocket transport error');
      });

      clientWs.on('message', (rawData, isBinary) => {
        if (closed) return;
        resetIdleTimer();

        if (isBinary) {
          malformedCount += 1;
          sendJson({
            type: 'error',
            code: 'INVALID_WS_MESSAGE',
            message: 'Binary frames are not accepted; send JSON control or PCM payloads.',
            recoverable: true,
          });
          if (malformedCount >= 5) {
            cleanup(1008, 'Too many invalid messages');
          }
          return;
        }

        const textPayload =
          typeof rawData === 'string'
            ? rawData
            : Buffer.isBuffer(rawData)
              ? rawData.toString('utf8')
              : Array.isArray(rawData)
                ? Buffer.concat(rawData).toString('utf8')
                : Buffer.from(rawData).toString('utf8');

        const parsed = parseClientLiveMessage(textPayload);
        if (parsed.kind === 'invalid') {
          malformedCount += 1;
          sendJson({
            type: 'error',
            code: 'INVALID_WS_MESSAGE',
            message: parsed.reason,
            recoverable: true,
          });
          if (malformedCount >= 5) {
            cleanup(1008, 'Repeated invalid messages');
          }
          return;
        }

        if (parsed.kind === 'ping') {
          sendJson({ type: 'pong' });
          return;
        }

        if (!upstreamSession) {
          sendJson({
            type: 'error',
            code: 'LIVE_NOT_READY',
            message: 'Gemini Live session is still initializing.',
            recoverable: true,
          });
          return;
        }

        try {
          if (parsed.kind === 'audio') {
            const now = Date.now();
            if (now - audioWindowStartMs >= 1000) {
              audioWindowStartMs = now;
              audioFramesInCurrentSec = 0;
            }
            audioFramesInCurrentSec += 1;
            if (audioFramesInCurrentSec > MAX_AUDIO_FRAMES_PER_SECOND) {
              sendJson({
                type: 'error',
                code: 'AUDIO_RATE_EXCEEDED',
                message: 'Audio frame rate exceeded limit.',
                recoverable: true,
              });
              return;
            }
            upstreamSession.sendRealtimeInput({
              audio: {
                data: parsed.data,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } else if (parsed.kind === 'audio_end') {
            upstreamSession.sendRealtimeInput({ audioStreamEnd: true });
          } else if (parsed.kind === 'text') {
            upstreamSession.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: parsed.text }] }],
              turnComplete: true,
            });
          }
        } catch (sendErr) {
          const mapped = mapLiveErrorMessage(sendErr);
          sendJson({
            type: 'error',
            code: mapped.code,
            message: mapped.message,
            recoverable: mapped.recoverable,
          });
        }
      });

      const sendReadyOnce = () => {
        if (readySent || closed) return;
        readySent = true;

        if (upstreamSession && ticket.history.length > 0) {
          try {
            upstreamSession.sendClientContent({
              turns: ticket.history.map((turn) => ({
                role: turn.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: turn.content }],
              })),
              turnComplete: false,
            });
          } catch {
            // Non-fatal if context prefill fails; continue live session
          }
        }

        sendJson({
          type: 'ready',
          model: LIVE_MODEL_NAME,
          voiceName: ticket.voiceName,
          conversationId: ticket.conversationId,
        });
      };

      connectTimer = setTimeout(() => {
        if (!readySent && !closed) {
          sendJson({
            type: 'error',
            code: 'LIVE_CONNECT_TIMEOUT',
            message: 'Timed out waiting for Gemini Live session initialization.',
            recoverable: true,
          });
          cleanup(1011, 'Upstream connect timeout');
        }
      }, connectTimeoutMs);
      if (typeof connectTimer.unref === 'function') {
        connectTimer.unref();
      }

      try {
        const session = await connectLiveSession({
          apiKey,
          model: LIVE_MODEL_NAME,
          voiceName: ticket.voiceName,
          language: ticket.language,
          systemInstruction: buildEdithLiveSystemInstruction(ticket.language),
          callbacks: {
            onopen: () => {
              if (closed) return;
              resetIdleTimer();
            },
            onmessage: (message: LiveServerMessage) => {
              if (closed) return;
              resetIdleTimer();

              if (message.setupComplete) {
                if (connectTimer) {
                  clearTimeout(connectTimer);
                  connectTimer = null;
                }
                sendReadyOnce();
              }

              const serverContent = message.serverContent;
              if (serverContent?.interrupted) {
                sendJson({ type: 'interrupted' });
              }

              if (serverContent?.inputTranscription?.text) {
                sendJson({
                  type: 'input_transcript',
                  text: serverContent.inputTranscription.text,
                });
              }

              if (serverContent?.outputTranscription?.text) {
                sendJson({
                  type: 'output_transcript',
                  text: serverContent.outputTranscription.text,
                });
              }

              const parts = serverContent?.modelTurn?.parts ?? [];
              for (const part of parts) {
                if (part.inlineData?.data) {
                  sendJson({
                    type: 'audio',
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                  });
                }
              }

              if (serverContent?.turnComplete || serverContent?.generationComplete) {
                sendJson({ type: 'turn_complete' });
              }

              if (message.goAway) {
                sendJson({
                  type: 'go_away',
                  timeLeft: message.goAway.timeLeft ?? null,
                });
              }
            },
            onerror: (ev: ErrorEvent) => {
              if (closed) return;
              const mapped = mapLiveErrorMessage(ev?.message || ev?.error);
              console.error('[api/live] Gemini Live upstream error:', {
                code: mapped.code,
              });
              sendJson({
                type: 'error',
                code: mapped.code,
                message: mapped.message,
                recoverable: mapped.recoverable,
              });
            },
            onclose: (ev: CloseEvent) => {
              if (closed) return;
              const code = typeof ev?.code === 'number' ? ev.code : 1000;
              sendJson({
                type: 'closed',
                code,
                reason: code === 1000 ? 'Live session ended.' : 'Live connection closed.',
              });
              cleanup(1000, 'Upstream closed');
            },
          },
        });

        if (closed) {
          try {
            session.close();
          } catch {
            // Ignore close during teardown race
          }
          return;
        }

        upstreamSession = session;
        // Fallback ready signal if mock or provider omits setupComplete frame
        if (session.setupComplete) {
          if (connectTimer) {
            clearTimeout(connectTimer);
            connectTimer = null;
          }
          sendReadyOnce();
        }
      } catch (err) {
        if (closed) return;
        const mapped = mapLiveErrorMessage(err);
        console.error('[api/live] Failed to establish Gemini Live session:', {
          code: mapped.code,
        });
        sendJson({
          type: 'error',
          code: mapped.code,
          message: mapped.message,
          recoverable: mapped.recoverable,
        });
        cleanup(1011, mapped.code);
      }
    }
  );

  return {
    wss,
    getCapacityStatus: () => ({
      activeSessions: getTotalActiveSessions(),
      maxSessions,
      maxSessionsPerIp,
      getIpSessions: getIpActiveSessions,
    }),
    closeAll: async () => {
      httpServer.off('upgrade', handleUpgrade);
      for (const ws of Array.from(activeSockets)) {
        try {
          ws.close(1001, 'Server shutting down');
        } catch {
          // Ignore
        }
      }
      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
    },
  };
}
