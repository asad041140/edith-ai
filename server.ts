import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  attachLiveWebSocketServer,
  DEFAULT_LIVE_CONNECT_TIMEOUT_MS,
  DEFAULT_LIVE_IDLE_TIMEOUT_MS,
  DEFAULT_LIVE_VOICE,
  DEFAULT_MAX_LIVE_SESSIONS,
  DEFAULT_MAX_LIVE_SESSIONS_PER_IP,
  evaluateRequestOrigin,
  LIVE_MODEL_NAME,
  LiveTicketStore,
  LiveVoiceCatalog,
  validateConversationId,
  validateLiveHistory,
  validateLiveVoiceName,
  type LiveBridgeDeps,
  type OriginPolicyOptions,
} from './server/liveBridge.ts';
import { createChatRateLimitMiddleware, resolveClientIp } from './server/rateLimit.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-3.1-flash-lite';
const TTS_MODEL_NAME = 'gemini-3.8-flash-lite-tts';
const MAX_MESSAGES = 40;
const MAX_MESSAGE_LENGTH = 8000;
const MAX_TTS_TEXT_LENGTH = 1500;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 20;
const DEFAULT_TTS_RATE_LIMIT_MAX_REQUESTS = 30;
const DEFAULT_LIVE_RATE_LIMIT_MAX_REQUESTS = 15;
const DEFAULT_GEMINI_TIMEOUT_MS = 25_000;
const DEFAULT_GEMINI_TTS_TIMEOUT_MS = 25_000;
export const ALLOWED_NEURAL_VOICES = ['Kore', 'Zephyr'] as const;
export type AllowedNeuralVoice = (typeof ALLOWED_NEURAL_VOICES)[number];

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
}

function parsePositiveInt(raw: string | undefined, fallback: number, min = 1, max = Number.MAX_SAFE_INTEGER): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(parsed, max);
}

export function resolveTrustProxySetting(
  rawValue: string | undefined = process.env.TRUST_PROXY
): boolean | number {
  const raw = rawValue?.trim().toLowerCase();
  if (!raw || raw === 'false' || raw === '0') {
    return false;
  }
  if (/^\d+$/.test(raw)) {
    const hops = Number.parseInt(raw, 10);
    return Number.isSafeInteger(hops) && hops > 0 ? hops : false;
  }
  return false;
}

function getConfiguredApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY?.trim();
  if (!raw || raw === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return raw;
}

let cachedChatClient: { apiKey: string; client: GoogleGenAI } | null = null;

function getSharedChatClient(apiKey: string): GoogleGenAI {
  if (cachedChatClient && cachedChatClient.apiKey === apiKey) {
    return cachedChatClient.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
      retryOptions: {
        attempts: 2,
        initialDelay: 0.4,
        maxDelay: 1.5,
        expBase: 2,
        jitter: 0.4,
        httpStatusCodes: [408, 500, 502, 503, 504],
      },
    },
  });
  cachedChatClient = { apiKey, client };
  return client;
}

let cachedTtsClient: { apiKey: string; client: GoogleGenAI } | null = null;

function getSharedTtsClient(apiKey: string): GoogleGenAI {
  if (cachedTtsClient && cachedTtsClient.apiKey === apiKey) {
    return cachedTtsClient.client;
  }
  // speechMetadata and speechConfig require v1beta (SDK 3.0+ defaults to v1).
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
      retryOptions: {
        attempts: 2,
        initialDelay: 0.5,
        maxDelay: 2.0,
        expBase: 2,
        jitter: 0.5,
        httpStatusCodes: [408, 500, 502, 503, 504],
      },
    },
  });
  cachedTtsClient = { apiKey, client };
  return client;
}

export function sanitizeLanguage(lang: unknown): string {
  if (typeof lang === 'string' && /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(lang)) {
    return lang;
  }
  return 'en-US';
}

export function validateTtsText(rawText: unknown): string | null {
  if (typeof rawText !== 'string') {
    return null;
  }
  const cleaned = rawText
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > MAX_TTS_TEXT_LENGTH) {
    return null;
  }
  return cleaned;
}

export function validateNeuralVoice(rawVoice: unknown): AllowedNeuralVoice | null {
  if (rawVoice === undefined || rawVoice === null || rawVoice === '') {
    return 'Kore';
  }
  if (typeof rawVoice === 'string' && (ALLOWED_NEURAL_VOICES as readonly string[]).includes(rawVoice)) {
    return rawVoice as AllowedNeuralVoice;
  }
  return null;
}

export function buildEdithVoiceStyle(voiceName: AllowedNeuralVoice, language: string): string {
  const personaDirection =
    voiceName === 'Zephyr'
      ? 'Mature, articulate, warm female AI assistant. Clear, natural conversational pronunciation with calm confidence and subtle futuristic precision. Avoid robotic cadence or exaggeration.'
      : 'Mature, calm, confident female AI assistant. Clear, natural conversational pronunciation with composed warmth and subtle futuristic precision. Avoid robotic cadence or theatrical exaggeration.';
  return `${personaDirection} Speak naturally for locale ${language}.`;
}

export function validateMessages(rawMessages: unknown): IncomingMessage[] | null {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    return null;
  }
  const sliced = rawMessages.slice(-MAX_MESSAGES);
  const validated: IncomingMessage[] = [];

  for (const item of sliced) {
    if (!item || typeof item !== 'object') {
      return null;
    }
    const candidate = item as Record<string, unknown>;
    if (candidate.role !== 'user' && candidate.role !== 'assistant') {
      return null;
    }
    if (typeof candidate.content !== 'string') {
      return null;
    }
    const trimmed = candidate.content.trim();
    if (!trimmed) {
      continue;
    }
    validated.push({
      role: candidate.role,
      content: trimmed.slice(0, MAX_MESSAGE_LENGTH),
    });
  }

  return validated.length > 0 ? validated : null;
}

interface ExtractedErrorDetails {
  httpStatus: number | null;
  grpcStatus: string | null;
  causeCode: string | null;
  searchableText: string;
}

function extractGeminiErrorDetails(err: unknown): ExtractedErrorDetails {
  let httpStatus: number | null = null;
  let grpcStatus: string | null = null;
  let causeCode: string | null = null;
  const parts: string[] = [];

  if (err && typeof err === 'object') {
    const errObj = err as {
      status?: unknown;
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (typeof errObj.status === 'number' && Number.isFinite(errObj.status)) {
      httpStatus = errObj.status;
    }
    if (typeof errObj.code === 'string') {
      causeCode = errObj.code;
      parts.push(errObj.code);
    }
    if (typeof errObj.message === 'string') {
      parts.push(errObj.message);
      const trimmed = errObj.message.trim();
      if (trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed) as {
            error?: {
              code?: unknown;
              status?: unknown;
              message?: unknown;
              details?: unknown;
            };
          };
          if (parsed?.error) {
            if (httpStatus === null && typeof parsed.error.code === 'number') {
              httpStatus = parsed.error.code;
            }
            if (typeof parsed.error.status === 'string') {
              grpcStatus = parsed.error.status;
              parts.push(parsed.error.status);
            }
            if (typeof parsed.error.message === 'string') {
              parts.push(parsed.error.message);
            }
            if (parsed.error.details !== undefined) {
              parts.push(JSON.stringify(parsed.error.details));
            }
          }
        } catch {
          // Non-JSON error message; fall back to raw text inspection
        }
      }
    }
    if (errObj.cause && typeof errObj.cause === 'object') {
      const causeObj = errObj.cause as { code?: unknown; message?: unknown };
      if (typeof causeObj.code === 'string') {
        causeCode = causeCode ?? causeObj.code;
        parts.push(causeObj.code);
      }
      if (typeof causeObj.message === 'string') {
        parts.push(causeObj.message);
      }
    }
  } else {
    parts.push(String(err));
  }

  return {
    httpStatus,
    grpcStatus,
    causeCode,
    searchableText: parts.join(' ').toUpperCase(),
  };
}

export function mapGeminiError(
  err: unknown,
  abortReason?: unknown
): { status: number; code: string; message: string } {
  if (abortReason === 'UPSTREAM_TIMEOUT') {
    return {
      status: 504,
      code: 'AI_TIMEOUT',
      message: 'The AI service took too long to respond. Please try again.',
    };
  }

  const details = extractGeminiErrorDetails(err);
  const { httpStatus, grpcStatus, causeCode, searchableText: upper } = details;
  const grpcUpper = grpcStatus?.toUpperCase() ?? '';
  const causeUpper = causeCode?.toUpperCase() ?? '';

  if (
    causeUpper.startsWith('UND_ERR_') ||
    causeUpper === 'ENOTFOUND' ||
    causeUpper === 'ECONNREFUSED' ||
    causeUpper === 'ECONNRESET' ||
    causeUpper === 'ETIMEDOUT' ||
    causeUpper === 'EAI_AGAIN'
  ) {
    return {
      status: 503,
      code: 'AI_NETWORK_ERROR',
      message: 'Network error while reaching the Gemini API. Check your connection and try again.',
    };
  }
  if (httpStatus === 504 || upper.includes('ABORT') || upper.includes('TIMEOUT')) {
    return {
      status: 504,
      code: 'AI_TIMEOUT',
      message: 'The AI request timed out before completing. Please try again.',
    };
  }
  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    grpcUpper === 'PERMISSION_DENIED' ||
    grpcUpper === 'UNAUTHENTICATED' ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID') ||
    upper.includes('PERMISSION_DENIED')
  ) {
    return {
      status: 403,
      code: 'AI_AUTH_ERROR',
      message: 'The server Gemini API key is invalid or lacks permission. Check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (
    httpStatus === 429 ||
    grpcUpper === 'RESOURCE_EXHAUSTED' ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('QUOTA')
  ) {
    return {
      status: 429,
      code: 'AI_RATE_LIMIT',
      message: 'AI rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  if (httpStatus === 404 || grpcUpper === 'NOT_FOUND' || upper.includes('NOT_FOUND')) {
    return {
      status: 502,
      code: 'AI_MODEL_UNAVAILABLE',
      message: 'The configured Gemini model could not be reached. Please try again shortly.',
    };
  }
  if (httpStatus === 400 || grpcUpper === 'INVALID_ARGUMENT') {
    return {
      status: 400,
      code: 'AI_BAD_REQUEST',
      message: 'The Gemini API rejected the request parameters or payload. Check your input and try again.',
    };
  }
  if (
    httpStatus === 503 ||
    httpStatus === 502 ||
    grpcUpper === 'UNAVAILABLE' ||
    upper.includes('OVERLOADED')
  ) {
    return {
      status: 503,
      code: 'AI_SERVICE_UNAVAILABLE',
      message: 'The Gemini service is temporarily unavailable or overloaded. Please try again shortly.',
    };
  }
  if (
    causeUpper.startsWith('UND_ERR_') ||
    upper.includes('ENOTFOUND') ||
    upper.includes('ECONNREFUSED') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('EAI_AGAIN') ||
    upper.includes('FETCH')
  ) {
    return {
      status: 503,
      code: 'AI_NETWORK_ERROR',
      message: 'Network error while reaching the Gemini API. Check your connection and try again.',
    };
  }
  if (httpStatus === 500 || grpcUpper === 'INTERNAL') {
    return {
      status: 502,
      code: 'AI_UPSTREAM_INTERNAL',
      message: 'The Gemini upstream service returned a temporary internal error. Please try again.',
    };
  }

  return {
    status: 500,
    code: 'AI_UPSTREAM_ERROR',
    message: 'Unable to generate an AI response right now. Please try again.',
  };
}

export interface ChatHandlerDependencies {
  getApiKey?: () => string | null;
  generateReply?: (params: {
    apiKey: string;
    messages: IncomingMessage[];
    language: string;
    abortSignal: AbortSignal;
  }) => Promise<string | undefined>;
  timeoutMs?: number;
}

export function createChatHandler(deps: ChatHandlerDependencies = {}) {
  const getApiKey = deps.getApiKey ?? getConfiguredApiKey;
  const timeoutMs =
    deps.timeoutMs ??
    parsePositiveInt(process.env.GEMINI_TIMEOUT_MS, DEFAULT_GEMINI_TIMEOUT_MS, 1000, 120_000);

  const generateReply =
    deps.generateReply ??
    (async ({ apiKey, messages, language, abortSignal }) => {
      const ai = getSharedChatClient(apiKey);
      const contents = messages.map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      }));

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents,
        config: {
          abortSignal,
          systemInstruction: [
            'You are EDITH AI, a thoughtful, concise, voice-controlled personal assistant.',
            `The user's active speech/UI language locale is ${language}. Respond naturally in that language unless the user clearly writes or speaks in another language.`,
            'Write responses that sound natural when read aloud by text-to-speech: keep paragraphs clear, avoid excessive markdown symbols (like raw asterisks, ASCII tables, or decorative symbols), and give direct, accurate answers.',
            'If asked to summarize or explain complex topics, structure points cleanly with plain numbered sentences or concise prose.',
          ].join(' '),
        },
      });

      return response.text;
    });

  return async (req: express.Request, res: express.Response) => {
    const apiKey = getApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'AI_NOT_CONFIGURED',
        error: 'Live AI mode requires a server-side GEMINI_API_KEY. Set it in Settings > Secrets, or switch to Demo Mode to test the interface.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const messages = validateMessages(body?.messages);
    if (!messages) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'Please provide a valid non-empty message.',
      });
      return;
    }

    const lastMessage = messages[messages.length - 1];
    if (lastMessage.role !== 'user') {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'The latest message in the conversation must come from the user.',
      });
      return;
    }

    const language = sanitizeLanguage(body?.language);
    const controller = new AbortController();

    const timeoutHandle = setTimeout(() => {
      controller.abort('UPSTREAM_TIMEOUT');
    }, timeoutMs);

    const handleClientClose = () => {
      if (!res.writableEnded) {
        controller.abort('CLIENT_DISCONNECTED');
      }
    };
    res.on('close', handleClientClose);

    try {
      const rawReply = await generateReply({
        apiKey,
        messages,
        language,
        abortSignal: controller.signal,
      });

      if (controller.signal.aborted) {
        if (controller.signal.reason === 'UPSTREAM_TIMEOUT' && !res.headersSent) {
          res.status(504).json({
            code: 'AI_TIMEOUT',
            error: 'The AI service took too long to respond. Please try again.',
          });
        }
        return;
      }

      const replyText = rawReply?.trim();
      if (!replyText) {
        res.status(502).json({
          code: 'EMPTY_RESPONSE',
          error: 'The AI returned an empty response. Please rephrase and try again.',
        });
        return;
      }

      res.json({
        reply: replyText,
        model: MODEL_NAME,
        timestamp: Date.now(),
      });
    } catch (error) {
      if (controller.signal.reason === 'CLIENT_DISCONNECTED' || res.writableEnded) {
        return;
      }
      const details = extractGeminiErrorDetails(error);
      const mapped = mapGeminiError(error, controller.signal.reason);
      console.error('[api/chat] Gemini request failed:', {
        mappedCode: mapped.code,
        mappedStatus: mapped.status,
        upstreamStatus: details.httpStatus,
        upstreamGrpcStatus: details.grpcStatus,
        causeCode: details.causeCode,
      });
      if (!res.headersSent) {
        res.status(mapped.status).json({
          code: mapped.code,
          error: mapped.message,
        });
      }
    } finally {
      clearTimeout(timeoutHandle);
      res.off('close', handleClientClose);
    }
  };
}

export interface TtsHandlerDependencies {
  getApiKey?: () => string | null;
  synthesizeSpeech?: (params: {
    apiKey: string;
    text: string;
    voiceName: AllowedNeuralVoice;
    language: string;
    abortSignal: AbortSignal;
  }) => Promise<{ audioBuffer: Buffer; mimeType: string } | null>;
  timeoutMs?: number;
}

export function createTtsHandler(deps: TtsHandlerDependencies = {}) {
  const getApiKey = deps.getApiKey ?? getConfiguredApiKey;
  const timeoutMs =
    deps.timeoutMs ??
    parsePositiveInt(
      process.env.GEMINI_TTS_TIMEOUT_MS,
      DEFAULT_GEMINI_TTS_TIMEOUT_MS,
      1000,
      120_000
    );

  const synthesizeSpeech =
    deps.synthesizeSpeech ??
    (async ({ apiKey, text, voiceName, language, abortSignal }) => {
      const ttsAi = getSharedTtsClient(apiKey);
      const response = await ttsAi.models.generateContent({
        model: TTS_MODEL_NAME,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style: buildEdithVoiceStyle(voiceName, language),
                },
              },
            ],
          },
        ],
        config: {
          abortSignal,
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find((part) => Boolean(part.inlineData?.data));
      const base64Audio = audioPart?.inlineData?.data;
      if (!base64Audio) {
        return null;
      }

      const audioBuffer = Buffer.from(base64Audio, 'base64');
      if (audioBuffer.length === 0) {
        return null;
      }

      const rawMime = audioPart?.inlineData?.mimeType;
      const mimeType =
        typeof rawMime === 'string' && /^audio\/[a-z0-9.+-]+$/i.test(rawMime)
          ? rawMime
          : 'audio/wav';

      return { audioBuffer, mimeType };
    });

  return async (req: express.Request, res: express.Response) => {
    const apiKey = getApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'AI_NOT_CONFIGURED',
        error:
          'Neural voice synthesis requires a server-side GEMINI_API_KEY. Browser voice fallback remains available.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const text = validateTtsText(body?.text);
    if (!text) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: `Please provide valid speech text between 1 and ${MAX_TTS_TEXT_LENGTH} characters.`,
      });
      return;
    }

    const voiceName = validateNeuralVoice(body?.voiceName);
    if (!voiceName) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: `Unsupported neural voice. Allowed voices: ${ALLOWED_NEURAL_VOICES.join(', ')}.`,
      });
      return;
    }

    const language = sanitizeLanguage(body?.language);
    const controller = new AbortController();

    const timeoutHandle = setTimeout(() => {
      controller.abort('UPSTREAM_TIMEOUT');
    }, timeoutMs);

    const handleClientClose = () => {
      if (!res.writableEnded) {
        controller.abort('CLIENT_DISCONNECTED');
      }
    };
    res.on('close', handleClientClose);

    try {
      const result = await synthesizeSpeech({
        apiKey,
        text,
        voiceName,
        language,
        abortSignal: controller.signal,
      });

      if (controller.signal.aborted) {
        if (controller.signal.reason === 'UPSTREAM_TIMEOUT' && !res.headersSent) {
          res.status(504).json({
            code: 'AI_TIMEOUT',
            error: 'Neural voice synthesis timed out. Falling back or try again.',
          });
        }
        return;
      }

      if (!result || result.audioBuffer.length === 0) {
        res.status(502).json({
          code: 'EMPTY_AUDIO_RESPONSE',
          error: 'The neural speech service returned empty audio.',
        });
        return;
      }

      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', String(result.audioBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(result.audioBuffer);
    } catch (error) {
      if (controller.signal.reason === 'CLIENT_DISCONNECTED' || res.writableEnded) {
        return;
      }
      const details = extractGeminiErrorDetails(error);
      const mapped = mapGeminiError(error, controller.signal.reason);
      console.error('[api/tts] Gemini TTS request failed:', {
        mappedCode: mapped.code,
        mappedStatus: mapped.status,
        upstreamStatus: details.httpStatus,
        upstreamGrpcStatus: details.grpcStatus,
        causeCode: details.causeCode,
      });
      if (!res.headersSent) {
        res.status(mapped.status).json({
          code: mapped.code,
          error: mapped.message,
        });
      }
    } finally {
      clearTimeout(timeoutHandle);
      res.off('close', handleClientClose);
    }
  };
}

export function createApiCorsMiddleware(
  trustProxy: boolean | number,
  originOptions?: OriginPolicyOptions
): express.RequestHandler {
  return (req, res, next) => {
    res.vary('Origin');
    const evaluation = evaluateRequestOrigin(req, trustProxy, originOptions);

    if (!evaluation.present) {
      if (req.method === 'OPTIONS') {
        res.setHeader('Allow', 'GET, POST, OPTIONS');
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    if (!evaluation.allowed || !evaluation.normalizedOrigin) {
      res.status(403).json({
        code: 'ORIGIN_NOT_ALLOWED',
        error: 'Origin not permitted.',
      });
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', evaluation.normalizedOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}

export function resolveServerRuntimeMode(options: {
  nodeEnv?: string;
  distExists: boolean;
}): 'prod-static' | 'prod-api-only' | 'dev-vite' {
  if (options.nodeEnv === 'production') {
    return options.distExists ? 'prod-static' : 'prod-api-only';
  }
  return 'dev-vite';
}

export function createApp(options: {
  rateLimitWindowMs?: number;
  rateLimitMaxRequests?: number;
  ttsRateLimitMaxRequests?: number;
  liveRateLimitMaxRequests?: number;
  trustProxy?: boolean | number;
  appUrl?: string | null;
  corsAllowedOrigins?: string | null;
  chatDeps?: ChatHandlerDependencies;
  ttsDeps?: TtsHandlerDependencies;
  liveDeps?: LiveBridgeDeps;
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  const trustProxy = options.trustProxy ?? resolveTrustProxySetting();
  app.set('trust proxy', trustProxy);

  const originPolicyOptions: OriginPolicyOptions = {
    ...('appUrl' in options ? { appUrl: options.appUrl } : {}),
    ...('corsAllowedOrigins' in options
      ? { corsAllowedOrigins: options.corsAllowedOrigins }
      : {}),
  };

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', createApiCorsMiddleware(trustProxy, originPolicyOptions));
  app.use(express.json({ limit: '1mb' }));

  const windowMs =
    options.rateLimitWindowMs ??
    parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, DEFAULT_RATE_LIMIT_WINDOW_MS, 1000, 3_600_000);
  const maxRequests =
    options.rateLimitMaxRequests ??
    parsePositiveInt(process.env.RATE_LIMIT_MAX_REQUESTS, DEFAULT_RATE_LIMIT_MAX_REQUESTS, 1, 10_000);
  const ttsMaxRequests =
    options.ttsRateLimitMaxRequests ??
    parsePositiveInt(
      process.env.TTS_RATE_LIMIT_MAX_REQUESTS,
      DEFAULT_TTS_RATE_LIMIT_MAX_REQUESTS,
      1,
      10_000
    );
  const liveMaxRequests =
    options.liveRateLimitMaxRequests ??
    parsePositiveInt(
      process.env.LIVE_RATE_LIMIT_MAX_REQUESTS,
      DEFAULT_LIVE_RATE_LIMIT_MAX_REQUESTS,
      1,
      10_000
    );

  const { middleware: chatRateLimiter, limiter } = createChatRateLimitMiddleware({
    windowMs,
    maxRequests,
  });
  const { middleware: ttsRateLimiter, limiter: ttsLimiter } =
    createChatRateLimitMiddleware({
      windowMs,
      maxRequests: ttsMaxRequests,
    });
  const { middleware: liveRateLimiter, limiter: liveLimiter } =
    createChatRateLimitMiddleware({
      windowMs,
      maxRequests: liveMaxRequests,
    });

  const ticketStore = new LiveTicketStore();
  const voiceCatalog = new LiveVoiceCatalog();
  const liveGetApiKey = options.liveDeps?.getApiKey ?? getConfiguredApiKey;
  let activeLiveBridge: ReturnType<typeof attachLiveWebSocketServer> | null = null;

  app.get('/api/health', (_req, res) => {
    const apiKey = getConfiguredApiKey();
    res.json({
      ok: true,
      aiConfigured: Boolean(apiKey),
      model: MODEL_NAME,
      ttsModel: TTS_MODEL_NAME,
      ttsVoices: [...ALLOWED_NEURAL_VOICES],
      liveModel: LIVE_MODEL_NAME,
      liveAvailable: Boolean(apiKey),
      liveDefaultVoice: DEFAULT_LIVE_VOICE,
    });
  });

  app.get('/api/live/voices', async (_req, res) => {
    const apiKey = liveGetApiKey();
    const { voices, apiVerified } = await voiceCatalog.getVoices(
      apiKey,
      options.liveDeps?.listPrebuiltVoices
    );
    res.json({
      model: LIVE_MODEL_NAME,
      defaultVoice: DEFAULT_LIVE_VOICE,
      apiVerified,
      voices,
    });
  });

  app.post('/api/live/ticket', liveRateLimiter, async (req, res) => {
    const apiKey = liveGetApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'AI_NOT_CONFIGURED',
        error:
          'Gemini Live requires a server-side GEMINI_API_KEY. Set it in Settings > Secrets, or use Standard/Demo mode.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const conversationId = validateConversationId(body?.conversationId);
    if (!conversationId) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'A valid active conversation ID is required to start a Live session.',
      });
      return;
    }

    // Populate voice catalog allowlist so verified voices are permitted
    await voiceCatalog.getVoices(apiKey, options.liveDeps?.listPrebuiltVoices);
    const voiceName = validateLiveVoiceName(
      body?.voiceName,
      voiceCatalog.getAllowedVoiceSet()
    );
    if (!voiceName) {
      res.status(400).json({
        code: 'INVALID_REQUEST',
        error: 'Unsupported Gemini Live voice selected.',
      });
      return;
    }

    const clientIp = resolveClientIp(req);
    if (activeLiveBridge) {
      const cap = activeLiveBridge.getCapacityStatus();
      if (
        cap.activeSessions >= cap.maxSessions ||
        cap.getIpSessions(clientIp) >= cap.maxSessionsPerIp
      ) {
        res.status(429).json({
          code: 'LIVE_CAPACITY_EXCEEDED',
          error: 'Too many active Live voice sessions. Disconnect an existing session and try again.',
        });
        return;
      }
    }

    const language = sanitizeLanguage(body?.language);
    const history = validateLiveHistory(body?.history);

    const ticket = ticketStore.issue({
      clientIp,
      voiceName,
      language,
      conversationId,
      history,
    });

    res.status(200).json({
      ticket: ticket.id,
      expiresAt: ticket.expiresAt,
      model: LIVE_MODEL_NAME,
      voiceName,
    });
  });

  app.post('/api/chat', chatRateLimiter, createChatHandler(options.chatDeps));
  app.post('/api/tts', ttsRateLimiter, createTtsHandler(options.ttsDeps));

  app.use('/api', (_req, res) => {
    res.status(404).json({
      code: 'NOT_FOUND',
      error: 'API endpoint not found.',
    });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const apiErr = err as { type?: string; status?: number } | undefined;
      if (apiErr?.type === 'entity.parse.failed' || apiErr?.status === 400) {
        res.status(400).json({
          code: 'INVALID_JSON',
          error: 'Malformed JSON request body.',
        });
        return;
      }
      if (apiErr?.type === 'entity.too.large' || apiErr?.status === 413) {
        res.status(413).json({
          code: 'PAYLOAD_TOO_LARGE',
          error: 'Request payload exceeds the 1 MB limit.',
        });
        return;
      }
      console.error('[api] Unexpected middleware error:', {
        type: apiErr?.type ?? null,
        status: apiErr?.status ?? null,
      });
      res.status(500).json({
        code: 'INTERNAL_SERVER_ERROR',
        error: 'The API server encountered an unexpected internal error. Please try again.',
      });
    }
  );

  const attachLiveServer = (
    httpServer: http.Server,
    overrideLiveDeps?: LiveBridgeDeps
  ) => {
    const bridge = attachLiveWebSocketServer(httpServer, {
      getApiKey: liveGetApiKey,
      trustProxy,
      connectTimeoutMs: parsePositiveInt(
        process.env.GEMINI_LIVE_CONNECT_TIMEOUT_MS,
        DEFAULT_LIVE_CONNECT_TIMEOUT_MS,
        2000,
        60_000
      ),
      idleTimeoutMs: parsePositiveInt(
        process.env.GEMINI_LIVE_IDLE_TIMEOUT_MS,
        DEFAULT_LIVE_IDLE_TIMEOUT_MS,
        5000,
        900_000
      ),
      maxSessions: parsePositiveInt(
        process.env.GEMINI_LIVE_MAX_SESSIONS,
        DEFAULT_MAX_LIVE_SESSIONS,
        1,
        200
      ),
      maxSessionsPerIp: parsePositiveInt(
        process.env.GEMINI_LIVE_MAX_SESSIONS_PER_IP,
        DEFAULT_MAX_LIVE_SESSIONS_PER_IP,
        1,
        20
      ),
      ...originPolicyOptions,
      ...options.liveDeps,
      ...overrideLiveDeps,
      ticketStore,
    });
    activeLiveBridge = bridge;
    return bridge;
  };

  return {
    app,
    limiter,
    ttsLimiter,
    liveLimiter,
    ticketStore,
    attachLiveServer,
  };
}

async function startServer() {
  const { app, attachLiveServer } = createApp();
  const httpServer = http.createServer(app);
  attachLiveServer(httpServer);

  const distPath = path.resolve(__dirname, 'dist');
  const runtimeMode = resolveServerRuntimeMode({
    nodeEnv: process.env.NODE_ENV,
    distExists: fs.existsSync(distPath),
  });

  if (runtimeMode === 'prod-static') {
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else if (runtimeMode === 'dev-vite') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `EDITH AI server listening on http://localhost:${PORT} (mode: ${runtimeMode})`
    );
  });
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start EDITH AI server:', err);
    process.exit(1);
  });
}
