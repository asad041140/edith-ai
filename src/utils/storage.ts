import { DEFAULT_VOICE_SETTINGS } from '../constants/languages';
import type { Conversation, VoiceSettings } from '../types/assistant';

const CONVERSATIONS_KEY = 'edith_conversations_v1';
const ACTIVE_CONVERSATION_KEY = 'edith_active_conversation_v1';
const VOICE_SETTINGS_KEY = 'edith_voice_settings_v1';
const THEME_KEY = 'edith_theme_v1';
const PRIVACY_ACK_KEY = 'edith_privacy_acknowledged_v1';

export function createNewConversation(): Conversation {
  const now = Date.now();
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `conv_${now}_${Math.random().toString(36).slice(2, 8)}`,
    title: 'New Conversation',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(CONVERSATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is Conversation =>
        Boolean(c && typeof c.id === 'string' && Array.isArray(c.messages))
    );
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]): void {
  try {
    localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadActiveConversationId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_CONVERSATION_KEY);
  } catch {
    return null;
  }
}

export function saveActiveConversationId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_CONVERSATION_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_CONVERSATION_KEY);
    }
  } catch {
    // Ignore
  }
}

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_KEY);
    if (!raw) return DEFAULT_VOICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
    const ttsEngine =
      parsed.ttsEngine === 'neural' || parsed.ttsEngine === 'browser'
        ? parsed.ttsEngine
        : DEFAULT_VOICE_SETTINGS.ttsEngine;
    const neuralVoice =
      parsed.neuralVoice === 'Kore' || parsed.neuralVoice === 'Zephyr'
        ? parsed.neuralVoice
        : DEFAULT_VOICE_SETTINGS.neuralVoice;
    const liveVoice =
      typeof parsed.liveVoice === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(parsed.liveVoice)
        ? parsed.liveVoice
        : DEFAULT_VOICE_SETTINGS.liveVoice;
    return {
      language: typeof parsed.language === 'string' ? parsed.language : DEFAULT_VOICE_SETTINGS.language,
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : DEFAULT_VOICE_SETTINGS.voiceURI,
      rate: typeof parsed.rate === 'number' ? parsed.rate : DEFAULT_VOICE_SETTINGS.rate,
      pitch: typeof parsed.pitch === 'number' ? parsed.pitch : DEFAULT_VOICE_SETTINGS.pitch,
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : DEFAULT_VOICE_SETTINGS.autoSpeak,
      autoSendVoice: typeof parsed.autoSendVoice === 'boolean' ? parsed.autoSendVoice : DEFAULT_VOICE_SETTINGS.autoSendVoice,
      ttsEngine,
      neuralVoice,
      liveVoice,
    };
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

export function saveVoiceSettings(settings: VoiceSettings): void {
  try {
    localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadTheme(): 'dark' | 'light' {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
    return 'dark';
  } catch {
    return 'dark';
  }
}

export function saveTheme(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}

export function loadPrivacyAcknowledged(): boolean {
  try {
    return localStorage.getItem(PRIVACY_ACK_KEY) === 'true';
  } catch {
    return false;
  }
}

export function savePrivacyAcknowledged(value: boolean): void {
  try {
    localStorage.setItem(PRIVACY_ACK_KEY, value ? 'true' : 'false');
  } catch {
    // Ignore
  }
}

export function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

export function formatConversationDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (isToday) {
    return formatTime(timestamp);
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(date);
}
