import type {
  BallRecord,
  ExtraType,
  MatchRecord,
  SimulationOverride,
  WicketType,
} from '../types.js';
import { formatOvers } from './scorecard.js';
import { getRosterByTeam } from './teams.js';

interface CreaseState {
  innings: number;
  over: number; // 1-indexed
  legalBallsInOver: number; // 0..5
  totalLegalBalls: number;
  runs: number;
  wickets: number;
  striker: string;
  nonStriker: string;
  nextBatterIdx: number;
  bowler: string;
  lastOverBowler: string | null;
  bowlerIndex: number;
  battingTeam: string;
  bowlingTeam: string;
  target: number | null;
  cycle: number;
}

const WICKET_TYPES: WicketType[] = ['caught', 'bowled', 'lbw', 'caught', 'runout', 'stumped'];

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Derive exact crease state from the stored deliveries of the current cycle.
 * This guarantees seamless resume after server restarts.
 */
export function deriveCreaseState(match: MatchRecord, cycleBalls: BallRecord[]): {
  state: CreaseState;
  resetCycle: boolean;
  previousInningsJustCompleted: boolean;
} {
  const sorted = [...cycleBalls].sort((a, b) => a.seq - b.seq);
  const inn1Balls = sorted.filter((b) => b.innings === 1);
  const inn2Balls = sorted.filter((b) => b.innings === 2);

  const maxLegalBalls = match.totalOvers * 6;
  const inn1Runs = inn1Balls.reduce((sum, b) => sum + b.totalRuns, 0);
  const inn1Wickets = inn1Balls.filter((b) => b.isWicket).length;
  const inn1Legal = inn1Balls.filter((b) => b.isLegal).length;
  const inn1Complete = inn1Wickets >= 10 || inn1Legal >= maxLegalBalls;

  const target = inn1Complete ? inn1Runs + 1 : null;
  const inn2Runs = inn2Balls.reduce((sum, b) => sum + b.totalRuns, 0);
  const inn2Wickets = inn2Balls.filter((b) => b.isWicket).length;
  const inn2Legal = inn2Balls.filter((b) => b.isLegal).length;
  const inn2Complete =
    inn1Complete && (inn2Wickets >= 10 || inn2Legal >= maxLegalBalls || (target !== null && inn2Runs >= target));

  // Demo match loops forever once match completes (seq keeps incrementing monotonically!)
  if (inn2Complete) {
    const teamARoster = getRosterByTeam(match.teamA);
    const teamBRoster = getRosterByTeam(match.teamB);
    return {
      resetCycle: true,
      previousInningsJustCompleted: false,
      state: {
        innings: 1,
        over: 1,
        legalBallsInOver: 0,
        totalLegalBalls: 0,
        runs: 0,
        wickets: 0,
        striker: teamARoster.batters[0],
        nonStriker: teamARoster.batters[1],
        nextBatterIdx: 2,
        bowler: teamBRoster.bowlers[0],
        lastOverBowler: null,
        bowlerIndex: 0,
        battingTeam: match.teamA,
        bowlingTeam: match.teamB,
        target: null,
        cycle: match.currentCycle + 1,
      },
    };
  }

  const innings = inn1Complete ? 2 : 1;
  const inningsBalls = innings === 2 ? inn2Balls : inn1Balls;
  const battingTeam = innings === 2 ? match.teamB : match.teamA;
  const bowlingTeam = innings === 2 ? match.teamA : match.teamB;
  const batRoster = getRosterByTeam(battingTeam);
  const bowlRoster = getRosterByTeam(bowlingTeam);

  if (inningsBalls.length === 0) {
    return {
      resetCycle: false,
      previousInningsJustCompleted: false,
      state: {
        innings,
        over: 1,
        legalBallsInOver: 0,
        totalLegalBalls: 0,
        runs: 0,
        wickets: 0,
        striker: batRoster.batters[0],
        nonStriker: batRoster.batters[1],
        nextBatterIdx: 2,
        bowler: bowlRoster.bowlers[0],
        lastOverBowler: null,
        bowlerIndex: 0,
        battingTeam,
        bowlingTeam,
        target: innings === 2 ? target : null,
        cycle: match.currentCycle,
      },
    };
  }

  let striker = batRoster.batters[0];
  let nonStriker = batRoster.batters[1];
  let nextBatterIdx = 2;
  let bowler = bowlRoster.bowlers[0];
  let lastOverBowler: string | null = null;
  let bowlerIndex = 0;
  let runs = 0;
  let wickets = 0;
  let totalLegalBalls = 0;

  for (const b of inningsBalls) {
    striker = b.batter;
    nonStriker = b.nonStriker;
    bowler = b.bowler;
    runs += b.totalRuns;
    if (b.isLegal) totalLegalBalls += 1;

    // Handle wicket replacement
    if (b.isWicket) {
      wickets += 1;
      const incoming = batRoster.batters[Math.min(nextBatterIdx, batRoster.batters.length - 1)];
      nextBatterIdx += 1;
      if (b.dismissedBatter === nonStriker) {
        nonStriker = incoming;
      } else {
        striker = incoming;
      }
    }

    // Rotate strike on odd runs off bat (or byes/legbyes)
    const runsForRotation =
      b.extraType === 'wide' || b.extraType === 'noball' ? b.runsOffBat : b.totalRuns;
    if (runsForRotation % 2 === 1 && !b.isWicket) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    // End of over: rotate strike and pick next bowler
    if (b.isLegal && totalLegalBalls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
      lastOverBowler = bowler;
      bowlerIndex = (bowlerIndex + 1) % bowlRoster.bowlers.length;
      bowler = bowlRoster.bowlers[bowlerIndex];
      if (bowler === lastOverBowler) {
        bowlerIndex = (bowlerIndex + 1) % bowlRoster.bowlers.length;
        bowler = bowlRoster.bowlers[bowlerIndex];
      }
    }
  }

  return {
    resetCycle: false,
    previousInningsJustCompleted: false,
    state: {
      innings,
      over: Math.floor(totalLegalBalls / 6) + 1,
      legalBallsInOver: totalLegalBalls % 6,
      totalLegalBalls,
      runs,
      wickets,
      striker,
      nonStriker,
      nextBatterIdx,
      bowler,
      lastOverBowler,
      bowlerIndex,
      battingTeam,
      bowlingTeam,
      target: innings === 2 ? target : null,
      cycle: match.currentCycle,
    },
  };
}

function rollDeliveryOutcome(override?: SimulationOverride): {
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketType;
} {
  if (override) {
    const extraType: ExtraType = override.extraType ?? 'none';
    const isLegal = extraType !== 'wide' && extraType !== 'noball';
    const runs = Math.max(0, Math.min(6, Math.floor(override.runs ?? 0)));
    const isWicket = Boolean(override.isWicket) && extraType !== 'wide';
    const wicketType: WicketType = isWicket ? override.wicketType ?? 'caught' : null;
    if (extraType === 'wide') {
      return { runsOffBat: 0, extras: Math.max(1, runs || 1), extraType, isLegal: false, isWicket: false, wicketType: null };
    }
    if (extraType === 'noball') {
      return { runsOffBat: runs, extras: 1, extraType, isLegal: false, isWicket: false, wicketType: null };
    }
    if (extraType === 'bye' || extraType === 'legbye') {
      return { runsOffBat: 0, extras: Math.max(1, runs || 1), extraType, isLegal: true, isWicket: false, wicketType: null };
    }
    return { runsOffBat: runs, extras: 0, extraType: 'none', isLegal: true, isWicket, wicketType };
  }

  // Realistic T20 delivery probability distribution
  const roll = Math.random();
  if (roll < 0.24) return { runsOffBat: 0, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.56) return { runsOffBat: 1, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.68) return { runsOffBat: 2, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.70) return { runsOffBat: 3, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.82) return { runsOffBat: 4, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.89) return { runsOffBat: 6, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.945) {
    return {
      runsOffBat: 0,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      isWicket: true,
      wicketType: pickRandom(WICKET_TYPES),
    };
  }
  if (roll < 0.975) return { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null };
  if (roll < 0.99) return { runsOffBat: 0, extras: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null };
  return { runsOffBat: 0, extras: 1, extraType: 'legbye', isLegal: true, isWicket: false, wicketType: null };
}

function buildBallLabel(params: {
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  isWicket: boolean;
}): string {
  if (params.isWicket) return 'W';
  if (params.extraType === 'wide') return `${params.extras}wd`;
  if (params.extraType === 'noball') return params.runsOffBat > 0 ? `${params.runsOffBat}+nb` : 'nb';
  if (params.extraType === 'bye') return `${params.extras}b`;
  if (params.extraType === 'legbye') return `${params.extras}lb`;
  return String(params.runsOffBat);
}

export function generateNextBall(
  match: MatchRecord,
  cycleBalls: BallRecord[],
  override?: SimulationOverride
): {
  ball: BallRecord;
  cycleReset: boolean;
  newCycle: number;
  overCompleted: boolean;
  completedOverNumber: number;
  completedOverInnings: number;
  inningsCompleted: boolean;
  completedInningsNumber: number;
} {
  const { state, resetCycle } = deriveCreaseState(match, cycleBalls);
  const outcome = rollDeliveryOutcome(override);

  const totalRuns = outcome.runsOffBat + outcome.extras;
  const newScoreRuns = state.runs + totalRuns;
  const newScoreWickets = state.wickets + (outcome.isWicket ? 1 : 0);
  const newTotalLegalBalls = state.totalLegalBalls + (outcome.isLegal ? 1 : 0);
  const ballInOver = outcome.isLegal ? state.legalBallsInOver + 1 : state.legalBallsInOver;
  const seq = match.lastSeq + 1;
  const now = new Date().toISOString();

  const label = buildBallLabel(outcome);
  const maxLegalBalls = match.totalOvers * 6;
  const targetReached = state.target !== null && newScoreRuns >= state.target;
  const inningsCompleted = newScoreWickets >= 10 || newTotalLegalBalls >= maxLegalBalls || targetReached;
  const overCompleted = (outcome.isLegal && ballInOver === 6) || inningsCompleted;

  const ball: BallRecord = {
    matchId: match.id,
    seq,
    cycle: state.cycle,
    innings: state.innings,
    over: state.over,
    ballInOver,
    isLegal: outcome.isLegal,
    runsOffBat: outcome.runsOffBat,
    extras: outcome.extras,
    totalRuns,
    extraType: outcome.extraType,
    isWicket: outcome.isWicket,
    wicketType: outcome.wicketType,
    dismissedBatter: outcome.isWicket ? state.striker : null,
    batter: state.striker,
    nonStriker: state.nonStriker,
    bowler: state.bowler,
    battingTeam: state.battingTeam,
    bowlingTeam: state.bowlingTeam,
    scoreAfterRuns: newScoreRuns,
    scoreAfterWickets: newScoreWickets,
    oversDisplay: formatOvers(newTotalLegalBalls),
    label,
    commentary: '',
    commentarySource: 'pending',
    createdAt: now,
  };

  return {
    ball,
    cycleReset: resetCycle,
    newCycle: state.cycle,
    overCompleted,
    completedOverNumber: state.over,
    completedOverInnings: state.innings,
    inningsCompleted,
    completedInningsNumber: state.innings,
  };
}
