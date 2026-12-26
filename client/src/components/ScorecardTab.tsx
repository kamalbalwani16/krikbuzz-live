import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { InningsSummary, MatchScorecard } from '../types';

interface ScorecardTabProps {
  scorecard: MatchScorecard;
  summaries: InningsSummary[];
}

export function ScorecardTab({ scorecard, summaries }: ScorecardTabProps) {
  const [selectedInnings, setSelectedInnings] = useState<number>(scorecard.currentInnings);
  const effectiveIdx =
    scorecard.innings.find((i) => i.innings === selectedInnings)?.innings ??
    scorecard.innings[scorecard.innings.length - 1]?.innings ??
    1;
  const inn =
    scorecard.innings.find((i) => i.innings === effectiveIdx) ?? scorecard.innings[0];

  if (!inn) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-arena-900 p-6 text-center text-sm text-slate-400">
        Scorecard will appear as soon as the first delivery is bowled.
      </div>
    );
  }

  const innSummary = summaries.find((s) => s.innings === inn.innings);

  return (
    <div className="space-y-4">
      {/* Innings selector */}
      <div className="flex flex-wrap gap-2">
        {scorecard.innings.map((card) => (
          <button
            key={card.innings}
            type="button"
            onClick={() => setSelectedInnings(card.innings)}
            className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              card.innings === inn.innings
                ? 'border-pitch-500 bg-pitch-600/20 text-white'
                : 'border-slate-700 bg-arena-900 text-slate-400 hover:text-white'
            }`}
          >
            {card.battingTeamShort} {card.runs}/{card.wickets} ({card.overs})
          </button>
        ))}
      </div>

      {/* G2: AI Innings Summary (3 highlights) */}
      {innSummary && (
        <section
          aria-label={`AI summary for innings ${innSummary.innings}`}
          className="rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-950/60 to-arena-900 p-4"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-emerald-200">
              <Sparkles className="h-4 w-4 text-emerald-400" />
              AI Innings {innSummary.innings} Summary
            </h3>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium uppercase text-emerald-300">
              {innSummary.source}
            </span>
          </div>
          <ul className="space-y-1.5 text-xs leading-relaxed text-slate-200">
            {innSummary.highlights.map((h, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-[10px] font-bold text-emerald-300">
                  {i + 1}
                </span>
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Batting Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-arena-900">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            {inn.battingTeam} Batting
          </h3>
          <span className="font-mono text-xs text-slate-400">
            RR {inn.runRate.toFixed(2)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-arena-950/60 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2">Batter</th>
                <th className="px-2 py-2 text-right">R</th>
                <th className="px-2 py-2 text-right">B</th>
                <th className="px-2 py-2 text-right">4s</th>
                <th className="px-2 py-2 text-right">6s</th>
                <th className="px-4 py-2 text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {inn.batters.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-5 text-center text-slate-500">
                    No batters recorded yet.
                  </td>
                </tr>
              ) : (
                inn.batters.map((b) => (
                  <tr key={b.name} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-100">
                        {b.name}
                        {b.isStriker && !b.isOut && (
                          <span className="ml-1 text-emerald-400">*</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {b.isOut ? b.dismissal : 'not out'}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono font-bold text-white">
                      {b.runs}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{b.balls}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{b.fours}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{b.sixes}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300">
                      {b.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-arena-950/40 px-4 py-2 text-[11px] text-slate-400">
          <span>
            Extras: <strong className="font-mono text-slate-200">{inn.extras}</strong> (wd{' '}
            {inn.wides}, nb {inn.noBalls}, b {inn.byes}, lb {inn.legByes})
          </span>
          <span>
            Total:{' '}
            <strong className="font-mono text-white">
              {inn.runs}/{inn.wickets} ({inn.overs} ov)
            </strong>
          </span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-arena-900">
        <div className="border-b border-slate-800 px-4 py-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            {inn.bowlingTeam} Bowling
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-arena-950/60 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2">Bowler</th>
                <th className="px-2 py-2 text-right">O</th>
                <th className="px-2 py-2 text-right">M</th>
                <th className="px-2 py-2 text-right">R</th>
                <th className="px-2 py-2 text-right">W</th>
                <th className="px-4 py-2 text-right">ECO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {inn.bowlers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-5 text-center text-slate-500">
                    No bowlers recorded yet.
                  </td>
                </tr>
              ) : (
                inn.bowlers.map((bw) => (
                  <tr key={bw.name} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-medium text-slate-100">{bw.name}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{bw.overs}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{bw.maidens}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300">{bw.runs}</td>
                    <td className="px-2 py-2.5 text-right font-mono font-bold text-white">
                      {bw.wickets}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300">
                      {bw.economy.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fall of Wickets */}
      {inn.fallOfWickets.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-arena-900 p-4">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-2">
            {inn.fallOfWickets.map((fow) => (
              <span
                key={fow.wicketNumber}
                className="rounded-lg border border-slate-700 bg-arena-950 px-2.5 py-1 text-[11px] text-slate-300"
              >
                <strong className="font-mono text-red-300">
                  {fow.score}/{fow.wicketNumber}
                </strong>{' '}
                {fow.batter} ({fow.overs})
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
