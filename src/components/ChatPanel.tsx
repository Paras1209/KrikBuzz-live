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
      className="glass-card flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <h2 className="text-base font-semibold text-white">Fan chat</h2>
        <span className="text-xs text-slate-400">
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
                    className={`font-semibold ${isMe ? 'text-emerald-300' : 'text-white'}`}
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
                <p className="mt-0.5 break-words leading-relaxed text-slate-200">{msg.text}</p>
              </li>
            );
          })
        )}
      </ol>

      <div className="border-t border-white/10 bg-black/15 p-4">
        {!user ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-300">Sign in to join the live fan chat.</p>
            <Link
              to="/login"
              className="skeuo-btn-primary inline-flex min-h-[40px] items-center px-4 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2">
            {error ? (
              <p
                role="alert"
                className={`px-3.5 py-2.5 text-xs font-medium ${
                  cooldown > 0 ? 'glass-alert-warn' : 'glass-alert-error'
                }`}
              >
                {error}
                {cooldown > 0 ? ` (${cooldown}s)` : ''}
              </p>
            ) : null}
            <div className="flex items-center gap-2.5">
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
                className="skeuo-input min-h-[44px] flex-1 px-3.5 text-sm disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || cooldown > 0 || !text.trim()}
                aria-label="Send message"
                className="skeuo-btn-primary inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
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
