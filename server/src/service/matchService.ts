import crypto from 'node:crypto';
import { generateBallCommentary } from '../ai/commentary.js';
import { generateInningsSummary } from '../ai/summary.js';
import { config } from '../config.js';
import { scorePrediction } from '../cricket/predictions.js';
import { computeScorecard } from '../cricket/scorecard.js';
import { generateNextBall } from '../cricket/simulator.js';
import type { Database } from '../db/index.js';
import type {
  BallRecord,
  MatchRecord,
  MatchScorecard,
  SimulationOverride,
} from '../types.js';
import type { MatchWebSocketHub } from '../ws/hub.js';

export class MatchService {
  private db: Database;
  private hub: MatchWebSocketHub;
  private simTimer: NodeJS.Timeout | null = null;
  private simPaused = false;
  // Serialize writes per match so seq numbers never collide even under concurrent admin calls
  private matchLocks = new Map<string, Promise<unknown>>();

  constructor(db: Database, hub: MatchWebSocketHub) {
    this.db = db;
    this.hub = hub;
  }

  async seedDefaults(): Promise<void> {
    const now = new Date().toISOString();

    await this.db.upsertMatch({
      id: 'demo',
      title: 'India vs Australia — Live T20',
      shortTitle: 'IND vs AUS',
      series: 'Krikbuzz Live Demo Series',
      venue: 'Wankhede Stadium, Mumbai',
      teamA: 'India',
      teamAShort: 'IND',
      teamB: 'Australia',
      teamBShort: 'AUS',
      totalOvers: config.demoOvers,
      status: 'live',
      currentCycle: 1,
      lastSeq: 0,
      createdAt: now,
    });

    await this.db.upsertMatch({
      id: 'ind-eng-2026',
      title: 'India vs England — Night T20',
      shortTitle: 'IND vs ENG',
      series: 'Bilateral T20 Series',
      venue: 'M. Chinnaswamy Stadium, Bengaluru',
      teamA: 'India',
      teamAShort: 'IND',
      teamB: 'England',
      teamBShort: 'ENG',
      totalOvers: 5,
      status: 'live',
      currentCycle: 1,
      lastSeq: 0,
      createdAt: now,
    });

    // Seed a few initial balls on `demo` if empty so first-time visitors immediately see live stats
    const demo = await this.db.getMatch('demo');
    if (demo && demo.lastSeq === 0) {
      for (let i = 0; i < 4; i++) {
        await this.simulateBall('demo');
      }
    }
  }

  startSimulator(): void {
    if (!config.simEnabled || this.simTimer) return;
    this.simTimer = setInterval(() => {
      if (this.simPaused) return;
      this.simulateBall('demo').catch((err) => {
        console.error('[simulator] error:', err instanceof Error ? err.message : err);
      });
    }, config.simIntervalMs);
    this.simTimer.unref();
    console.log(`[simulator] running for match "demo" every ${config.simIntervalMs}ms`);
  }

  stopSimulator(): void {
    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
  }

  setSimulatorPaused(paused: boolean): boolean {
    this.simPaused = paused;
    return this.simPaused;
  }

  isSimulatorPaused(): boolean {
    return this.simPaused;
  }

  private withMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.matchLocks.get(matchId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.matchLocks.set(matchId, next.catch(() => {}));
    return next;
  }

  async getScorecard(matchId: string): Promise<{
    match: MatchRecord;
    scorecard: MatchScorecard;
    cycleBalls: BallRecord[];
  } | null> {
    const match = await this.db.getMatch(matchId);
    if (!match) return null;
    const cycleBalls = await this.db.getBallsForCycle(matchId, match.currentCycle);
    const scorecard = computeScorecard(match, cycleBalls);
    return { match, scorecard, cycleBalls };
  }

  async listScorecards(): Promise<Array<MatchScorecard & { viewers: number }>> {
    const matches = await this.db.listMatches();
    const results: Array<MatchScorecard & { viewers: number }> = [];
    for (const m of matches) {
      const cycleBalls = await this.db.getBallsForCycle(m.id, m.currentCycle);
      const sc = computeScorecard(m, cycleBalls);
      results.push({ ...sc, viewers: this.hub.getViewerCount(m.id) });
    }
    return results;
  }

  async simulateBall(
    matchId: string,
    override?: SimulationOverride
  ): Promise<{ ball: BallRecord; scorecard: MatchScorecard }> {
    return this.withMatchLock(matchId, async () => {
      const match = await this.db.getMatch(matchId);
      if (!match) {
        throw new Error(`Match '${matchId}' not found`);
      }

      const prevCycleBalls = await this.db.getBallsForCycle(matchId, match.currentCycle);
      const result = generateNextBall(match, prevCycleBalls, override);

      const effectiveCycleBalls = result.cycleReset ? [] : prevCycleBalls;
      const updatedCycleBalls = [...effectiveCycleBalls, result.ball];
      const tempMatch: MatchRecord = {
        ...match,
        currentCycle: result.newCycle,
        lastSeq: result.ball.seq,
      };
      const scorecard = computeScorecard(tempMatch, updatedCycleBalls);

      // 1. Persist ball + updated match state atomically BEFORE broadcasting
      await this.db.insertBall(result.ball, scorecard.status);

      // 2. Immediately broadcast the ball & updated scoreboard (<5ms latency; never blocked by AI!)
      this.hub.broadcastBall(matchId, result.ball);
      this.hub.broadcastEvent(matchId, {
        type: 'scoreboard',
        matchId,
        scorecard,
        viewers: this.hub.getViewerCount(matchId),
      });

      // 3. Emit dedicated wicket alert event (powers browser/push wicket notifications)
      if (result.ball.isWicket) {
        this.hub.broadcastEvent(matchId, {
          type: 'wicket',
          matchId,
          seq: result.ball.seq,
          batter: result.ball.dismissedBatter || result.ball.batter,
          bowler: result.ball.bowler,
          wicketType: result.ball.wicketType,
          score: `${result.ball.battingTeam} ${result.ball.scoreAfterRuns}/${result.ball.scoreAfterWickets} (${result.ball.oversDisplay})`,
        });
      }

      // 4. Score predictions immediately when an over finishes
      if (result.overCompleted) {
        const innScore = scorecard.innings.find((i) => i.innings === result.completedOverInnings);
        const actualRuns = innScore?.overRuns[result.completedOverNumber] ?? 0;
        const unscored = await this.db.getUnscoredPredictionsForOver(
          matchId,
          result.newCycle,
          result.completedOverInnings,
          result.completedOverNumber
        );

        if (unscored.length > 0) {
          for (const pred of unscored) {
            const scored = scorePrediction(pred.bucket, actualRuns);
            await this.db.markPredictionScored({
              id: pred.id,
              actualRuns,
              actualBucket: scored.actualBucket,
              points: scored.points,
            });
            this.hub.broadcastEvent(matchId, {
              type: 'prediction_scored',
              matchId,
              userId: pred.userId,
              innings: pred.innings,
              over: pred.over,
              predicted: pred.bucket,
              actualRuns,
              actualBucket: scored.actualBucket,
              points: scored.points,
            });
          }
          const leaderboard = await this.db.getLeaderboard(matchId);
          this.hub.broadcastEvent(matchId, {
            type: 'leaderboard',
            matchId,
            leaderboard,
          });
        }
      }

      // 5. Fire-and-forget non-blocking AI commentary (M6a)
      void this.attachAsyncCommentary(matchId, result.ball);

      // 6. Fire-and-forget G2 AI innings summary with 3 highlights when innings ends
      if (result.inningsCompleted) {
        const finishedInnings = scorecard.innings.find(
          (i) => i.innings === result.completedInningsNumber
        );
        if (finishedInnings) {
          void this.attachAsyncInningsSummary(matchId, result.newCycle, finishedInnings);
        }
      }

      return { ball: result.ball, scorecard };
    });
  }

  private async attachAsyncCommentary(matchId: string, ball: BallRecord): Promise<void> {
    try {
      const { commentary, source } = await generateBallCommentary(ball);
      await this.db.updateBallCommentary(matchId, ball.seq, commentary, source);
      this.hub.broadcastEvent(matchId, {
        type: 'commentary',
        matchId,
        seq: ball.seq,
        commentary,
        source,
      });
    } catch (err) {
      console.error('[commentary] error:', err instanceof Error ? err.message : err);
    }
  }

  private async attachAsyncInningsSummary(
    matchId: string,
    cycle: number,
    inningsScorecard: MatchScorecard['innings'][number]
  ): Promise<void> {
    try {
      const summary = await generateInningsSummary({
        matchId,
        cycle,
        innings: inningsScorecard,
      });
      await this.db.insertInningsSummary(summary);
      this.hub.broadcastEvent(matchId, {
        type: 'innings_summary',
        matchId,
        summary,
      });
    } catch (err) {
      console.error('[summary] error:', err instanceof Error ? err.message : err);
    }
  }

  createChatId(): string {
    return crypto.randomUUID();
  }
}
