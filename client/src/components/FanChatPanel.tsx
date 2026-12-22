import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { api } from '../api.ts';
import type { ChatMessage, UserPublic } from '../types.ts';

export default function FanChatPanel({
  matchId,
  messages,
  user,
  token,
  onOpenAuth,
}: {
  matchId: string;
  messages: ChatMessage[];
  user: UserPublic | null;
  token: string | null;
  onOpenAuth: () => void;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !token) {
      onOpenAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    setSending(true);
    setError('');
    try {
      await api.sendChat(matchId, trimmed, token);
      setText('');
    } catch (err: any) {
      if (err?.status === 429) {
        setError(`Slow down! ${err.message}`);
      } else if (err?.status === 422) {
        setError(`Moderation blocked: ${err.message}`);
      } else {
        setError(err?.message || 'Could not send message');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 flex flex-col h-[460px]">
      <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between rounded-t-xl">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
          <MessageSquare className="w-4 h-4 text-brand-600" aria-hidden="true" />
          Fan Chat
        </h3>
        <span className="text-[10px] font-semibold text-slate-500">5 msgs / 10s • AI moderated</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5" aria-live="polite">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-400 text-center px-4">
            No messages yet. Kick off the match conversation!
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-900">{m.user_name}</span>
                {m.user_role === 'admin' && (
                  <span className="text-[9px] uppercase font-bold px-1 py-0.2 rounded bg-brand-100 text-brand-800">
                    admin
                  </span>
                )}
                <span className="text-[10px] text-slate-400 tabular-nums">
                  {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <p className="text-slate-700 mt-0.5 leading-snug break-words">{m.text}</p>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mb-2 flex items-start gap-1.5 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-2"
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSend} className="p-3 border-t border-slate-100 flex gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          placeholder={user ? 'Say something about the match...' : 'Sign in to join fan chat...'}
          aria-label="Chat message"
          className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send chat message"
          className="px-3 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1 transition"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
