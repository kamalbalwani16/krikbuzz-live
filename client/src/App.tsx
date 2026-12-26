import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  ClipboardList,
  LogIn,
  LogOut,
  MessageSquare,
  Trophy,
  WifiOff,
  Zap,
} from 'lucide-react';
import { api, getStoredToken, loadCachedScorecard, saveCachedScorecard, setStoredToken } from './api';
import { AdminControls } from './components/AdminControls';
import { AskTab } from './components/AskTab';
import { AuthModal } from './components/AuthModal';
import { ChatTab } from './components/ChatTab';
import { FeedTab } from './components/FeedTab';
import { PredictTab } from './components/PredictTab';
import { ScoreboardCard } from './components/ScoreboardCard';
import { ScorecardTab } from './components/ScorecardTab';
import type {
  Ball,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchScorecard,
  Prediction,
  User,
  WicketEvent,
} from './types';
import { useMatchSocket } from './useMatchSocket';

type TabKey = 'feed' | 'scorecard' | 'predict' | 'chat' | 'ask';

const TABS: Array<{ key: TabKey; label: string; icon: typeof Activity }> = [
  { key: 'feed', label: 'Live Feed', icon: Activity },
  { key: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { key: 'predict', label: 'Predict', icon: Trophy },
  { key: 'chat', label: 'Chat', icon: MessageSquare },
  { key: 'ask', label: 'Ask AI', icon: Bot },
];

const WICKET_ALERTS_KEY = 'krikbuzz_wicket_alerts';

function fireWicketNotification(event: WicketEvent): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const title = `WICKET! ${event.batter} out`;
  const body = `${event.wicketType ? event.wicketType.toUpperCase() : 'OUT'} b ${event.bowler} • ${event.score}`;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) =>
        reg.showNotification(title, {
          body,
          icon: '/icon.svg',
          badge: '/icon.svg',
          tag: `wicket-${event.matchId}-${event.seq}`,
        })
      )
      .catch(() => {
        try {
          new Notification(title, { body, icon: '/icon.svg' });
        } catch {
          // ignore notification errors
        }
      });
  } else {
    try {
      new Notification(title, { body, icon: '/icon.svg' });
    } catch {
      // ignore
    }
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  const [matches, setMatches] = useState<MatchScorecard[]>([]);
  const [matchId, setMatchId] = useState('demo');
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(null);
  const [initialSeq, setInitialSeq] = useState(0);
  const [viewers, setViewers] = useState(1);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offlineMode, setOfflineMode] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [activeTab, setActiveTab] = useState<TabKey>('feed');
  const [wicketToast, setWicketToast] = useState<WicketEvent | null>(null);
  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(WICKET_ALERTS_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Restore user session on load
  useEffect(() => {
    if (!getStoredToken()) return;
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => {
        setStoredToken(null);
      });
  }, []);

  // Load match list & active match data
  const loadMatch = useCallback(
    async (id: string) => {
      setLoading(true);
      setError(null);
      try {
        const [matchRes, listRes, lbRes, chatRes] = await Promise.all([
          api.getMatch(id),
          api.listMatches(),
          api.getLeaderboard(id),
          api.getChat(id),
        ]);
        setMatches(listRes.matches);
        setScorecard(matchRes.match);
        setInitialSeq(matchRes.match.lastSeq);
        setViewers(matchRes.viewers);
        setBalls(matchRes.recentBalls);
        setSummaries(matchRes.summaries);
        setLeaderboard(lbRes.leaderboard);
        setChatMessages(chatRes.messages);
        saveCachedScorecard(id, matchRes.match);
        setOfflineMode(false);
      } catch {
        // Offline PWA fallback: render last cached scorecard cleanly
        const cached = loadCachedScorecard(id);
        if (cached) {
          setScorecard(cached);
          setOfflineMode(true);
          setError(null);
        } else {
          setError('Unable to load match data. Please check your connection and retry.');
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadMatch(matchId);
  }, [matchId, loadMatch]);

  // Load personal predictions whenever user or match changes
  useEffect(() => {
    if (!user) {
      setPredictions([]);
      return;
    }
    api
      .getMyPredictions(matchId)
      .then((res) => setPredictions(res.predictions))
      .catch(() => setPredictions([]));
  }, [user, matchId]);

  // Realtime WebSocket subscription with exact seq replay
  const { status: wsStatus, lastSeq } = useMatchSocket({
    matchId,
    initialSeq,
    onBall: (ball) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        // New cycle started: keep recent balls fresh while keeping seq monotonic
        const filtered =
          prev.length > 0 && ball.cycle > prev[0].cycle ? [] : prev;
        return [ball, ...filtered].slice(0, 60);
      });
    },
    onScorecard: (nextCard, viewerCount) => {
      setScorecard(nextCard);
      saveCachedScorecard(nextCard.matchId, nextCard);
      setMatches((prev) =>
        prev.map((m) => (m.matchId === nextCard.matchId ? nextCard : m))
      );
      if (typeof viewerCount === 'number') setViewers(viewerCount);
      setOfflineMode(false);
    },
    onCommentary: (seq, commentary, source) => {
      setBalls((prev) =>
        prev.map((b) =>
          b.seq === seq ? { ...b, commentary, commentarySource: source } : b
        )
      );
    },
    onChat: (message) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev.slice(-99), message];
      });
    },
    onLeaderboard: (entries) => {
      setLeaderboard(entries);
    },
    onPredictionScored: (evt) => {
      if (user && evt.userId === user.id) {
        api
          .getMyPredictions(matchId)
          .then((res) => setPredictions(res.predictions))
          .catch(() => {});
      }
    },
    onInningsSummary: (summary) => {
      setSummaries((prev) => {
        if (prev.some((s) => s.innings === summary.innings && s.cycle === summary.cycle)) {
          return prev;
        }
        return [...prev.filter((s) => s.cycle === summary.cycle), summary].sort(
          (a, b) => a.innings - b.innings
        );
      });
    },
    onWicket: (event) => {
      setWicketToast(event);
      window.setTimeout(() => {
        setWicketToast((curr) => (curr?.seq === event.seq ? null : curr));
      }, 5000);
      if (wicketAlertsEnabled) {
        fireWicketNotification(event);
      }
    },
  });

  const handleToggleWicketAlerts = async () => {
    if (wicketAlertsEnabled) {
      setWicketAlertsEnabled(false);
      localStorage.setItem(WICKET_ALERTS_KEY, 'false');
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return;
    }
    setWicketAlertsEnabled(true);
    localStorage.setItem(WICKET_ALERTS_KEY, 'true');
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setPredictions([]);
  };

  return (
    <div className="min-h-screen bg-arena-950 text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-pitch-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to match centre
      </a>

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-arena-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-pitch-700 shadow-md">
              <Zap className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-extrabold tracking-tight text-white">
                Krikbuzz <span className="text-emerald-400">Live</span>
              </div>
              <div className="text-[10px] text-slate-400">AI Real-Time Match Centre</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user ? (
              <div className="flex items-center gap-2">
                <div className="hidden text-right sm:block">
                  <div className="text-xs font-semibold text-slate-100">{user.name}</div>
                  <div className="text-[10px] uppercase tracking-wider text-emerald-400">
                    {user.role}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Log out"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-arena-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-pitch-500 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-pitch-600"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in
              </button>
            )}
          </div>
        </div>

        {/* Match switcher strip */}
        {matches.length > 1 && (
          <div className="no-scrollbar mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 pb-2.5">
            {matches.map((m) => (
              <button
                key={m.matchId}
                type="button"
                onClick={() => setMatchId(m.matchId)}
                className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                  m.matchId === matchId
                    ? 'border-pitch-500 bg-pitch-600/20 text-white'
                    : 'border-slate-800 bg-arena-900 text-slate-400 hover:text-white'
                }`}
              >
                <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {m.shortTitle}{' '}
                <span className="font-mono text-slate-300">
                  {m.runs}/{m.wickets}
                </span>
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Wicket live toast */}
      {wicketToast && (
        <div
          role="alert"
          className="fixed bottom-20 left-1/2 z-40 w-[92%] max-w-md -translate-x-1/2 rounded-2xl border border-red-400/60 bg-red-950/95 px-4 py-3 text-xs text-white shadow-2xl backdrop-blur sm:bottom-6"
        >
          <div className="font-extrabold tracking-wide text-red-300">WICKET!</div>
          <div className="mt-0.5">
            <strong>{wicketToast.batter}</strong> ({wicketToast.wicketType || 'out'}) b{' '}
            {wicketToast.bowler} — <span className="font-mono">{wicketToast.score}</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main id="main-content" className="mx-auto max-w-6xl space-y-4 px-4 pb-24 pt-4 sm:pb-10">
        {offlineMode && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
          >
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              You are offline — showing the last cached scorecard from your device. Live feed will
              catch up automatically when you reconnect.
            </span>
          </div>
        )}

        {loading && !scorecard ? (
          <div className="space-y-4" aria-busy="true">
            <div className="h-48 animate-pulse rounded-2xl border border-slate-800 bg-arena-900" />
            <div className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-arena-900" />
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-center">
            <p className="text-sm font-medium text-red-200">{error}</p>
            <button
              type="button"
              onClick={() => void loadMatch(matchId)}
              className="mt-3 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500"
            >
              Retry
            </button>
          </div>
        ) : scorecard ? (
          <>
            <ScoreboardCard
              scorecard={scorecard}
              connection={wsStatus}
              viewers={viewers}
              lastSeq={lastSeq}
              wicketAlertsEnabled={wicketAlertsEnabled}
              onToggleWicketAlerts={() => void handleToggleWicketAlerts()}
            />

            {user?.role === 'admin' && <AdminControls matchId={matchId} />}

            {/* Desktop tab bar */}
            <div
              role="tablist"
              aria-label="Match sections"
              className="hidden gap-1.5 rounded-2xl border border-slate-800 bg-arena-900 p-1.5 sm:inline-flex"
            >
              {TABS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === key}
                  onClick={() => setActiveTab(key)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                    activeTab === key
                      ? 'bg-pitch-600 text-white shadow'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Responsive content grid: desktop puts Ask AI or Chat alongside active feed */}
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="lg:col-span-7" role="tabpanel">
                {activeTab === 'feed' && <FeedTab balls={balls} loading={loading} />}
                {activeTab === 'scorecard' && (
                  <ScorecardTab scorecard={scorecard} summaries={summaries} />
                )}
                {activeTab === 'predict' && (
                  <PredictTab
                    scorecard={scorecard}
                    user={user}
                    predictions={predictions}
                    leaderboard={leaderboard}
                    onPredictionCreated={(p) => {
                      setPredictions((prev) => [p, ...prev]);
                    }}
                    onRequestAuth={() => setAuthOpen(true)}
                  />
                )}
                {activeTab === 'chat' && (
                  <ChatTab
                    matchId={matchId}
                    messages={chatMessages}
                    user={user}
                    onRequestAuth={() => setAuthOpen(true)}
                  />
                )}
                {activeTab === 'ask' && <AskTab matchId={matchId} />}
              </div>

              {/* Desktop companion sidebar */}
              <aside className="hidden space-y-4 lg:col-span-5 lg:block">
                {activeTab !== 'ask' && <AskTab matchId={matchId} />}
                {activeTab !== 'chat' && (
                  <ChatTab
                    matchId={matchId}
                    messages={chatMessages}
                    user={user}
                    onRequestAuth={() => setAuthOpen(true)}
                  />
                )}
                {activeTab === 'chat' && (
                  <PredictTab
                    scorecard={scorecard}
                    user={user}
                    predictions={predictions}
                    leaderboard={leaderboard}
                    onPredictionCreated={(p) => setPredictions((prev) => [p, ...prev])}
                    onRequestAuth={() => setAuthOpen(true)}
                  />
                )}
              </aside>
            </div>
          </>
        ) : null}
      </main>

      {/* Mobile bottom tab navigation */}
      <nav
        aria-label="Mobile match navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-800 bg-arena-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden"
      >
        <div className="grid grid-cols-5">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-current={activeTab === key ? 'page' : undefined}
              onClick={() => setActiveTab(key)}
              className={`flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-medium transition ${
                activeTab === key ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </nav>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={(loggedInUser) => setUser(loggedInUser)}
      />
    </div>
  );
}
