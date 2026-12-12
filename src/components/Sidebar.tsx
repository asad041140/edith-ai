import { MessageSquare, Plus, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import type { Conversation } from '../types/assistant';
import { formatConversationDate } from '../utils/storage';

interface SidebarProps {
  conversations: Conversation[];
  activeConversationId: string;
  isOpen: boolean;
  onClose: () => void;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  onClearAllHistory: () => void;
}

export function Sidebar({
  conversations,
  activeConversationId,
  isOpen,
  onClose,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onClearAllHistory,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setConfirmClearAll(false);
    }
  }, [isOpen]);

  useFocusTrap({
    isOpen,
    containerRef: mobileDrawerRef,
    onClose,
  });

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [conversations, searchQuery]);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white/90 dark:bg-[#070D1D]/95 backdrop-blur-md border-r border-slate-200/90 dark:border-cyan-500/20 text-slate-900 dark:text-slate-100">
      {/* Brand Row */}
      <div className="flex items-center justify-between px-4 h-16 border-b border-slate-200/90 dark:border-cyan-500/15 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-400/50 dark:border-cyan-400/45 bg-gradient-to-br from-sky-600 to-cyan-600 dark:from-cyan-500/25 dark:to-blue-600/35 text-white dark:text-cyan-300 font-display text-sm font-bold tracking-tight shadow-[0_0_16px_-4px_rgba(34,211,238,0.45)]">
            E
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-semibold tracking-tight whitespace-nowrap truncate">
              EDITH AI
            </div>
            <div className="text-[11px] text-slate-500 dark:text-cyan-300/75 whitespace-nowrap truncate">
              Your Personal AI Assistant
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close conversation sidebar"
          className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-cyan-200 hover:bg-slate-100 dark:hover:bg-cyan-500/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Action + Search */}
      <div className="p-4 space-y-3 border-b border-slate-200/80 dark:border-cyan-500/15 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewConversation();
            onClose();
          }}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-600 hover:from-sky-500 hover:to-cyan-500 active:from-sky-700 active:to-cyan-700 text-white px-4 py-2.5 text-sm font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 min-h-[42px] shadow-[0_4px_18px_-4px_rgba(14,165,233,0.45)]"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>New Conversation</span>
        </button>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversation history"
            className="w-full rounded-xl border border-slate-200 dark:border-cyan-500/20 bg-slate-50/90 dark:bg-[#0B142B]/85 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-sky-500 dark:focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:focus:ring-cyan-400 min-h-[40px]"
          />
        </div>
      </div>

      {/* History List */}
      <div
        className="flex-1 overflow-y-auto px-3 py-3 space-y-1.5"
        role="list"
        aria-label="Conversation history"
      >
        <div className="px-2 pb-1 flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
          <span>Conversations</span>
          <span className="font-mono tabular-nums">{conversations.length}</span>
        </div>

        {filteredConversations.length === 0 ? (
          <div className="px-3 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {searchQuery.trim()
              ? 'No matching conversations.'
              : 'No saved conversations yet.'}
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const isActive = conv.id === activeConversationId;
            return (
              <div
                key={conv.id}
                role="listitem"
                className={`group flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors ${
                  isActive
                    ? 'border-sky-300 dark:border-cyan-400/40 bg-sky-50/80 dark:bg-cyan-500/10 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-white/[0.04] hover:border-slate-200/80 dark:hover:border-cyan-500/15'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectConversation(conv.id);
                    onClose();
                  }}
                  className="flex-1 min-w-0 text-left flex items-start gap-2.5 py-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 rounded"
                >
                  <MessageSquare
                    className={`h-4 w-4 mt-0.5 shrink-0 ${
                      isActive
                        ? 'text-sky-600 dark:text-cyan-300'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">
                      {conv.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        {formatConversationDate(conv.updatedAt)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {conv.messages.length}{' '}
                        {conv.messages.length === 1 ? 'msg' : 'msgs'}
                      </span>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConversation(conv.id);
                  }}
                  aria-label={`Delete conversation ${conv.title}`}
                  title="Delete conversation"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:text-slate-500 dark:hover:text-rose-400 hover:bg-slate-200/70 dark:hover:bg-rose-500/15 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100 transition-opacity focus-visible:outline-2 focus-visible:outline-cyan-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Privacy & Clear All */}
      <div className="p-4 border-t border-slate-200/90 dark:border-cyan-500/15 space-y-3 shrink-0 bg-slate-50/75 dark:bg-[#060B18]/80">
        <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          <ShieldCheck
            className="h-4 w-4 shrink-0 mt-0.5 text-sky-600 dark:text-cyan-400"
            aria-hidden="true"
          />
          <span>
            No background listening or stored audio recordings. History stays in
            this browser.
          </span>
        </div>

        {conversations.some((c) => c.messages.length > 0) || conversations.length > 1 ? (
          confirmClearAll ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearAllHistory();
                  setConfirmClearAll(false);
                }}
                className="flex-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white px-3 py-2 text-xs font-medium transition-colors min-h-[36px]"
              >
                Confirm Delete All
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[36px]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-cyan-500/20 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 hover:border-rose-300 dark:hover:border-rose-500/40 transition-colors min-h-[38px]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete All History</span>
            </button>
          )
        ) : null}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Static Sidebar (1024px+); Mobile & Tablet use collapsible drawer */}
      <aside className="hidden lg:block w-[256px] xl:w-[276px] shrink-0 h-full">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Conversation history drawer"
        >
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs"
            onClick={onClose}
            aria-hidden="true"
          />
          <aside
            ref={mobileDrawerRef}
            tabIndex={-1}
            className="relative z-50 w-[290px] max-w-[85vw] h-full shadow-2xl focus:outline-none"
          >
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
