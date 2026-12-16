# EDITH AI — Voice-Controlled Assistant

EDITH AI is a privacy-first, voice-controlled AI assistant built with React, TypeScript, Tailwind CSS, and an Express + WebSocket Node.js backend powered by the Google `@google/genai` SDK. It supports real-time bidirectional Gemini Live voice conversations, turn-based AI text and voice chat with Gemini Neural TTS or browser Web Speech fallback, and an explicit local Demo Mode preview.

---

## Key Features

- **Three Interaction Modes**
  - **Standard AI Mode (`POST /api/chat`)**: Multi-turn text and voice-dictated conversation using `gemini-3.1-flash-lite` on the server with locale-aware instructions, input validation, abort handling, and error mapping.
  - **Gemini Live Real-Time Voice (`WS /api/live`)**: Bidirectional streaming voice sessions using `gemini-4-live` with **Aoede** as the default Live voice (plus curated Live voices `Kore`, `Zephyr`, `Puck`, `Charon`, and `Fenrir`), 16 kHz mono PCM16 microphone capture, 24 kHz PCM16 audio playback, interruption handling, and live speech transcripts.
  - **Dynamic Live Voice Discovery (`GET /api/live/voices`)**: When `GEMINI_API_KEY` is configured, the server queries `client.voices.list({ type: ['prebuilt'] })` to merge up to 16 verified non-hyphenated prebuilt voices with the 6 curated defaults, falling back to the 6 curated voices if unconfigured or unavailable.
  - **Demo Mode (`src/utils/demoResponder.ts`)**: Explicit, user-selected local preview mode for testing microphone input, playback controls, and UI workflows without calling the Gemini API.
- **Dual Text-to-Speech Pipeline**
  - **Neural TTS (`POST /api/tts`)**: Server-side speech synthesis via `gemini-3.8-flash-lite-tts` (`v1beta`) with `Kore` and `Zephyr` voice profiles.
  - **Browser Speech Fallback**: Automatic fallback to the browser `SpeechSynthesis` API when Neural TTS is unavailable or disabled, with play, pause, resume, stop, speech rate, pitch, auto-speak, and auto-send controls.
- **Multi-Language Support**
  - 13 selectable UI and speech locales (`en-US`, `en-GB`, `es-ES`, `fr-FR`, `de-DE`, `it-IT`, `pt-BR`, `ja-JP`, `ko-KR`, `zh-CN`, `hi-IN`, `ar-SA`, `ur-PK`), plus English and Roman Urdu voice support in Gemini Live sessions.
- **Interactive Interface & Local Persistence**
  - Dark and light themes, responsive conversation sidebar, `EdithCoreOrb` voice visualizer, quick-starter prompts, keyboard-accessible focus-trapped modals (`VoiceSettingsModal`, `PrivacyNoticeModal`), and `localStorage`-persisted conversations and settings.
- **API Hardening & Rate Limiting**
  - In-memory per-IP fixed-window rate limits on `/api/chat`, `/api/tts`, and `/api/live/ticket`, `1 MB` JSON body limits, strict input validation, and single-use IP-bound WebSocket tickets.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React, Web Audio API, Browser Web Speech API (`SpeechRecognition` & `SpeechSynthesis`)
- **Backend:** Node.js, Express 4, `ws` (WebSocket server), `@google/genai` (`^3.7.0`), `dotenv`, `tsx`
- **Testing:** Node.js built-in test runner (`node --test`)

---

## Project Structure

```text
.
├── server.ts                       # Express app, Vite dev/static middleware, API routes (/api/health, /api/chat, /api/tts, /api/live/*)
├── server/
│   ├── liveBridge.ts               # WebSocket bridge for Gemini Live sessions, ticket store, Origin & payload validation
│   └── rateLimit.ts                # Fixed-window per-IP rate limiter and client IP resolver
├── src/
│   ├── App.tsx                     # Root application state, mode switching, conversation lifecycle, audio orchestration
│   ├── main.tsx                    # React entry point
│   ├── index.css                   # Tailwind CSS v4 global stylesheet
│   ├── constants/languages.ts      # Supported locales, default voice settings, Live/Neural voice profiles, starter prompts
│   ├── types/assistant.ts          # Shared TypeScript interfaces and types
│   ├── components/
│   │   ├── EdithCoreOrb.tsx        # Animated voice state orb visualizer
│   │   ├── MessageList.tsx         # Message thread and per-message audio playback controls
│   │   ├── PrivacyNoticeModal.tsx  # Microphone permission & privacy disclosure modal
│   │   ├── Sidebar.tsx             # Conversation list and history management
│   │   ├── TextComposer.tsx        # Message input, voice trigger, and send controls
│   │   ├── VoiceSettingsModal.tsx  # Mode, Live/Neural/Browser voice, rate, pitch, and history controls
│   │   └── VoiceStage.tsx          # Live voice control stage and status display
│   ├── hooks/
│   │   ├── useFocusTrap.ts         # Modal keyboard focus trap & Escape handler
│   │   ├── useGeminiLive.ts        # Client WebSocket + Web Audio PCM16 capture/playback hook for Gemini Live
│   │   ├── useSpeechRecognition.ts # Browser Web Speech recognition hook
│   │   └── useSpeechSynthesis.ts   # Neural TTS + browser SpeechSynthesis playback hook
│   └── utils/
│       ├── demoResponder.ts        # Local scripted responses for Demo Mode
│       ├── liveAudio.ts            # 16 kHz PCM16 downsampling, base64 encoding/decoding, 24 kHz AudioBuffer conversion
│       ├── liveSessionLifecycle.ts # Gemini Live session state helpers
│       ├── neuralSpeechPlayback.ts # Client helper for /api/tts audio fetching and playback
│       ├── requestLifecycle.ts     # Request session cancellation and abort lifecycle helpers
│       ├── speechLifecycle.ts      # Speech state transition helpers
│       ├── speechPlayback.ts       # Browser speech synthesis chunking and playback controller
│       ├── speechText.ts           # Speech text normalization/cleaning
│       └── storage.ts              # localStorage persistence for conversations, settings, theme, and privacy acknowledgment
├── tests/
│   ├── geminiErrorMapping.test.ts  # Gemini API error mapping and chat validation tests
│   ├── liveAudio.test.ts           # PCM16 resampling and base64 audio tests
│   ├── liveBridge.test.ts          # WebSocket Origin, ticket validation, and Live bridge tests
│   ├── neuralSpeechPlayback.test.ts # Neural TTS playback helper tests
│   ├── rateLimit.test.ts           # Rate limiter and proxy IP resolution tests
│   ├── requestLifecycle.test.ts    # Request cancellation lifecycle tests
│   ├── speechLifecycle.test.ts     # Speech state lifecycle tests
│   ├── speechPlayback.test.ts      # Browser speech playback controller tests
│   └── ttsApi.test.ts              # /api/tts validation and handler tests
├── .env.example                    # Example environment configuration template (placeholders only)
├── .gitignore                      # Excludes dependencies, build outputs, .env* files, and key/credential artifacts
├── README.md                       # Project documentation
├── bun.lock                        # Dependency lockfile
├── index.html                      # HTML entry point
├── metadata.json                   # App metadata and microphone/server-side Gemini capability declarations
├── package.json                    # Dependencies and npm scripts
├── tsconfig.json                   # TypeScript configuration
└── vite.config.ts                  # Vite React + Tailwind CSS configuration
```

---

## Prerequisites

- **Node.js 22.18+ (or 23.6+)** (required for unflagged native TypeScript execution in `npm start` (`node server.ts`) and `npm test` (`node --test tests/*.test.ts`); Node.js 22.6–22.17 requires `NODE_OPTIONS="--experimental-strip-types"`. Note: `package.json` does not declare an `engines` field)
- **npm** (included with Node.js)
- **Gemini API Key** (required for Standard AI Mode, Neural TTS, and Gemini Live Voice; Demo Mode works locally without an API key)
- **Modern Web Browser** with Web Audio API support (and Web Speech API support for browser speech recognition/synthesis)

---

## Local Installation and Setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Create your local environment file from `.env.example`**

   ```bash
   cp .env.example .env
   ```

3. **Configure required environment variables in `.env`**

   Replace `MY_GEMINI_API_KEY` with your real Gemini API key, and set `APP_URL` to your local origin if needed:

   ```env
   GEMINI_API_KEY="your-actual-gemini-api-key"
   APP_URL="http://localhost:3000"
   ```

   > **Important:** Never commit `.env` or paste real keys into tracked files. `.gitignore` excludes `.env*` while keeping `.env.example`.

4. **Start the development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Environment Variable Setup (`.env.example`)

All supported environment variables are documented in `.env.example` (plus `DISABLE_HMR` used by `vite.config.ts`, and `PORT` / `NODE_ENV` used by `server.ts`):

| Variable | Required | Default / Placeholder | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | For AI / TTS / Live | `"MY_GEMINI_API_KEY"` | Server-side Gemini API key. Placeholder values are rejected at runtime. |
| `APP_URL` | Recommended | `"MY_APP_URL"` | Public app origin (`http:` or `https:`) used to validate WebSocket `Origin` headers behind proxies. |
| `RATE_LIMIT_WINDOW_MS` | No | `"60000"` | Rate-limit fixed window duration in milliseconds. |
| `RATE_LIMIT_MAX_REQUESTS` | No | `"20"` | Max requests per IP per window on `POST /api/chat`. |
| `TTS_RATE_LIMIT_MAX_REQUESTS` | No | `"30"` | Max requests per IP per window on `POST /api/tts`. |
| `LIVE_RATE_LIMIT_MAX_REQUESTS` | No | `"15"` | Max requests per IP per window on `POST /api/live/ticket`. |
| `GEMINI_TIMEOUT_MS` | No | `"25000"` | Upstream timeout (ms) for `/api/chat`. |
| `GEMINI_TTS_TIMEOUT_MS` | No | `"25000"` | Upstream timeout (ms) for `/api/tts`. |
| `GEMINI_LIVE_CONNECT_TIMEOUT_MS` | No | `"15000"` | Timeout (ms) when establishing an upstream Gemini Live session. |
| `GEMINI_LIVE_IDLE_TIMEOUT_MS` | No | `"120000"` | Idle timeout (ms) before closing inactive Gemini Live WebSocket sessions. |
| `GEMINI_LIVE_MAX_SESSIONS` | No | `"20"` | Maximum concurrent Gemini Live sessions server-wide. |
| `GEMINI_LIVE_MAX_SESSIONS_PER_IP` | No | `"2"` | Maximum concurrent Gemini Live sessions per client IP. |
| `TRUST_PROXY` | No | `"false"` | Set to `"false"`/`"0"` for direct deployments, or an exact positive hop count (e.g. `"1"`) behind a trusted reverse proxy. |
| `DISABLE_HMR` | No | — | Set to `"true"` in `vite.config.ts` to disable Vite HMR and file watching during development. |
| `PORT` | No | `3000` | HTTP/WebSocket server listening port (`server.ts`). |
| `NODE_ENV` | Production | — | Set to `production` when running `npm start` after `npm run build` so `server.ts` serves `dist/`. |

---

## Development and Production Commands

| Command | Script | Purpose |
| --- | --- | --- |
| `npm run dev` | `tsx server.ts` | Starts the Express + WebSocket server with Vite middleware on port `3000`. |
| `npm run build` | `vite build` | Builds the production frontend bundle into `dist/`. |
| `npm start` | `node server.ts` | Starts the Node.js server (set `NODE_ENV=production` to serve built assets from `dist/`). |
| `npm run preview` | `vite preview` | Requires `npm run build` first; serves static assets from `dist/` only, without the Express/WebSocket API backend (`/api/*` and `/api/live` are unavailable). |
| `npm run lint` | `tsc --noEmit` | Runs strict TypeScript type checking across the project. |
| `npm test` | `node --test tests/*.test.ts` | Runs the automated test suite (`tests/*.test.ts`). |
| `npm run clean` | `rm -rf dist server.js` | Removes generated build artifacts. |

To run a full production build and start the integrated server locally:

```bash
npm run build
NODE_ENV=production npm start
```

> **Shell note:** `npm run clean` (`rm -rf`) and the inline `NODE_ENV=production npm start` command require a POSIX-compatible shell (macOS/Linux, or Git Bash/WSL on Windows).
>
> **Hosting note:** Because Gemini Live Voice uses WebSockets at `/api/live`, production deployments require a stateful Node.js runtime with WebSocket upgrade support rather than serverless-only functions.

---

## Security and Privacy Notes

- **Server-Side API Key Isolation**: `GEMINI_API_KEY` is read strictly on the server via `process.env.GEMINI_API_KEY`, never exposed via `VITE_*` client environment variables, and never returned in HTTP responses or error logs.
- **Explicit Microphone Consent & No Audio Storage**: A privacy notice modal is shown before enabling microphone capture. Audio capture only runs while voice input or Gemini Live is actively engaged, and neither microphone recordings nor generated audio are persisted on disk or in a database.
- **Client-Local Conversation Storage**: Conversation threads, theme preference, and voice settings are stored exclusively in browser `localStorage` (`src/utils/storage.ts`) and can be cleared or deleted at any time from Voice Settings or the Sidebar.
- **WebSocket & HTTP Hardening**:
  - Gemini Live upgrades (`/api/live`) require a single-use, 30-second, IP-bound ticket issued by `POST /api/live/ticket`.
  - Browser WebSocket `Origin` headers are validated when present against the request `Host`, `TRUST_PROXY`-gated `X-Forwarded-Host`, or an exact `http:`/`https:` origin parsed from `APP_URL` (with no wildcard matching); requests omitting `Origin` (such as non-browser WebSocket clients) are permitted when presenting a valid single-use ticket.
  - Rate-limit buckets, `LiveTicketStore`, and active Gemini Live session counters are stored in memory per Node.js process and are not shared across multiple server instances.
  - Frames over `256 KB`, excessive audio frame rates, and oversized text turns are rejected.
  - Express disables `x-powered-by`, sets `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`, and enforces a `1 MB` JSON request limit.
- **Repository Hygiene**: `.gitignore` excludes `.env*` (preserving `.env.example`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `.envrc`, `credentials.json`, and `service-account.json`.
