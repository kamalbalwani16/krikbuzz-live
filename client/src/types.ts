export type UserRole = 'fan' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface Ball {
  matchId: string;
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  totalRuns: number;
  extraType: 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
  isWicket: boolean;
  wicketType: string | null;
  dismissedBatter: string | null;
  batter: string;
  nonStriker: string;
  bowler: string;
  battingTeam: string;
  bowlingTeam: string;
  scoreAfterRuns: number;
  scoreAfterWickets: number;
  oversDisplay: string;
  label: string;
  commentary: string;
  commentarySource: string;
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
  overRuns: Record<number, number>;
  overCompleted: Record<number, boolean>;
  overStarted: Record<number, boolean>;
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
  nextOpenOver: number | null;
  innings: InningsScorecard[];
  updatedAt: string;
  viewers?: number;
}

export interface Prediction {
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

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}

export interface InningsSummary {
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

export interface WicketEvent {
  matchId: string;
  seq: number;
  batter: string;
  bowler: string;
  wicketType: string | null;
  score: string;
}
