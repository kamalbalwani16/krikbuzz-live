import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  BallRecord,
  ChatMessageRecord,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  PredictionBucket,
  UserRecord,
  UserRole,
} from '../types.js';
import type { Database, PredictionRow, PushSubscriptionRow } from './types.js';

export class SqliteDatabase implements Database {
  readonly driver = 'sqlite' as const;
  private db: DatabaseSync;

  constructor(filePath: string) {
    if (filePath !== ':memory:') {
      const dir = path.dirname(filePath);
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(filePath);
  }

  async init(): Promise<void> {
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA synchronous = NORMAL;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('fan', 'admin')),
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        short_title TEXT NOT NULL,
        series TEXT NOT NULL,
        venue TEXT NOT NULL,
        team_a TEXT NOT NULL,
        team_a_short TEXT NOT NULL,
        team_b TEXT NOT NULL,
        team_b_short TEXT NOT NULL,
        total_overs INTEGER NOT NULL,
        status TEXT NOT NULL,
        current_cycle INTEGER NOT NULL DEFAULT 1,
        last_seq INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS balls (
        match_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        is_legal INTEGER NOT NULL,
        runs_off_bat INTEGER NOT NULL,
        extras INTEGER NOT NULL,
        total_runs INTEGER NOT NULL,
        extra_type TEXT NOT NULL,
        is_wicket INTEGER NOT NULL,
        wicket_type TEXT,
        dismissed_batter TEXT,
        batter TEXT NOT NULL,
        non_striker TEXT NOT NULL,
        bowler TEXT NOT NULL,
        batting_team TEXT NOT NULL,
        bowling_team TEXT NOT NULL,
        score_after_runs INTEGER NOT NULL,
        score_after_wickets INTEGER NOT NULL,
        overs_display TEXT NOT NULL,
        label TEXT NOT NULL,
        commentary TEXT NOT NULL DEFAULT '',
        commentary_source TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        PRIMARY KEY (match_id, seq),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls (match_id, cycle, seq);

      CREATE TABLE IF NOT EXISTS predictions (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
        actual_runs INTEGER,
        actual_bucket TEXT,
        points INTEGER,
        scored INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE (match_id, cycle, user_id, innings, over_num),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions (match_id, cycle, innings, over_num, scored);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages (match_id, created_at);

      CREATE TABLE IF NOT EXISTS innings_summaries (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        batting_team TEXT NOT NULL,
        score TEXT NOT NULL,
        overs TEXT NOT NULL,
        highlights_json TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (match_id, cycle, innings),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id TEXT PRIMARY KEY,
        endpoint TEXT UNIQUE NOT NULL,
        subscription_json TEXT NOT NULL,
        user_id TEXT,
        created_at TEXT NOT NULL
      );
    `);
  }

  async close(): Promise<void> {
    this.db.close();
  }

  async createUser(params: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    passwordHash: string;
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO users (id, email, name, role, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    stmt.run(params.id, params.email.toLowerCase(), params.name, params.role, params.passwordHash, now);
    return {
      id: params.id,
      email: params.email.toLowerCase(),
      name: params.name,
      role: params.role,
      passwordHash: params.passwordHash,
      createdAt: now,
    };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare('SELECT id, email, name, role, password_hash, created_at FROM users WHERE email = ?')
      .get(email.toLowerCase()) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: row.role === 'admin' ? 'admin' : 'fan',
      passwordHash: String(row.password_hash),
      createdAt: String(row.created_at),
    };
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare('SELECT id, email, name, role, password_hash, created_at FROM users WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: row.role === 'admin' ? 'admin' : 'fan',
      passwordHash: String(row.password_hash),
      createdAt: String(row.created_at),
    };
  }

  private mapMatch(row: Record<string, unknown>): MatchRecord {
    return {
      id: String(row.id),
      title: String(row.title),
      shortTitle: String(row.short_title),
      series: String(row.series),
      venue: String(row.venue),
      teamA: String(row.team_a),
      teamAShort: String(row.team_a_short),
      teamB: String(row.team_b),
      teamBShort: String(row.team_b_short),
      totalOvers: Number(row.total_overs),
      status: String(row.status) as MatchRecord['status'],
      currentCycle: Number(row.current_cycle),
      lastSeq: Number(row.last_seq),
      createdAt: String(row.created_at),
    };
  }

  async upsertMatch(match: MatchRecord): Promise<void> {
    this.db
      .prepare(`
        INSERT INTO matches (
          id, title, short_title, series, venue, team_a, team_a_short, team_b, team_b_short,
          total_overs, status, current_cycle, last_seq, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `)
      .run(
        match.id,
        match.title,
        match.shortTitle,
        match.series,
        match.venue,
        match.teamA,
        match.teamAShort,
        match.teamB,
        match.teamBShort,
        match.totalOvers,
        match.status,
        match.currentCycle,
        match.lastSeq,
        match.createdAt
      );
  }

  async getMatch(id: string): Promise<MatchRecord | null> {
    const row = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapMatch(row) : null;
  }

  async listMatches(): Promise<MatchRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM matches ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, created_at ASC')
      .all('demo') as Record<string, unknown>[];
    return rows.map((r) => this.mapMatch(r));
  }

  async updateMatchState(params: {
    id: string;
    status: MatchRecord['status'];
    currentCycle: number;
    lastSeq: number;
  }): Promise<void> {
    this.db
      .prepare('UPDATE matches SET status = ?, current_cycle = ?, last_seq = ? WHERE id = ?')
      .run(params.status, params.currentCycle, params.lastSeq, params.id);
  }

  private mapBall(row: Record<string, unknown>): BallRecord {
    return {
      matchId: String(row.match_id),
      seq: Number(row.seq),
      cycle: Number(row.cycle),
      innings: Number(row.innings),
      over: Number(row.over_num),
      ballInOver: Number(row.ball_in_over),
      isLegal: Number(row.is_legal) === 1,
      runsOffBat: Number(row.runs_off_bat),
      extras: Number(row.extras),
      totalRuns: Number(row.total_runs),
      extraType: String(row.extra_type) as BallRecord['extraType'],
      isWicket: Number(row.is_wicket) === 1,
      wicketType: row.wicket_type ? (String(row.wicket_type) as BallRecord['wicketType']) : null,
      dismissedBatter: row.dismissed_batter ? String(row.dismissed_batter) : null,
      batter: String(row.batter),
      nonStriker: String(row.non_striker),
      bowler: String(row.bowler),
      battingTeam: String(row.batting_team),
      bowlingTeam: String(row.bowling_team),
      scoreAfterRuns: Number(row.score_after_runs),
      scoreAfterWickets: Number(row.score_after_wickets),
      oversDisplay: String(row.overs_display),
      label: String(row.label),
      commentary: String(row.commentary),
      commentarySource: String(row.commentary_source),
      createdAt: String(row.created_at),
    };
  }

  async insertBall(ball: BallRecord, nextStatus: MatchRecord['status']): Promise<void> {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(`
          INSERT INTO balls (
            match_id, seq, cycle, innings, over_num, ball_in_over, is_legal,
            runs_off_bat, extras, total_runs, extra_type, is_wicket, wicket_type,
            dismissed_batter, batter, non_striker, bowler, batting_team, bowling_team,
            score_after_runs, score_after_wickets, overs_display, label,
            commentary, commentary_source, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          ball.matchId,
          ball.seq,
          ball.cycle,
          ball.innings,
          ball.over,
          ball.ballInOver,
          ball.isLegal ? 1 : 0,
          ball.runsOffBat,
          ball.extras,
          ball.totalRuns,
          ball.extraType,
          ball.isWicket ? 1 : 0,
          ball.wicketType,
          ball.dismissedBatter,
          ball.batter,
          ball.nonStriker,
          ball.bowler,
          ball.battingTeam,
          ball.bowlingTeam,
          ball.scoreAfterRuns,
          ball.scoreAfterWickets,
          ball.oversDisplay,
          ball.label,
          ball.commentary,
          ball.commentarySource,
          ball.createdAt
        );
      this.db
        .prepare('UPDATE matches SET last_seq = ?, current_cycle = ?, status = ? WHERE id = ?')
        .run(ball.seq, ball.cycle, nextStatus, ball.matchId);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?')
      .all(matchId, sinceSeq, limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapBall(r));
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC')
      .all(matchId, cycle) as Record<string, unknown>[];
    return rows.map((r) => this.mapBall(r));
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: string
  ): Promise<void> {
    this.db
      .prepare('UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?')
      .run(commentary, source, matchId, seq);
  }

  private mapPrediction(row: Record<string, unknown>): PredictionRow {
    return {
      id: String(row.id),
      matchId: String(row.match_id),
      cycle: Number(row.cycle),
      userId: String(row.user_id),
      userName: String(row.user_name),
      innings: Number(row.innings),
      over: Number(row.over_num),
      bucket: String(row.bucket) as PredictionBucket,
      actualRuns: row.actual_runs === null || row.actual_runs === undefined ? null : Number(row.actual_runs),
      actualBucket: row.actual_bucket ? (String(row.actual_bucket) as PredictionBucket) : null,
      points: row.points === null || row.points === undefined ? null : Number(row.points),
      scored: Number(row.scored) === 1,
      createdAt: String(row.created_at),
    };
  }

  async createPrediction(params: {
    id: string;
    matchId: string;
    cycle: number;
    userId: string;
    userName: string;
    innings: number;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionRow> {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO predictions (id, match_id, cycle, user_id, user_name, innings, over_num, bucket, scored, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `)
      .run(
        params.id,
        params.matchId,
        params.cycle,
        params.userId,
        params.userName,
        params.innings,
        params.over,
        params.bucket,
        now
      );
    return {
      ...params,
      actualRuns: null,
      actualBucket: null,
      points: null,
      scored: false,
      createdAt: now,
    };
  }

  async getUserPredictions(matchId: string, userId: string, cycle?: number): Promise<PredictionRow[]> {
    const rows =
      cycle !== undefined
        ? (this.db
            .prepare(
              'SELECT * FROM predictions WHERE match_id = ? AND user_id = ? AND cycle = ? ORDER BY innings DESC, over_num DESC'
            )
            .all(matchId, userId, cycle) as Record<string, unknown>[])
        : (this.db
            .prepare('SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 50')
            .all(matchId, userId) as Record<string, unknown>[]);
    return rows.map((r) => this.mapPrediction(r));
  }

  async getUnscoredPredictionsForOver(
    matchId: string,
    cycle: number,
    innings: number,
    over: number
  ): Promise<PredictionRow[]> {
    const rows = this.db
      .prepare(
        'SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND scored = 0'
      )
      .all(matchId, cycle, innings, over) as Record<string, unknown>[];
    return rows.map((r) => this.mapPrediction(r));
  }

  async markPredictionScored(params: {
    id: string;
    actualRuns: number;
    actualBucket: PredictionBucket;
    points: number;
  }): Promise<void> {
    this.db
      .prepare(
        'UPDATE predictions SET actual_runs = ?, actual_bucket = ?, points = ?, scored = 1 WHERE id = ?'
      )
      .run(params.actualRuns, params.actualBucket, params.points, params.id);
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const rows = this.db
      .prepare(`
        SELECT
          user_id,
          MAX(user_name) AS user_name,
          COALESCE(SUM(CASE WHEN scored = 1 THEN points ELSE 0 END), 0) AS total_points,
          COALESCE(SUM(CASE WHEN scored = 1 AND points = 10 THEN 1 ELSE 0 END), 0) AS exact_hits,
          COALESCE(SUM(CASE WHEN scored = 1 AND points = 3 THEN 1 ELSE 0 END), 0) AS close_hits,
          COUNT(*) AS total_predictions
        FROM predictions
        WHERE match_id = ?
        GROUP BY user_id
        ORDER BY total_points DESC, exact_hits DESC, user_name ASC
        LIMIT 50
      `)
      .all(matchId) as Record<string, unknown>[];

    return rows.map((r, idx) => ({
      rank: idx + 1,
      userId: String(r.user_id),
      name: String(r.user_name),
      points: Number(r.total_points),
      exactHits: Number(r.exact_hits),
      closeHits: Number(r.close_hits),
      predictions: Number(r.total_predictions),
    }));
  }

  async insertChatMessage(msg: ChatMessageRecord): Promise<void> {
    this.db
      .prepare(`
        INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(msg.id, msg.matchId, msg.userId, msg.userName, msg.userRole, msg.text, msg.createdAt);
  }

  async getRecentChat(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const rows = this.db
      .prepare(
        'SELECT * FROM (SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT ?) ORDER BY created_at ASC'
      )
      .all(matchId, limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      matchId: String(r.match_id),
      userId: String(r.user_id),
      userName: String(r.user_name),
      userRole: r.user_role === 'admin' ? 'admin' : 'fan',
      text: String(r.text),
      createdAt: String(r.created_at),
    }));
  }

  async insertInningsSummary(summary: InningsSummaryRecord): Promise<void> {
    this.db
      .prepare(`
        INSERT INTO innings_summaries (
          id, match_id, cycle, innings, batting_team, score, overs, highlights_json, source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(match_id, cycle, innings) DO NOTHING
      `)
      .run(
        summary.id,
        summary.matchId,
        summary.cycle,
        summary.innings,
        summary.battingTeam,
        summary.score,
        summary.overs,
        JSON.stringify(summary.highlights),
        summary.source,
        summary.createdAt
      );
  }

  async getInningsSummaries(matchId: string, cycle?: number): Promise<InningsSummaryRecord[]> {
    const rows =
      cycle !== undefined
        ? (this.db
            .prepare(
              'SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC'
            )
            .all(matchId, cycle) as Record<string, unknown>[])
        : (this.db
            .prepare('SELECT * FROM innings_summaries WHERE match_id = ? ORDER BY created_at DESC LIMIT 10')
            .all(matchId) as Record<string, unknown>[]);
    return rows.map((r) => ({
      id: String(r.id),
      matchId: String(r.match_id),
      cycle: Number(r.cycle),
      innings: Number(r.innings),
      battingTeam: String(r.batting_team),
      score: String(r.score),
      overs: String(r.overs),
      highlights: JSON.parse(String(r.highlights_json)) as string[],
      source: String(r.source),
      createdAt: String(r.created_at),
    }));
  }

  async savePushSubscription(sub: PushSubscriptionRow): Promise<void> {
    this.db
      .prepare(`
        INSERT INTO push_subscriptions (id, endpoint, subscription_json, user_id, created_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET subscription_json = excluded.subscription_json, user_id = excluded.user_id
      `)
      .run(sub.id, sub.endpoint, sub.subscriptionJson, sub.userId, sub.createdAt);
  }

  async listPushSubscriptions(): Promise<PushSubscriptionRow[]> {
    const rows = this.db.prepare('SELECT * FROM push_subscriptions').all() as Record<
      string,
      unknown
    >[];
    return rows.map((r) => ({
      id: String(r.id),
      endpoint: String(r.endpoint),
      subscriptionJson: String(r.subscription_json),
      userId: r.user_id ? String(r.user_id) : null,
      createdAt: String(r.created_at),
    }));
  }
}
