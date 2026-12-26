import { useState } from 'react';
import { Pause, Play, Wrench } from 'lucide-react';
import { api } from '../api';

export function AdminControls({ matchId }: { matchId: string }) {
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const runSim = async (label: string, override?: Parameters<typeof api.simulate>[1]) => {
    setBusy(true);
    setStatus(null);
    try {
      const res = await api.simulate(matchId, override);
      setStatus(`${label}: ${res.ball.label} (seq #${res.ball.seq})`);
    } catch {
      setStatus('Action failed');
    } finally {
      setBusy(false);
    }
  };

  const togglePause = async () => {
    setBusy(true);
    try {
      const res = await api.setSimulatorPaused(!paused);
      setPaused(res.paused);
      setStatus(res.paused ? 'Auto-simulator paused' : 'Auto-simulator resumed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Admin simulator controls"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
        <Wrench className="h-3.5 w-3.5" />
        <span>Admin Simulator</span>
        {status && <span className="font-normal text-amber-100/80">• {status}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void runSim('Ball')}
          className="rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
        >
          + Ball
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runSim('Four', { runs: 4 })}
          className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
        >
          4
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runSim('Six', { runs: 6 })}
          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          6
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runSim('Wicket', { isWicket: true, wicketType: 'bowled' })}
          className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-500 disabled:opacity-50"
        >
          W
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runSim('Wide', { extraType: 'wide', runs: 1 })}
          className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
        >
          WD
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void togglePause()}
          className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/20 disabled:opacity-50"
        >
          {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
          {paused ? 'Resume' : 'Pause'}
        </button>
      </div>
    </section>
  );
}
