import { useState } from 'react';
import { ArrowUpRight, Loader2, ShieldCheck } from 'lucide-react';
import { ASK_MAX_LEN } from '../shared/constants';
import type { User } from '../shared/types';
import { ApiClientError, api } from '../lib/api';
import { Link } from '../lib/router';

interface QaItem {
  id: number;
  question: string;
  answer: string;
  refused: boolean;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  "What's the score?",
  'How many sixes?',
  'Who has the most wickets?',
  'Who will win?',
];

export function AskPanel({
  matchId,
  user,
}: {
  matchId: string;
  user: User | null;
}) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<QaItem[]>([]);

  async function submitQuestion(q: string) {
    const trimmed = q.trim();
    if (!user || !trimmed || asking) return;
    setAsking(true);
    setError(null);
    try {
      const res = await api.ask(matchId, trimmed);
      setHistory((prev) => [
        { id: Date.now(), question: trimmed, answer: res.answer, refused: res.refused },
        ...prev.slice(0, 9),
      ]);
      setQuestion('');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not reach match Q&A. Please try again.'
      );
    } finally {
      setAsking(false);
    }
  }

  return (
    <section
      aria-label="Ask the match"
      className="glass-card flex flex-col overflow-hidden"
    >
      <div className="border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-white">Ask the match</h2>
        </div>
        <p className="mt-1 text-xs text-slate-300">
          Answered strictly from recorded match data. Unanswerable questions are refused.
        </p>
      </div>

      <div className="p-5">
        {!user ? (
          <div className="skeuo-well p-4 text-center">
            <p className="text-sm font-semibold text-white">Sign in to ask stats questions</p>
            <p className="mt-1 text-xs text-slate-300">
              Query live top scorers, boundaries, extras, wickets, and run rates.
            </p>
            <Link
              to="/login"
              className="skeuo-btn-primary mt-4 inline-flex min-h-[44px] items-center px-5 text-xs font-semibold"
            >
              Sign in
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitQuestion(question);
              }}
              className="flex items-center gap-2"
            >
              <label htmlFor="ask-input" className="sr-only">
                Ask a question about the match
              </label>
              <input
                id="ask-input"
                type="text"
                maxLength={ASK_MAX_LEN}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask e.g. Who is the top scorer?"
                disabled={asking}
                className="skeuo-input min-h-[44px] flex-1 px-3.5 text-sm disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={asking || !question.trim()}
                className="skeuo-btn-primary inline-flex min-h-[44px] items-center justify-center px-4 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {asking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Ask'}
              </button>
            </form>

            <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={asking}
                  onClick={() => void submitQuestion(s)}
                  className="skeuo-btn-secondary inline-flex min-h-[36px] items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-100 hover:text-emerald-200"
                >
                  <span>{s}</span>
                  <ArrowUpRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                </button>
              ))}
            </div>

            {error ? (
              <p role="alert" className="glass-alert-error px-3.5 py-2.5 text-xs font-medium">
                {error}
              </p>
            ) : null}

            {history.length > 0 ? (
              <ol className="divide-y divide-white/10 border-t border-white/10 pt-2">
                {history.map((item) => (
                  <li key={item.id} className="py-3">
                    <p className="text-xs font-semibold text-slate-400">{item.question}</p>
                    <p
                      className={`mt-1 text-sm leading-relaxed ${
                        item.refused ? 'text-amber-200' : 'text-slate-100'
                      }`}
                    >
                      {item.answer}
                    </p>
                    {item.refused ? (
                      <p className="mt-1 text-[11px] font-medium text-amber-300">
                        Refused · Outside recorded match data
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-xs text-slate-400">
                Ask about current score, run rate, top scorer, wickets, boundaries, extras, overs, or leaderboard leader.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
