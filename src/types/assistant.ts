export type MessageRole = 'user' | 'assistant';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: number;
  inputSource: 'voice' | 'text';
  mode: AppMode;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export type AppMode = 'ai' | 'demo';

export type AssistantStatus =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'error';

export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'reconnecting'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'error';

export type VoiceInteractionMode = 'standard' | 'live';

export type MicPermissionState =
  | 'unknown'
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'unsupported';

export type TtsEngine = 'neural' | 'browser';

export type NeuralVoiceId = 'Kore' | 'Zephyr';

export interface LiveVoiceProfile {
  id: string;
  label: string;
  description: string;
  gender?: string;
  verified?: boolean;
}

export interface VoiceSettings {
  language: string;
  voiceURI: string;
  rate: number;
  pitch: number;
  autoSpeak: boolean;
  autoSendVoice: boolean;
  ttsEngine: TtsEngine;
  neuralVoice: NeuralVoiceId;
  liveVoice: string;
}

export interface SupportedLanguage {
  code: string;
  label: string;
  nativeLabel: string;
}

export interface AppError {
  code: string;
  title: string;
  message: string;
  recoverable: boolean;
}

export interface ServerHealth {
  checked: boolean;
  aiConfigured: boolean;
  model: string;
  ttsModel?: string;
  ttsVoices?: NeuralVoiceId[];
  liveModel?: string;
  liveAvailable?: boolean;
  liveDefaultVoice?: string;
  reachable: boolean;
}
