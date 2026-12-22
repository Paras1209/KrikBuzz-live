import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock } from 'lucide-react';
import { BUCKETS, POINTS_ADJACENT, POINTS_EXACT } from '../shared/constants';
import type { Bucket, PredictionTarget, PredictionView, User } from '../shared/types';
import { ApiClientError, api } from '../lib/api';
import { Link } from '../lib/router';
import { EmptyState, ErrorState, LoadingState } from './StateFeedback';

const BUCKET_META: Record<Bucket, { label: string; hint: string }> = {
  '0-5': { label: '0–5 runs', hint: 'Tight over' },
  '6-10': { label: '6–10 runs', hint: 'Par scoring' },
  '11+': { label: '11+ runs', hint: 'Big over' },
};

export function PredictionPanel({
  matchId,
  cycle,
  target,
  user,
  lastOverScoredAt,
}: {
  matchId: string;
  cycle: number;
  target: PredictionTarget;
  user: User | null;
  lastOverScoredAt: number;
}) {
  const [predictions, setPredictions] = useState<PredictionView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<Bucket | null>(null);

  const loadPredictions = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getMyPredictions(matchId);
      setPredictions(res.predictions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your predictions.');
    } finally {
      setLoading(false);
    }
  }, [matchId, user]);

  useEffect(() => {
    void loadPredictions();
  }, [loadPredictions, lastOverScoredAt]);

  const currentPick = predictions.find(
    (p) =>
      p.innings === target.innings &&
      p.over === target.over &&
      (p.cycle === cycle || p.cycle === cycle + 1)
  );

  async function submitBucket(bucket: Bucket) {
    if (!user || submitting) return;
    setSubmitting(bucket);
    setSubmitError(null);
    try {
      const res = await api.createPrediction(matchId, {
        innings: target.innings,
        over: target.over,
        bucket,
      });
      setPredictions((prev) => [res.prediction, ...prev.filter((p) => p.id !== res.prediction.id)]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
      } else {
        setSubmitError('Could not save prediction. Please try again.');
      }
      // Refresh in case the over rolled over during the request
      void loadPredictions();
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Next over prediction</h2>
            <p className="mt-1 text-xs text-slate-500">
              Innings {target.innings} · Over {target.over + 1} (index {target.over}) · {POINTS_EXACT} pts exact, {POINTS_ADJACENT} pts adjacent
            </p>
          </div>
          {currentPick ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Locked in
            </span>
          ) : null}
        </div>

        {!user ? (
          <div className="mt-5 rounded-xl bg-slate-50 p-4 text-center">
            <Lock className="mx-auto h-5 w-5 text-slate-400" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-slate-900">Sign in to predict overs</p>
            <p className="mt-1 text-xs text-slate-500">
              Pick the run bucket before each over starts and climb the live leaderboard.
            </p>
            <Link
              to="/login"
              className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-emerald-700 px-5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              Sign in to play
            </Link>
          </div>
        ) : (
          <div className="mt-4">
            <div className="grid grid-cols-3 gap-2.5">
              {BUCKETS.map((bucket) => {
                const isSelected = currentPick?.bucket === bucket;
                const isDisabled = Boolean(currentPick) || submitting !== null;
                return (
                  <button
                    key={bucket}
                    type="button"
                    disabled={isDisabled}
                    aria-pressed={isSelected}
                    onClick={() => void submitBucket(bucket)}
                    className={`flex min-h-[68px] flex-col items-center justify-center rounded-xl border px-2 py-3 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                      isSelected
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : isDisabled
                          ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                          : 'border-slate-200 bg-white text-slate-900 hover:border-emerald-600 hover:bg-emerald-50/50'
                    }`}
                  >
                    <span className="font-[family-name:var(--font-mono)] text-sm font-semibold tabular-nums">
                      {submitting === bucket ? '...' : BUCKET_META[bucket].label}
                    </span>
                    <span
                      className={`mt-0.5 text-[11px] ${
                        isSelected ? 'text-emerald-100' : 'text-slate-500'
                      }`}
                    >
                      {BUCKET_META[bucket].hint}
                    </span>
                  </button>
                );
              })}
            </div>

            {currentPick ? (
              <p className="mt-3 text-xs font-medium text-emerald-800">
                Your pick ({currentPick.bucket} runs) is locked for innings {target.innings}, over {target.over + 1}.
              </p>
            ) : null}

            {submitError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
              >
                {submitError}
              </p>
            ) : null}
          </div>
        )}
      </section>

      {user ? (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">Your recent picks</h3>
          </div>
          {loading ? (
            <LoadingState label="Loading picks..." />
          ) : error ? (
            <ErrorState message={error} onRetry={() => void loadPredictions()} />
          ) : predictions.length === 0 ? (
            <EmptyState
              title="No predictions yet"
              description="Lock in your first pick above before the next over begins."
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {predictions.slice(0, 12).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                  <div>
                    <p className="font-medium text-slate-900 tabular-nums">
                      Inn {p.innings} · Over {p.over + 1} · Pick {p.bucket}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {p.status === 'scored' && p.actualRuns !== null
                        ? `Actual: ${p.actualRuns} runs (${p.actualBucket})`
                        : 'Awaiting end of over'}
                    </p>
                  </div>
                  <span
                    className={`font-[family-name:var(--font-mono)] text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                      p.status === 'scored'
                        ? p.points === POINTS_EXACT
                          ? 'text-emerald-700'
                          : p.points === POINTS_ADJACENT
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        : 'text-slate-400'
                    }`}
                  >
                    {p.status === 'scored' ? `+${p.points} pts` : 'Pending'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
