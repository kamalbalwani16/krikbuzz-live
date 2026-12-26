export type UserRole = 'fan' | 'admin';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';
export const PREDICTION_BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'runout' | 'stumped' | null;

export interface MatchRecord {
  id: string;
  title: string;
  shortTitle: string;
  series: string;
  venue: string;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  totalOvers: number;
  status: 'live' | 'innings_break' | 'completed';
  currentCycle: number;
  lastSeq: number;
  createdAt: string;
}

export interface BallRecord {
  matchId: string;
  seq: number;
  cycle: number;
  innings: number; // 1 or 2
  over: number; // 1-indexed (1..totalOvers)
  ballInOver: number; // 1..6 for legal delivery position (0 or current count for extras)
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  totalRuns: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: WicketType;
  dismissedBatter: string | null;
  batter: string;
  nonStriker: string;
  bowler: string;
  battingTeam: string;
  bowlingTeam: string;
  scoreAfterRuns: number;
  scoreAfterWickets: number;
  oversDisplay: string; // e.g. "0.1", "1.0", "1.3"
  label: string; // e.g. "4", "6", "W", "1", "0", "1wd", "2nb"
  commentary: string;
  commentarySource: string; // "gemini" | "groq" | "openrouter" | "grounded" | "pending"
  createdAt: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
  isStriker: boolean;
  isNonStriker: boolean;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  wides: number;
  noBalls: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  batter: string;
  dismissal: string;
}

export interface InningsScorecard {
  innings: number;
  battingTeam: string;
  battingTeamShort: string;
  bowlingTeam: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  fours: number;
  sixes: number;
  isComplete: boolean;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  overRuns: Record<number, number>; // 1-indexed over -> total runs in that over
  overCompleted: Record<number, boolean>; // 1-indexed over -> all 6 legal balls bowled or innings ended
  overStarted: Record<number, boolean>; // 1-indexed over -> at least 1 delivery bowled
}

export interface MatchScorecard {
  matchId: string;
  title: string;
  shortTitle: string;
  series: string;
  venue: string;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  totalOvers: number;
  status: 'live' | 'innings_break' | 'completed';
  cycle: number;
  lastSeq: number;
  currentInnings: number;
  battingTeam: string;
  battingTeamShort: string;
  bowlingTeam: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  requiredRuns: number | null;
  requiredRunRate: number | null;
  ballsRemaining: number | null;
  resultText: string | null;
  currentStriker: string | null;
  currentNonStriker: string | null;
  currentBowler: string | null;
  currentOverBalls: string[];
  currentOverNumber: number;
  nextOpenOver: number | null; // over open for predictions right now (null if innings/match done)
  innings: InningsScorecard[];
  updatedAt: string;
}

export interface PredictionRecord {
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

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  closeHits: number;
  predictions: number;
}

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}

export interface InningsSummaryRecord {
  id: string;
  matchId: string;
  cycle: number;
  innings: number;
  battingTeam: string;
  score: string;
  overs: string;
  highlights: string[];
  source: string;
  createdAt: string;
}

export interface SimulationOverride {
  runs?: number;
  extraType?: ExtraType;
  isWicket?: boolean;
  wicketType?: WicketType;
  count?: number;
}
