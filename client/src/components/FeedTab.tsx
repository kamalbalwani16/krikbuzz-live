import { Sparkles } from 'lucide-react';
import type { Ball } from '../types';
import { ballPillClasses } from './ScoreboardCard';

interface FeedTabProps {
  balls: Ball[];
  loading: boolean;
}

export function FeedTab({ balls, loading }: FeedTabProps) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading ball-by-ball feed">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-20 animate-pulse rounded-2xl border border-slate-800 bg-arena-900/80"
          />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-arena-900 p-8 text-center">
        <p className="text-sm font-medium text-slate-200">Waiting for the first delivery</p>
        <p className="mt-1 text-xs text-slate-400">
          Balls will stream here live in under a second as soon as play starts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5" role="feed" aria-label="Ball-by-ball commentary feed">
      {balls.map((ball) => (
        <article
          key={`${ball.matchId}-${ball.seq}`}
          className="animate-ball-pop rounded-2xl border border-slate-800 bg-arena-900 p-3.5 transition hover:border-slate-700"
        >
          <div className="flex items-start gap-3">
            <div className="flex shrink-0 flex-col items-center gap-1">
              <span
                className={`inline-flex h-9 min-w-[36px] items-center justify-center rounded-xl border px-2 font-mono text-sm font-extrabold ${ballPillClasses(
                  ball.label
                )}`}
              >
                {ball.label}
              </span>
              <span className="font-mono text-[10px] font-medium text-slate-400">
                {ball.oversDisplay}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs font-semibold text-slate-100">
                  {ball.bowler} <span className="text-slate-500">to</span> {ball.batter}
                </p>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] text-slate-400">
                    {ball.scoreAfterRuns}/{ball.scoreAfterWickets}
                  </span>
                  <span className="rounded bg-arena-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                    #{ball.seq}
                  </span>
                </div>
              </div>

              {ball.commentary ? (
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  {ball.commentary}
                  <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-medium uppercase text-emerald-300">
                    <Sparkles className="h-2.5 w-2.5" />
                    {ball.commentarySource}
                  </span>
                </p>
              ) : (
                <p className="mt-1.5 text-xs italic text-slate-500">
                  Generating AI commentary...
                </p>
              )}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
