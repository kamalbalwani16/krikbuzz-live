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

export interface PredictionRow {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  userName: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  scored: boolean;
  createdAt: string;
}

export interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  subscriptionJson: string;
  userId: string | null;
  createdAt: string;
}

export interface Database {
  readonly driver: 'sqlite' | 'postgres';
  init(): Promise<void>;
  close(): Promise<void>;

  // Users
  createUser(params: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    passwordHash: string;
  }): Promise<UserRecord>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;

  // Matches
  upsertMatch(match: MatchRecord): Promise<void>;
  getMatch(id: string): Promise<MatchRecord | null>;
  listMatches(): Promise<MatchRecord[]>;
  updateMatchState(params: {
    id: string;
    status: MatchRecord['status'];
    currentCycle: number;
    lastSeq: number;
  }): Promise<void>;

  // Balls
  insertBall(ball: BallRecord, nextStatus: MatchRecord['status']): Promise<void>;
  getBallsSince(matchId: string, sinceSeq: number, limit?: number): Promise<BallRecord[]>;
  getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]>;
  updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: string
  ): Promise<void>;

  // Predictions
  createPrediction(params: {
    id: string;
    matchId: string;
    cycle: number;
    userId: string;
    userName: string;
    innings: number;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionRow>;
  getUserPredictions(matchId: string, userId: string, cycle?: number): Promise<PredictionRow[]>;
  getUnscoredPredictionsForOver(
    matchId: string,
    cycle: number,
    innings: number,
    over: number
  ): Promise<PredictionRow[]>;
  markPredictionScored(params: {
    id: string;
    actualRuns: number;
    actualBucket: PredictionBucket;
    points: number;
  }): Promise<void>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;

  // Chat
  insertChatMessage(msg: ChatMessageRecord): Promise<void>;
  getRecentChat(matchId: string, limit?: number): Promise<ChatMessageRecord[]>;

  // Innings Summaries (G2)
  insertInningsSummary(summary: InningsSummaryRecord): Promise<void>;
  getInningsSummaries(matchId: string, cycle?: number): Promise<InningsSummaryRecord[]>;

  // Push subscriptions (Bonus)
  savePushSubscription(sub: PushSubscriptionRow): Promise<void>;
  listPushSubscriptions(): Promise<PushSubscriptionRow[]>;
}
