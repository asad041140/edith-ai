import { Mic, ShieldCheck, X } from 'lucide-react';
import { useRef } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface PrivacyNoticeModalProps {
  isOpen: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function PrivacyNoticeModal({
  isOpen,
  onConfirm,
  onCancel,
}: PrivacyNoticeModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap({
    isOpen,
    containerRef: modalRef,
    onClose: onCancel,
  });

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
    >
      <div
        className="fixed inset-0 bg-[#02050E]/75 backdrop-blur-xs"
        onClick={onCancel}
        aria-hidden="true"
      />

      <div
        ref={modalRef}
        tabIndex={-1}
        className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 dark:border-cyan-500/25 bg-white/95 dark:bg-[#081022]/95 backdrop-blur-xl p-6 text-slate-900 dark:text-slate-100 shadow-2xl dark:shadow-[0_0_50px_rgba(6,182,212,0.16)] space-y-5 focus:outline-none"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-500/20 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="privacy-modal-title"
                className="font-display text-base font-semibold tracking-tight"
              >
                Microphone &amp; Voice Privacy
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Before enabling voice input
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Close privacy notice"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-cyan-200 hover:bg-slate-100 dark:hover:bg-cyan-500/10 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <p>
            EDITH AI requests microphone access only when you activate voice
            input or start a Gemini Live conversation.
          </p>
          <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 border-t border-b border-slate-200/90 dark:border-cyan-500/20 py-3">
            <li className="flex items-start gap-2">
              <span className="font-semibold text-cyan-700 dark:text-cyan-400">
                1.
              </span>
              <span>
                Listening starts only when you click Speak or connect Gemini
                Live, and stops whenever you mute, stop, or disconnect.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-semibold text-cyan-700 dark:text-cyan-400">
                2.
              </span>
              <span>
                No background listening and no permanently stored audio
                recordings on disk or database.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-semibold text-cyan-700 dark:text-cyan-400">
                3.
              </span>
              <span>
                You can type messages instead or delete conversation history at
                any time.
              </span>
            </li>
          </ul>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white px-4 py-2.5 text-sm font-medium shadow-sm dark:shadow-[0_0_20px_rgba(6,182,212,0.28)] transition-all min-h-[42px] focus-visible:outline-2 focus-visible:outline-cyan-500"
          >
            <Mic className="h-4 w-4 shrink-0" />
            <span>Continue &amp; Allow Mic</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-cyan-500/25 bg-slate-50/70 dark:bg-[#0B152C]/80 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#101E3D] transition-colors min-h-[42px] focus-visible:outline-2 focus-visible:outline-cyan-500"
          >
            Type Instead
          </button>
        </div>
      </div>
    </div>
  );
}
