/**
 * Local scripted preview responses used ONLY when the user explicitly selects
 * Demo Mode. Production AI Mode never calls this module.
 */
export function buildDemoPreviewReply(userInput: string, language: string): string {
  const lower = userInput.toLowerCase();

  if (lower.includes('hello') || lower.includes('hi') || lower.includes('hey')) {
    return `[Demo Mode Preview] Hello! Voice recognition, playback controls, and conversation history are active in local preview (${language}). Switch to AI Mode whenever a server Gemini key is configured for live responses.`;
  }

  if (lower.includes('privacy') || lower.includes('microphone') || lower.includes('record')) {
    return '[Demo Mode Preview] EDITH AI only listens while the microphone button is actively engaged. No audio recordings are stored or uploaded by this app, and conversation text stays in your browser until you delete it.';
  }

  if (lower.includes('help') || lower.includes('what can you do')) {
    return '[Demo Mode Preview] You can test voice dictation with your browser microphone, adjust speech language, rate, and voice in Voice Settings, and use play, pause, and stop controls on any assistant reply.';
  }

  return `[Demo Mode Preview] Received your message: "${userInput.slice(0, 140)}${userInput.length > 140 ? '…' : ''}". This is a local preview response so you can test voice controls and speech playback. Switch to AI Mode for live Gemini answers.`;
}
