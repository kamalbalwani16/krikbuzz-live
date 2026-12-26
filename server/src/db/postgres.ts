import pg from 'pg';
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

const { Pool } = pg;

export class PostgresDatabase implements Database {
  readonly driver = 'postgres' as const;
  private pool: pg.Pool;

  constructor(connectionString: string) {
    const isLocal =
      connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
    this.pool = new Pool({
      connectionString,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 15,
    });
  }

  async init(): Promise<void> {
    await this.pool.query(`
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
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        is_legal BOOLEAN NOT NULL,
        runs_off_bat INTEGER NOT NULL,
        extras INTEGER NOT NULL,
        total_runs INTEGER NOT NULL,
        extra_type TEXT NOT NULL,
        is_wicket BOOLEAN NOT NULL,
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
        PRIMARY KEY (match_id, seq)
      );
      CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls (match_id, cycle, seq);

      CREATE TABLE IF NOT EXISTS predictions (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        cycle INTEGER NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_name TEXT NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
        actual_runs INTEGER,
        actual_bucket TEXT,
        points INTEGER,
        scored BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TEXT NOT NULL,
        UNIQUE (match_id, cycle, user_id, innings, over_num)
      );
      CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions (match_id, cycle, innings, over_num, scored);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages (match_id, created_at);

      CREATE TABLE IF NOT EXISTS innings_summaries (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        batting_team TEXT NOT NULL,
        score TEXT NOT NULL,
        overs TEXT NOT NULL,
        highlights_json TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (match_id, cycle, innings)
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
    await this.pool.end();
  }

  async createUser(params: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    passwordHash: string;
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    await this.pool.query(
      'INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [params.id, params.email.toLowerCase(), params.name, params.role, params.passwordHash, now]
    );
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
    const { rows } = await this.pool.query(
      'SELECT id, email, name, role, password_hash, created_at FROM users WHERE email = $1',
      [email.toLowerCase()]
    );
    if (rows.length === 0) return null;
    const row = rows[0];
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
    const { rows } = await this.pool.query(
      'SELECT id, email, name, role, password_hash, created_at FROM users WHERE id = $1',
      [id]
    );
    if (rows.length === 0) return null;
    const row = rows[0];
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
    await this.pool.query(
      `INSERT INTO matches (
        id, title, short_title, series, venue, team_a, team_a_short, team_b, team_b_short,
        total_overs, status, current_cycle, last_seq, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      ON CONFLICT(id) DO NOTHING`,
      [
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
        match.createdAt,
      ]
    );
  }

  async getMatch(id: string): Promise<MatchRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM matches WHERE id = $1', [id]);
    return rows.length > 0 ? this.mapMatch(rows[0]) : null;
  }

  async listMatches(): Promise<MatchRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM matches ORDER BY CASE WHEN id = $1 THEN 0 ELSE 1 END, created_at ASC',
      ['demo']
    );
    return rows.map((r) => this.mapMatch(r));
  }

  async updateMatchState(params: {
    id: string;
    status: MatchRecord['status'];
    currentCycle: number;
    lastSeq: number;
  }): Promise<void> {
    await this.pool.query(
      'UPDATE matches SET status = $1, current_cycle = $2, last_seq = $3 WHERE id = $4',
      [params.status, params.currentCycle, params.lastSeq, params.id]
    );
  }

  private mapBall(row: Record<string, unknown>): BallRecord {
    return {
      matchId: String(row.match_id),
      seq: Number(row.seq),
      cycle: Number(row.cycle),
      innings: Number(row.innings),
      over: Number(row.over_num),
      ballInOver: Number(row.ball_in_over),
      isLegal: Boolean(row.is_legal),
      runsOffBat: Number(row.runs_off_bat),
      extras: Number(row.extras),
      totalRuns: Number(row.total_runs),
      extraType: String(row.extra_type) as BallRecord['extraType'],
      isWicket: Boolean(row.is_wicket),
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
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO balls (
          match_id, seq, cycle, innings, over_num, ball_in_over, is_legal,
          runs_off_bat, extras, total_runs, extra_type, is_wicket, wicket_type,
          dismissed_batter, batter, non_striker, bowler, batting_team, bowling_team,
          score_after_runs, score_after_wickets, overs_display, label,
          commentary, commentary_source, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
        [
          ball.matchId,
          ball.seq,
          ball.cycle,
          ball.innings,
          ball.over,
          ball.ballInOver,
          ball.isLegal,
          ball.runsOffBat,
          ball.extras,
          ball.totalRuns,
          ball.extraType,
          ball.isWicket,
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
          ball.createdAt,
        ]
      );
      await client.query(
        'UPDATE matches SET last_seq = $1, current_cycle = $2, status = $3 WHERE id = $4',
        [ball.seq, ball.cycle, nextStatus, ball.matchId]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC LIMIT $3',
      [matchId, sinceSeq, limit]
    );
    return rows.map((r) => this.mapBall(r));
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC',
      [matchId, cycle]
    );
    return rows.map((r) => this.mapBall(r));
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: string
  ): Promise<void> {
    await this.pool.query(
      'UPDATE balls SET commentary = $1, commentary_source = $2 WHERE match_id = $3 AND seq = $4',
      [commentary, source, matchId, seq]
    );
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
      scored: Boolean(row.scored),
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
    await this.pool.query(
      `INSERT INTO predictions (id, match_id, cycle, user_id, user_name, innings, over_num, bucket, scored, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,FALSE,$9)`,
      [
        params.id,
        params.matchId,
        params.cycle,
        params.userId,
        params.userName,
        params.innings,
        params.over,
        params.bucket,
        now,
      ]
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
    const result =
      cycle !== undefined
        ? await this.pool.query(
            'SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 AND cycle = $3 ORDER BY innings DESC, over_num DESC',
            [matchId, userId, cycle]
          )
        : await this.pool.query(
            'SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 50',
            [matchId, userId]
          );
    return result.rows.map((r) => this.mapPrediction(r));
  }

  async getUnscoredPredictionsForOver(
    matchId: string,
    cycle: number,
    innings: number,
    over: number
  ): Promise<PredictionRow[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM predictions WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4 AND scored = FALSE',
      [matchId, cycle, innings, over]
    );
    return rows.map((r) => this.mapPrediction(r));
  }

  async markPredictionScored(params: {
    id: string;
    actualRuns: number;
    actualBucket: PredictionBucket;
    points: number;
  }): Promise<void> {
    await this.pool.query(
      'UPDATE predictions SET actual_runs = $1, actual_bucket = $2, points = $3, scored = TRUE WHERE id = $4',
      [params.actualRuns, params.actualBucket, params.points, params.id]
    );
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const { rows } = await this.pool.query(
      `SELECT
        user_id,
        MAX(user_name) AS user_name,
        COALESCE(SUM(CASE WHEN scored THEN points ELSE 0 END), 0) AS total_points,
        COALESCE(SUM(CASE WHEN scored AND points = 10 THEN 1 ELSE 0 END), 0) AS exact_hits,
        COALESCE(SUM(CASE WHEN scored AND points = 3 THEN 1 ELSE 0 END), 0) AS close_hits,
        COUNT(*) AS total_predictions
      FROM predictions
      WHERE match_id = $1
      GROUP BY user_id
      ORDER BY total_points DESC, exact_hits DESC, user_name ASC
      LIMIT 50`,
      [matchId]
    );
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
    await this.pool.query(
      `INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [msg.id, msg.matchId, msg.userId, msg.userName, msg.userRole, msg.text, msg.createdAt]
    );
  }

  async getRecentChat(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM (SELECT * FROM chat_messages WHERE match_id = $1 ORDER BY created_at DESC LIMIT $2) t ORDER BY created_at ASC',
      [matchId, limit]
    );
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
    await this.pool.query(
      `INSERT INTO innings_summaries (
        id, match_id, cycle, innings, batting_team, score, overs, highlights_json, source, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT(match_id, cycle, innings) DO NOTHING`,
      [
        summary.id,
        summary.matchId,
        summary.cycle,
        summary.innings,
        summary.battingTeam,
        summary.score,
        summary.overs,
        JSON.stringify(summary.highlights),
        summary.source,
        summary.createdAt,
      ]
    );
  }

  async getInningsSummaries(matchId: string, cycle?: number): Promise<InningsSummaryRecord[]> {
    const result =
      cycle !== undefined
        ? await this.pool.query(
            'SELECT * FROM innings_summaries WHERE match_id = $1 AND cycle = $2 ORDER BY innings ASC',
            [matchId, cycle]
          )
        : await this.pool.query(
            'SELECT * FROM innings_summaries WHERE match_id = $1 ORDER BY created_at DESC LIMIT 10',
            [matchId]
          );
    return result.rows.map((r) => ({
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
    await this.pool.query(
      `INSERT INTO push_subscriptions (id, endpoint, subscription_json, user_id, created_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT(endpoint) DO UPDATE SET subscription_json = EXCLUDED.subscription_json, user_id = EXCLUDED.user_id`,
      [sub.id, sub.endpoint, sub.subscriptionJson, sub.userId, sub.createdAt]
    );
  }

  async listPushSubscriptions(): Promise<PushSubscriptionRow[]> {
    const { rows } = await this.pool.query('SELECT * FROM push_subscriptions');
    return rows.map((r) => ({
      id: String(r.id),
      endpoint: String(r.endpoint),
      subscriptionJson: String(r.subscription_json),
      userId: r.user_id ? String(r.user_id) : null,
      createdAt: String(r.created_at),
    }));
  }
}
