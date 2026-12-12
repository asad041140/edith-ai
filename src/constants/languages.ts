import type {
  LiveVoiceProfile,
  NeuralVoiceId,
  SupportedLanguage,
  VoiceSettings,
} from '../types/assistant';

export interface NeuralVoiceProfile {
  id: NeuralVoiceId;
  label: string;
  description: string;
}

export const DEFAULT_LIVE_VOICE = 'Aoede';

export const LIVE_VOICE_PROFILES: LiveVoiceProfile[] = [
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

export const NEURAL_VOICE_PROFILES: NeuralVoiceProfile[] = [
  {
    id: 'Kore',
    label: 'EDITH Core (Kore)',
    description: 'Mature, calm, confident female voice identity',
  },
  {
    id: 'Zephyr',
    label: 'EDITH Clarity (Zephyr)',
    description: 'Crisp, warm, natural conversational female voice',
  },
];

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  { code: 'en-US', label: 'English (US)', nativeLabel: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)', nativeLabel: 'English (UK)' },
  { code: 'es-ES', label: 'Spanish', nativeLabel: 'Español' },
  { code: 'fr-FR', label: 'French', nativeLabel: 'Français' },
  { code: 'de-DE', label: 'German', nativeLabel: 'Deutsch' },
  { code: 'it-IT', label: 'Italian', nativeLabel: 'Italiano' },
  { code: 'pt-BR', label: 'Portuguese (BR)', nativeLabel: 'Português' },
  { code: 'ja-JP', label: 'Japanese', nativeLabel: '日本語' },
  { code: 'ko-KR', label: 'Korean', nativeLabel: '한국어' },
  { code: 'zh-CN', label: 'Chinese (Simplified)', nativeLabel: '中文 (简体)' },
  { code: 'hi-IN', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ar-SA', label: 'Arabic', nativeLabel: 'العربية' },
  { code: 'ur-PK', label: 'Urdu', nativeLabel: 'اردو' },
];

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  language: 'en-US',
  voiceURI: '',
  rate: 1.0,
  pitch: 1.0,
  autoSpeak: true,
  autoSendVoice: true,
  ttsEngine: 'neural',
  neuralVoice: 'Kore',
  liveVoice: DEFAULT_LIVE_VOICE,
};

export const QUICK_STARTER_PROMPTS = [
  'Summarize the key differences between solar and wind energy in 3 sentences.',
  'Help me draft a concise status update for my engineering team.',
  'Give me a 2-minute focus routine before an important presentation.',
  'Explain how browser speech synthesis works in plain language.',
];
