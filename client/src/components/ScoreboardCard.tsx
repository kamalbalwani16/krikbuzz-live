import { Bell, BellOff, Radio, Users, WifiOff } from 'lucide-react';
import type { MatchScorecard } from '../types';
import type { ConnectionState } from '../useMatchSocket';

interface ScoreboardCardProps {
  scorecard: MatchScorecard;
  connection: ConnectionState;
  viewers: number;
  lastSeq: number;
  wicketAlertsEnabled: boolean;
  onToggleWicketAlerts: () => void;
}

export function ballPillClasses(label: string): string {
  if (label === 'W') return 'bg-red-600 text-white border-red-400/60';
  if (label === '6') return 'bg-emerald-500 text-white border-emerald-300/60';
  if (label === '4') return 'bg-sky-500 text-white border-sky-300/60';
  if (label.includes('wd') || label.includes('nb') || label.includes('lb') || label.includes('b')) {
    return 'bg-amber-500/20 text-amber-300 border-amber-400/40';
  }
  if (label === '0') return 'bg-slate-800 text-slate-400 border-slate-700';
  return 'bg-slate-700 text-slate-100 border-slate-600';
}

export function ScoreboardCard({
  scorecard,
  connection,
  viewers,
  lastSeq,
  wicketAlertsEnabled,
  onToggleWicketAlerts,
}: ScoreboardCardProps) {
  const activeInn = scorecard.innings[scorecard.innings.length - 1];
  const prevInn = scorecard.innings.length > 1 ? scorecard.innings[0] : null;
  const activeBatters =
    activeInn?.batters.filter((b) => !b.isOut && (b.isStriker || b.isNonStriker)) ?? [];
  const activeBowler =
    activeInn?.bowlers.find((bw) => bw.name === scorecard.currentBowler) ??
    activeInn?.bowlers[activeInn.bowlers.length - 1] ??
    null;

  const badgeStyles =
    connection === 'live'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
      : connection === 'offline'
      ? 'bg-red-500/15 text-red-300 border-red-500/40'
      : 'bg-amber-500/15 text-amber-300 border-amber-500/40';

  const badgeLabel =
    connection === 'live'
      ? 'LIVE'
      : connection === 'offline'
      ? 'OFFLINE CACHE'
      : connection === 'reconnecting'
      ? 'RECONNECTING'
      : 'CONNECTING';

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl border border-slate-700/80 bg-gradient-to-br from-arena-900 via-arena-900 to-[#0a2219] p-4 shadow-xl sm:p-5"
    >
      {/* Top status bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wider ${badgeStyles}`}
          >
            {connection === 'offline' ? (
              <WifiOff className="h-3 w-3" />
            ) : (
              <span
                className={`h-2 w-2 rounded-full ${
                  connection === 'live' ? 'animate-pulse-live bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            )}
            {badgeLabel}
          </span>
          <span className="text-[11px] font-medium text-slate-400">{scorecard.series}</span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1 rounded-full bg-arena-950/70 px-2 py-0.5 text-[11px] font-medium text-slate-300"
            title="Active viewers on this match"
          >
            <Users className="h-3 w-3 text-pitch-500" />
            {Math.max(1, viewers)}
          </span>
          <span
            className="hidden items-center gap-1 rounded-full bg-arena-950/70 px-2 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-flex"
            title="Latest synced delivery sequence number"
          >
            <Radio className="h-3 w-3 text-emerald-400" />
            seq #{lastSeq}
          </span>
          <button
            type="button"
            onClick={onToggleWicketAlerts}
            aria-label={wicketAlertsEnabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}
            title={wicketAlertsEnabled ? 'Wicket alerts ON' : 'Enable browser wicket alerts'}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
              wicketAlertsEnabled
                ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                : 'border-slate-700 bg-arena-950/70 text-slate-400 hover:border-slate-500 hover:text-slate-200'
            }`}
          >
            {wicketAlertsEnabled ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
            <span className="hidden sm:inline">Wickets</span>
          </button>
        </div>
      </div>

      {/* Main score display */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">{scorecard.venue}</p>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="rounded-md bg-pitch-600/20 px-2 py-0.5 text-sm font-bold text-pitch-100">
              {scorecard.battingTeamShort}
            </span>
            <h1
              className="font-mono text-4xl font-extrabold tracking-tight text-white sm:text-5xl"
              aria-live="polite"
            >
              {scorecard.runs}/{scorecard.wickets}
            </h1>
            <span className="font-mono text-lg font-medium text-slate-300">
              ({scorecard.overs}/{scorecard.totalOvers})
            </span>
          </div>

          {prevInn && (
            <p className="mt-1 text-xs text-slate-400">
              {prevInn.battingTeamShort}:{' '}
              <span className="font-mono font-semibold text-slate-200">
                {prevInn.runs}/{prevInn.wickets} ({prevInn.overs})
              </span>
              {scorecard.target !== null && (
                <span className="ml-2 text-amber-300">Target {scorecard.target}</span>
              )}
            </p>
          )}
        </div>

        {/* Rate / equation metrics */}
        <div className="flex flex-wrap gap-3 sm:justify-end">
          <div className="rounded-xl border border-slate-700/60 bg-arena-950/60 px-3 py-1.5 text-center">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">CRR</div>
            <div className="font-mono text-sm font-bold text-white">
              {scorecard.runRate.toFixed(2)}
            </div>
          </div>
          {scorecard.requiredRunRate !== null && scorecard.status !== 'completed' && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-center">
              <div className="text-[10px] uppercase tracking-wider text-amber-300/90">RRR</div>
              <div className="font-mono text-sm font-bold text-amber-200">
                {scorecard.requiredRunRate.toFixed(2)}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Status banner */}
      {(scorecard.resultText || (scorecard.target !== null && scorecard.status !== 'completed')) && (
        <div className="mt-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200">
          {scorecard.resultText
            ? scorecard.resultText
            : `${scorecard.battingTeam} need ${scorecard.requiredRuns} runs in ${scorecard.ballsRemaining} balls`}
        </div>
      )}

      {/* Crease batters + bowler + this over */}
      <div className="mt-4 grid gap-3 border-t border-slate-700/60 pt-3 sm:grid-cols-2">
        <div className="space-y-1.5 text-xs">
          {activeBatters.length > 0 ? (
            activeBatters.map((b) => (
              <div key={b.name} className="flex items-center justify-between text-slate-200">
                <span className="truncate font-medium">
                  {b.name}
                  {b.isStriker && <span className="ml-1 text-emerald-400">*</span>}
                </span>
                <span className="font-mono text-slate-300">
                  <strong className="text-white">{b.runs}</strong> ({b.balls})
                  <span className="ml-2 text-[10px] text-slate-400">SR {b.strikeRate}</span>
                </span>
              </div>
            ))
          ) : (
            <p className="text-slate-400">Waiting for next delivery...</p>
          )}
          {activeBowler && (
            <div className="flex items-center justify-between border-t border-slate-800 pt-1 text-slate-300">
              <span className="truncate text-slate-400">Bowl: {activeBowler.name}</span>
              <span className="font-mono">
                <strong className="text-white">
                  {activeBowler.wickets}-{activeBowler.runs}
                </strong>{' '}
                ({activeBowler.overs})
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-center gap-1.5 sm:items-end">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Over {scorecard.currentOverNumber}
          </span>
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Deliveries in current over">
            {scorecard.currentOverBalls.length > 0 ? (
              scorecard.currentOverBalls.map((label, i) => (
                <span
                  key={`${scorecard.currentOverNumber}-${i}-${label}`}
                  className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-full border px-1.5 font-mono text-[11px] font-bold ${ballPillClasses(
                    label
                  )}`}
                >
                  {label}
                </span>
              ))
            ) : (
              <span className="text-xs text-slate-500">New over starting</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
