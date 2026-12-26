import { useState } from 'react';
import { CheckCircle2, Lock, Trophy } from 'lucide-react';
import { ApiError, api } from '../api';
import type {
  LeaderboardEntry,
  MatchScorecard,
  Prediction,
  PredictionBucket,
  User,
} from '../types';

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5 runs', hint: 'Quiet over' },
  { value: '6-10', label: '6–10 runs', hint: 'Balanced' },
  { value: '11+', label: '11+ runs', hint: 'Big over' },
];

interface PredictTabProps {
  scorecard: MatchScorecard;
  user: User | null;
  predictions: Prediction[];
  leaderboard: LeaderboardEntry[];
  onPredictionCreated: (pred: Prediction) => void;
  onRequestAuth: () => void;
}

export function PredictTab({
  scorecard,
  user,
  predictions,
  leaderboard,
  onPredictionCreated,
  onRequestAuth,
}: PredictTabProps) {
  const [submitting, setSubmitting] = useState<PredictionBucket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const targetInnings =
    scorecard.status === 'innings_break' ? 2 : scorecard.currentInnings;
  const targetOver = scorecard.nextOpenOver;
  const alreadyPredicted = targetOver
    ? predictions.find((p) => p.innings === targetInnings && p.over === targetOver)
    : undefined;

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!user) {
      onRequestAuth();
      return;
    }
    if (!targetOver) return;

    setError(null);
    setSuccess(null);
    setSubmitting(bucket);
    try {
      const res = await api.submitPrediction(
        scorecard.matchId,
        targetInnings,
        targetOver,
        bucket
      );
      onPredictionCreated(res.prediction);
      setSuccess(`Locked in "${bucket}" for Innings ${targetInnings}, Over ${targetOver}!`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to submit prediction');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <section className="rounded-2xl border border-slate-800 bg-arena-900 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Predict Next Over</h3>
            <p className="text-[11px] text-slate-400">
              +10 pts exact bucket • +3 pts adjacent bucket • Locks at first ball
            </p>
          </div>
          {targetOver ? (
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
              Inn {targetInnings} • Ov {targetOver}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-400">
              <Lock className="h-3 w-3" /> Closed
            </span>
          )}
        </div>

        {!user && (
          <div className="mb-3 rounded-xl border border-slate-700 bg-arena-950/70 p-3 text-xs text-slate-300">
            <button
              type="button"
              onClick={onRequestAuth}
              className="font-semibold text-emerald-400 underline hover:text-emerald-300"
            >
              Sign in or sign up
            </button>{' '}
            to submit your over prediction and join the live leaderboard.
          </div>
        )}

        {alreadyPredicted ? (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              You predicted <strong className="font-mono">{alreadyPredicted.bucket}</strong> runs
              for Innings {alreadyPredicted.innings}, Over {alreadyPredicted.over}. Waiting for over
              to finish!
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((b) => (
              <button
                key={b.value}
                type="button"
                disabled={!targetOver || submitting !== null}
                onClick={() => handlePredict(b.value)}
                className="flex flex-col items-center rounded-xl border border-slate-700 bg-arena-950 px-2 py-3 text-center transition hover:border-pitch-500 hover:bg-pitch-900/40 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="font-mono text-sm font-bold text-white">{b.label}</span>
                <span className="mt-0.5 text-[10px] text-slate-400">
                  {submitting === b.value ? 'Saving...' : b.hint}
                </span>
              </button>
            ))}
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 text-xs text-red-300">
            {error}
          </p>
        )}
        {success && (
          <p role="status" className="mt-3 text-xs text-emerald-300">
            {success}
          </p>
        )}
      </section>

      {/* Personal predictions */}
      {user && predictions.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-arena-900 p-4">
          <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-300">
            Your Predictions
          </h3>
          <div className="space-y-1.5">
            {predictions.slice(0, 8).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-arena-950/60 px-3 py-2 text-xs"
              >
                <span className="text-slate-300">
                  Inn {p.innings}, Ov {p.over} — picked{' '}
                  <strong className="font-mono text-white">{p.bucket}</strong>
                </span>
                {p.scored ? (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                      p.points === 10
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : p.points === 3
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {p.actualRuns}r → +{p.points}
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500">Pending</span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Leaderboard */}
      <section className="overflow-hidden rounded-2xl border border-slate-800 bg-arena-900">
        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
          <Trophy className="h-4 w-4 text-amber-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Live Leaderboard
          </h3>
        </div>
        {leaderboard.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-slate-500">
            No predictions yet. Be the first on the board!
          </p>
        ) : (
          <ul className="divide-y divide-slate-800/80">
            {leaderboard.map((entry) => (
              <li
                key={entry.userId}
                className={`flex items-center justify-between px-4 py-2.5 text-xs ${
                  entry.userId === user?.id ? 'bg-pitch-900/25' : ''
                }`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                      entry.rank === 1
                        ? 'bg-amber-400 text-slate-950'
                        : entry.rank === 2
                        ? 'bg-slate-300 text-slate-950'
                        : entry.rank === 3
                        ? 'bg-amber-700 text-white'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div>
                    <div className="font-semibold text-slate-100">
                      {entry.name}
                      {entry.userId === user?.id && (
                        <span className="ml-1.5 text-[10px] text-emerald-400">(you)</span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {entry.exactHits} exact • {entry.closeHits} close • {entry.predictions} picks
                    </div>
                  </div>
                </div>
                <span className="font-mono text-sm font-extrabold text-emerald-300">
                  {entry.points} pts
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
