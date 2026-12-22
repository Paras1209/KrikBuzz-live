import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { CHAT_MAX_LEN, CHAT_RATE_LIMIT } from '../shared/constants';
import type { ChatMessage, User } from '../shared/types';
import { ApiClientError, api } from '../lib/api';
import { Link } from '../lib/router';
import { EmptyState } from './StateFeedback';

export function ChatPanel({
  matchId,
  messages,
  user,
}: {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const listRef = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!user || !trimmed || sending || cooldown > 0) return;

    setSending(true);
    setError(null);
    try {
      await api.postChat(matchId, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429) {
          setCooldown(err.retryAfterSec ?? 5);
        }
        setError(err.message);
      } else {
        setError('Could not send message. Please try again.');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      aria-label="Fan chat"
      className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white"
    >
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
        <h2 className="text-sm font-semibold text-slate-900">Fan chat</h2>
        <span className="text-xs text-slate-500">
          {CHAT_RATE_LIMIT.limit} msgs / {Math.round(CHAT_RATE_LIMIT.windowMs / 1000)}s · Moderated
        </span>
      </div>

      <ol
        ref={listRef}
        className="max-h-[380px] min-h-[240px] flex-1 space-y-3 overflow-y-auto px-5 py-4"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <EmptyState
            title="Chat is quiet"
            description="Start the conversation about the match. Messages appear live for everyone."
          />
        ) : (
          messages.map((msg) => {
            const isMe = user && msg.userId === user.id;
            return (
              <li key={msg.id} className="text-sm">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`font-semibold ${isMe ? 'text-emerald-700' : 'text-slate-900'}`}
                  >
                    {msg.name}
                  </span>
                  <time className="text-[11px] text-slate-400 tabular-nums">
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <p className="mt-0.5 break-words leading-relaxed text-slate-700">{msg.text}</p>
              </li>
            );
          })
        )}
      </ol>

      <div className="border-t border-slate-100 bg-slate-50/70 p-4">
        {!user ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-600">Sign in to join the live fan chat.</p>
            <Link
              to="/login"
              className="inline-flex min-h-[40px] items-center rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0"
            >
              Sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2">
            {error ? (
              <p
                role="alert"
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  cooldown > 0 ? 'bg-amber-50 text-amber-900' : 'bg-red-50 text-red-800'
                }`}
              >
                {error}
                {cooldown > 0 ? ` (${cooldown}s)` : ''}
              </p>
            ) : null}
            <div className="flex items-center gap-2">
              <label htmlFor="chat-input" className="sr-only">
                Send a message to fan chat
              </label>
              <input
                id="chat-input"
                type="text"
                maxLength={CHAT_MAX_LEN}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={cooldown > 0 ? `Slow down (${cooldown}s)...` : 'Say something about the match...'}
                disabled={sending || cooldown > 0}
                className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 disabled:bg-slate-100"
              />
              <button
                type="submit"
                disabled={sending || cooldown > 0 || !text.trim()}
                aria-label="Send message"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-emerald-700 px-4 text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-right text-[11px] text-slate-400 tabular-nums">
              {text.length}/{CHAT_MAX_LEN}
            </p>
          </form>
        )}
      </div>
    </section>
  );
}
