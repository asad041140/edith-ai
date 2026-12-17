const PLACEHOLDER_API_BASE_URLS = new Set(['MY_API_URL', 'MY_APP_URL']);

interface LocationLike {
  protocol: string;
  host: string;
}

function readConfiguredViteApiBaseUrl(): string | undefined {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  return env?.VITE_API_BASE_URL;
}

/**
 * Validates and normalizes an optional HTTP(S) backend base URL.
 * Returns an empty string for same-origin deployments (local dev / AI Studio Preview).
 */
export function normalizeApiBaseUrl(rawBaseUrl?: string | null): string {
  const trimmed = rawBaseUrl?.trim();
  if (!trimmed || PLACEHOLDER_API_BASE_URLS.has(trimmed.toUpperCase())) {
    return '';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '';
  }
  if (
    !parsed.host ||
    parsed.username ||
    parsed.password ||
    parsed.hostname.includes('*') ||
    PLACEHOLDER_API_BASE_URLS.has(parsed.hostname.toUpperCase())
  ) {
    return '';
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return normalizedPath && normalizedPath !== '/'
    ? `${parsed.origin}${normalizedPath}`
    : parsed.origin;
}

function normalizeRelativePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/**
 * Builds an HTTP API URL using VITE_API_BASE_URL when configured,
 * or a same-origin relative path when unset.
 */
export function buildApiUrl(path: string, rawBaseUrl?: string | null): string {
  const normalizedPath = normalizeRelativePath(path);
  const configured =
    rawBaseUrl !== undefined ? rawBaseUrl : readConfiguredViteApiBaseUrl();
  const baseUrl = normalizeApiBaseUrl(configured);
  if (!baseUrl) {
    return normalizedPath;
  }
  return `${baseUrl}${normalizedPath}`;
}

/**
 * Builds a WebSocket URL derived from VITE_API_BASE_URL (https -> wss, http -> ws),
 * or falls back to the current window.location host for same-origin deployments.
 */
export function buildWebSocketUrl(
  path: string,
  rawBaseUrl?: string | null,
  locationLike?: LocationLike
): string {
  const normalizedPath = normalizeRelativePath(path);
  const configured =
    rawBaseUrl !== undefined ? rawBaseUrl : readConfiguredViteApiBaseUrl();
  const baseUrl = normalizeApiBaseUrl(configured);

  if (baseUrl) {
    const parsed = new URL(baseUrl);
    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    const basePath = parsed.pathname.replace(/\/+$/, '');
    return `${wsProtocol}//${parsed.host}${basePath}${normalizedPath}`;
  }

  const loc =
    locationLike ??
    (typeof window !== 'undefined'
      ? { protocol: window.location.protocol, host: window.location.host }
      : { protocol: 'http:', host: 'localhost:3000' });
  const wsProtocol = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProtocol}//${loc.host}${normalizedPath}`;
}
