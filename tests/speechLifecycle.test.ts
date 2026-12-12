import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendSpeechFinalChunk,
  beginSpeechSession,
  consumeSpeechFinalResult,
  createInitialSpeechSessionState,
  markSpeechAborted,
  markSpeechUserStopped,
} from '../src/utils/speechLifecycle.ts';
import { splitTextForSpeech, stripMarkdownForSpeech } from '../src/utils/speechText.ts';

test('intentional stopListening preserves and emits final transcript for the active conversation', () => {
  let state = createInitialSpeechSessionState();
  state = beginSpeechSession(state, 'conv_1');
  const sessionId = state.sessionId;

  state = appendSpeechFinalChunk(state, 'Hello EDITH');
  state = appendSpeechFinalChunk(state, 'what is the weather?');
  state = markSpeechUserStopped(state);

  const { nextState, transcriptToEmit } = consumeSpeechFinalResult(
    state,
    sessionId,
    'conv_1'
  );

  assert.equal(transcriptToEmit, 'Hello EDITH what is the weather?');
  assert.equal(nextState.finalBuffer, '');
});

test('abortListening discards pending final transcript and prevents emission on end', () => {
  let state = createInitialSpeechSessionState();
  state = beginSpeechSession(state, 'conv_1');
  const sessionId = state.sessionId;

  state = appendSpeechFinalChunk(state, 'Draft voice message');
  state = markSpeechAborted(state);

  // Even if late recognition result events arrive after abort, buffer stays discarded
  state = appendSpeechFinalChunk(state, 'late tail');

  const { nextState, transcriptToEmit } = consumeSpeechFinalResult(
    state,
    sessionId,
    'conv_1'
  );

  assert.equal(transcriptToEmit, null);
  assert.equal(nextState.finalBuffer, '');
});

test('switching conversations mid-utterance blocks transcript from entering the new conversation', () => {
  let state = createInitialSpeechSessionState();
  state = beginSpeechSession(state, 'conv_old');
  const oldSessionId = state.sessionId;

  state = appendSpeechFinalChunk(state, 'Message meant for old chat');

  // Even without explicit abort, conversation ID mismatch blocks cross-chat emission
  const { transcriptToEmit } = consumeSpeechFinalResult(
    state,
    oldSessionId,
    'conv_new'
  );

  assert.equal(transcriptToEmit, null);
});

test('stripMarkdownForSpeech removes list, blockquote, heading, emphasis, and code syntax', () => {
  const markdown = [
    '## Summary',
    '> Quoted note here.',
    '- First **bold** point',
    '* Second *italic* item',
    '1. Third [link text](https://example.com)',
    '```js\nconst x = 1;\n```',
  ].join('\n');

  const cleaned = stripMarkdownForSpeech(markdown);
  assert.equal(
    cleaned,
    'Summary Quoted note here. First bold point Second italic item Third link text Code snippet omitted.'
  );
});

test('splitTextForSpeech chunks long responses at sentence boundaries within limit', () => {
  const text = [
    'First sentence explains the core concept clearly.',
    'Second sentence expands on how voice synthesis handles pauses and pacing.',
    'Third sentence gives a practical example for everyday conversation.',
  ].join(' ');

  const chunks = splitTextForSpeech(text, 100);
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 100);
  }
  assert.equal(chunks.join(' '), text);
});
