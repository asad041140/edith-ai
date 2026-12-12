import { ArrowUp, Eraser, Square } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface TextComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancelRequest: () => void;
  onClearConversation: () => void;
  isProcessing: boolean;
  hasMessages: boolean;
  isListening: boolean;
}

export function TextComposer({
  value,
  onChange,
  onSubmit,
  onCancelRequest,
  onClearConversation,
  isProcessing,
  hasMessages,
  isListening,
}: TextComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (value.trim() && !isProcessing) {
        onSubmit();
      }
    }
  };

  return (
    <div className="border-t border-slate-200/90 dark:border-cyan-500/20 bg-white/85 dark:bg-[#070E1F]/90 backdrop-blur-md px-3.5 sm:px-6 lg:px-8 py-3 sm:py-3.5 shrink-0">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim() && !isProcessing) {
            onSubmit();
          }
        }}
        className="mx-auto max-w-3xl"
      >
        <div className="flex items-end gap-2 rounded-2xl border border-slate-200 dark:border-cyan-500/25 bg-slate-50/90 dark:bg-[#0B142B]/90 p-2 focus-within:border-sky-500 dark:focus-within:border-cyan-400 focus-within:ring-1 focus-within:ring-sky-500 dark:focus-within:ring-cyan-400 transition-colors shadow-[0_2px_20px_-8px_rgba(34,211,238,0.18)]">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isListening
                ? 'Listening to your voice… or type here'
                : 'Send a command or message to EDITH…'
            }
            aria-label="Message input"
            className="min-w-0 flex-1 resize-none bg-transparent px-2.5 sm:px-3 py-2 text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none max-h-40 min-h-[40px]"
          />

          <div className="flex items-center gap-1.5 shrink-0 pb-0.5">
            {hasMessages && !isProcessing && (
              <button
                type="button"
                onClick={onClearConversation}
                aria-label="Clear current conversation"
                title="Clear conversation"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-400"
              >
                <Eraser className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}

            {isProcessing ? (
              <button
                type="button"
                onClick={onCancelRequest}
                aria-label="Stop generating response"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-3.5 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!value.trim()}
                aria-label="Send message"
                className="inline-flex h-10 w-10 sm:w-auto sm:px-4 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-600 hover:from-sky-500 hover:to-cyan-500 disabled:from-slate-200 disabled:to-slate-200 dark:disabled:from-slate-800 dark:disabled:to-slate-800 text-white disabled:text-slate-400 dark:disabled:text-slate-600 text-sm font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
              >
                <ArrowUp className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Send</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-1 text-[11px] text-slate-600 dark:text-slate-400">
          <span>Enter to send · Shift+Enter for new line</span>
          <span className="hidden sm:inline">Text alternative always available</span>
        </div>
      </form>
    </div>
  );
}
