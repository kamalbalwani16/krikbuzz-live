import React, { useEffect, useRef, useState } from 'react';
import { Send, ShieldAlert } from 'lucide-react';
import { ApiError, api } from '../api';
import type { ChatMessage, User } from '../types';

interface ChatTabProps {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  onRequestAuth: () => void;
}

export function ChatTab({ matchId, messages, user, onRequestAuth }: ChatTabProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ message: string; status: number } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequestAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      await api.sendChat(matchId, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ message: err.message, status: err.status });
      } else {
        setError({ message: 'Failed to send message', status: 500 });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Live fan chat"
      className="flex h-[460px] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-arena-900"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">Fan Chat</h3>
        <span className="text-[10px] text-slate-400">AI-moderated • 5 msgs / 10s</span>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">
            No messages yet. Say hello to the stadium!
          </div>
        ) : (
          messages.map((m) => {
            const mine = m.userId === user?.id;
            return (
              <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <div className="mb-0.5 flex items-center gap-1.5 px-1 text-[10px] text-slate-400">
                  <span className="font-semibold text-slate-300">{m.userName}</span>
                  {m.userRole === 'admin' && (
                    <span className="rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                </div>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                    mine
                      ? 'bg-pitch-600 text-white'
                      : 'border border-slate-700/80 bg-arena-950 text-slate-200'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div
          role="alert"
          className={`mx-3 mb-2 flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] ${
            error.status === 422
              ? 'border-red-500/40 bg-red-500/10 text-red-200'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
          }`}
        >
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {error.status === 422 ? 'Blocked by moderation: ' : ''}
            {error.message}
          </span>
        </div>
      )}

      <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-slate-800 p-3">
        <label htmlFor="chat-input" className="sr-only">
          Chat message
        </label>
        <input
          id="chat-input"
          type="text"
          maxLength={400}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Share your take on the match...' : 'Sign in to chat...'}
          onFocus={() => {
            if (!user) onRequestAuth();
          }}
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-arena-950 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-pitch-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || (Boolean(user) && !text.trim())}
          aria-label="Send chat message"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pitch-500 text-white transition hover:bg-pitch-600 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
