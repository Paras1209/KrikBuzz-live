import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Loader2, Mic, MicOff, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import { ASK_MAX_LEN } from '../shared/constants';
import type { User } from '../shared/types';
import { ApiClientError, api } from '../lib/api';
import { Link } from '../lib/router';
import { useVoiceRecognition } from '../lib/useVoiceRecognition';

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
  const [speakingId, setSpeakingId] = useState<number | null>(null);

  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const stopSpeaking = useCallback(() => {
    if (canSpeak) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors
      }
    }
    setSpeakingId(null);
  }, [canSpeak]);

  const speakText = useCallback(
    (id: number, text: string) => {
      if (!canSpeak) return;
      if (speakingId === id) {
        stopSpeaking();
        return;
      }
      stopSpeaking();
      try {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
        utter.rate = 1.02;
        utter.onend = () => setSpeakingId(null);
        utter.onerror = () => setSpeakingId(null);
        setSpeakingId(id);
        window.speechSynthesis.speak(utter);
      } catch {
        setSpeakingId(null);
      }
    },
    [canSpeak, speakingId, stopSpeaking]
  );

  useEffect(() => {
    return () => stopSpeaking();
  }, [stopSpeaking]);

  const submitQuestion = useCallback(
    async (q: string, fromVoice = false) => {
      const trimmed = q.trim();
      if (!user || !trimmed || asking) return;
      setAsking(true);
      setError(null);
      try {
        const res = await api.ask(matchId, trimmed);
        const itemId = Date.now();
        setHistory((prev) => [
          { id: itemId, question: trimmed, answer: res.answer, refused: res.refused },
          ...prev.slice(0, 9),
        ]);
        setQuestion('');
        if (fromVoice && canSpeak) {
          stopSpeaking();
          try {
            const utter = new SpeechSynthesisUtterance(res.answer);
            utter.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
            utter.rate = 1.02;
            utter.onend = () => setSpeakingId(null);
            utter.onerror = () => setSpeakingId(null);
            setSpeakingId(itemId);
            window.speechSynthesis.speak(utter);
          } catch {
            setSpeakingId(null);
          }
        }
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Could not reach match Q&A. Please try again.'
        );
      } finally {
        setAsking(false);
      }
    },
    [asking, canSpeak, matchId, stopSpeaking, user]
  );

  const voice = useVoiceRecognition({
    onInterim: (transcript) => {
      setQuestion(transcript.slice(0, ASK_MAX_LEN));
    },
    onFinal: (transcript) => {
      const clipped = transcript.slice(0, ASK_MAX_LEN);
      setQuestion(clipped);
      void submitQuestion(clipped, true);
    },
  });

  const handleToggleVoice = () => {
    stopSpeaking();
    setError(null);
    voice.clearError();
    voice.toggle();
  };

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
          Type or tap the mic to ask from recorded match data. Unanswerable questions are refused.
        </p>
      </div>

      <div className="p-5">
        {!user ? (
          <div className="skeuo-well p-4 text-center">
            <p className="text-sm font-semibold text-white">Sign in to ask stats questions</p>
            <p className="mt-1 text-xs text-slate-300">
              Query live top scorers, boundaries, extras, wickets, and run rates by text or voice.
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
                if (voice.listening) voice.stop();
                void submitQuestion(question, false);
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
                placeholder={voice.listening ? 'Listening… speak now' : 'Ask e.g. Who is the top scorer?'}
                disabled={asking}
                className="skeuo-input min-h-[44px] flex-1 px-3.5 text-sm disabled:opacity-60"
              />
              <button
                type="button"
                onClick={handleToggleVoice}
                disabled={asking || !voice.supported}
                aria-pressed={voice.listening}
                aria-label={
                  !voice.supported
                    ? 'Voice input not supported in this browser'
                    : voice.listening
                    ? 'Stop voice input'
                    : 'Ask with your voice'
                }
                title={
                  !voice.supported
                    ? 'Voice input is not supported in this browser'
                    : voice.listening
                    ? 'Stop listening'
                    : 'Ask by voice'
                }
                className={`skeuo-btn-secondary inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:opacity-45 ${
                  voice.listening ? 'ring-2 ring-rose-400 text-rose-300' : 'text-slate-200 hover:text-emerald-300'
                }`}
              >
                {voice.listening ? (
                  <MicOff className="h-4 w-4 animate-pulse text-rose-400" aria-hidden="true" />
                ) : (
                  <Mic className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <button
                type="submit"
                disabled={asking || !question.trim()}
                className="skeuo-btn-primary inline-flex min-h-[44px] items-center justify-center px-4 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {asking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Ask'}
              </button>
            </form>

            {voice.listening ? (
              <p
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 text-xs font-medium text-rose-300"
              >
                <span className="h-2 w-2 rounded-full bg-rose-400 animate-pulse" aria-hidden="true" />
                Listening for your question…
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={asking}
                  onClick={() => void submitQuestion(s, false)}
                  className="skeuo-btn-secondary inline-flex min-h-[36px] items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-100 hover:text-emerald-200"
                >
                  <span>{s}</span>
                  <ArrowUpRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                </button>
              ))}
            </div>

            {error || voice.error ? (
              <p role="alert" className="glass-alert-error px-3.5 py-2.5 text-xs font-medium">
                {error ?? voice.error}
              </p>
            ) : null}

            {history.length > 0 ? (
              <ol className="divide-y divide-white/10 border-t border-white/10 pt-2">
                {history.map((item) => (
                  <li key={item.id} className="py-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-400">{item.question}</p>
                      {canSpeak ? (
                        <button
                          type="button"
                          onClick={() => speakText(item.id, item.answer)}
                          aria-label={speakingId === item.id ? 'Stop speaking answer' : 'Read answer aloud'}
                          title={speakingId === item.id ? 'Stop speaking' : 'Speak answer'}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:text-emerald-300"
                        >
                          {speakingId === item.id ? (
                            <VolumeX className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      ) : null}
                    </div>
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
