export function stripMarkdownForSpeech(input: string): string {
  return input
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits cleaned speech text into bounded chunks at sentence boundaries
 * (falling back to comma/word boundaries) so long responses do not stall
 * desktop Chromium speech synthesis.
 */
export function splitTextForSpeech(cleanedText: string, maxChunkLength = 220): string[] {
  const normalized = cleanedText.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkLength) return [normalized];

  // Split on sentence-ending punctuation followed by whitespace
  const sentences = normalized.split(/(?<=[.!?।؟。！？])\s+/);
  const chunks: string[] = [];
  let current = '';

  const pushOversizedSegment = (segment: string) => {
    const words = segment.split(/\s+/);
    let line = '';
    for (const word of words) {
      if (!word) continue;
      if (word.length > maxChunkLength) {
        if (line) {
          chunks.push(line);
          line = '';
        }
        for (let i = 0; i < word.length; i += maxChunkLength) {
          chunks.push(word.slice(i, i + maxChunkLength));
        }
        continue;
      }
      const next = line ? `${line} ${word}` : word;
      if (next.length <= maxChunkLength) {
        line = next;
      } else {
        if (line) chunks.push(line);
        line = word;
      }
    }
    if (line) chunks.push(line);
  };

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    if (trimmed.length > maxChunkLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushOversizedSegment(trimmed);
      continue;
    }

    const candidate = current ? `${current} ${trimmed}` : trimmed;
    if (candidate.length <= maxChunkLength) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = trimmed;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}
