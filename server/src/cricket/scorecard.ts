import type {
  BallRecord,
  BatterStats,
  BowlerStats,
  FallOfWicket,
  InningsScorecard,
  MatchRecord,
  MatchScorecard,
} from '../types.js';

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInCurrent = legalBalls % 6;
  return `${completedOvers}.${ballsInCurrent}`;
}

export function calcRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function formatDismissal(ball: BallRecord): string {
  switch (ball.wicketType) {
    case 'bowled':
      return `b ${ball.bowler}`;
    case 'caught':
      return `c&b ${ball.bowler}`;
    case 'lbw':
      return `lbw b ${ball.bowler}`;
    case 'stumped':
      return `st b ${ball.bowler}`;
    case 'runout':
      return `run out`;
    default:
      return `out b ${ball.bowler}`;
  }
}

export function buildInningsScorecard(params: {
  inningsNumber: number;
  battingTeam: string;
  battingTeamShort: string;
  bowlingTeam: string;
  bowlingTeamShort: string;
  balls: BallRecord[];
  totalOvers: number;
  target: number | null;
}): InningsScorecard {
  const {
    inningsNumber,
    battingTeam,
    battingTeamShort,
    bowlingTeam,
    bowlingTeamShort,
    balls,
    totalOvers,
    target,
  } = params;

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;
  let wides = 0;
  let noBalls = 0;
  let byes = 0;
  let legByes = 0;
  let fours = 0;
  let sixes = 0;

  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const fallOfWickets: FallOfWicket[] = [];
  const overRuns: Record<number, number> = {};
  const overLegalBalls: Record<number, number> = {};
  const overStarted: Record<number, boolean> = {};
  const overCompleted: Record<number, boolean> = {};

  const ensureBatter = (name: string): BatterStats => {
    let b = batterMap.get(name);
    if (!b) {
      b = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
        isStriker: false,
        isNonStriker: false,
      };
      batterMap.set(name, b);
    }
    return b;
  };

  const ensureBowler = (name: string): BowlerStats => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = {
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        wides: 0,
        noBalls: 0,
      };
      bowlerMap.set(name, bw);
    }
    return bw;
  };

  const bowlerOverRuns = new Map<string, number>();

  for (const ball of balls) {
    runs += ball.totalRuns;
    extras += ball.extras;
    if (ball.extraType === 'wide') wides += ball.extras;
    if (ball.extraType === 'noball') noBalls += ball.extras;
    if (ball.extraType === 'bye') byes += ball.extras;
    if (ball.extraType === 'legbye') legByes += ball.extras;

    if (ball.isLegal) {
      legalBalls += 1;
      overLegalBalls[ball.over] = (overLegalBalls[ball.over] || 0) + 1;
    }

    overStarted[ball.over] = true;
    overRuns[ball.over] = (overRuns[ball.over] || 0) + ball.totalRuns;

    const striker = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);

    if (ball.extraType !== 'wide') {
      striker.balls += 1;
    }
    if (ball.runsOffBat > 0) {
      striker.runs += ball.runsOffBat;
      if (ball.runsOffBat === 4) {
        striker.fours += 1;
        fours += 1;
      } else if (ball.runsOffBat === 6) {
        striker.sixes += 1;
        sixes += 1;
      }
    }

    const bowler = ensureBowler(ball.bowler);
    const bowlerCharged =
      ball.extraType === 'bye' || ball.extraType === 'legbye' ? 0 : ball.totalRuns;
    bowler.runs += bowlerCharged;
    if (ball.isLegal) {
      bowler.legalBalls += 1;
    }
    if (ball.extraType === 'wide') bowler.wides += 1;
    if (ball.extraType === 'noball') bowler.noBalls += 1;

    const overKey = `${ball.bowler}#${ball.over}`;
    bowlerOverRuns.set(overKey, (bowlerOverRuns.get(overKey) || 0) + bowlerCharged);

    if (ball.isWicket) {
      wickets += 1;
      const outName = ball.dismissedBatter || ball.batter;
      const dismissed = ensureBatter(outName);
      const dismissal = formatDismissal(ball);
      dismissed.isOut = true;
      dismissed.dismissal = dismissal;
      if (ball.wicketType !== 'runout') {
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        overs: formatOvers(legalBalls),
        batter: outName,
        dismissal,
      });
    }
  }

  // Finalize batter & bowler derived stats
  for (const b of batterMap.values()) {
    b.strikeRate = b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(2)) : 0;
  }

  for (const bw of bowlerMap.values()) {
    bw.overs = formatOvers(bw.legalBalls);
    bw.economy = bw.legalBalls > 0 ? Number(((bw.runs * 6) / bw.legalBalls).toFixed(2)) : 0;
    let maidens = 0;
    for (const [key, r] of bowlerOverRuns.entries()) {
      const [name, overStr] = key.split('#');
      if (name === bw.name && (overLegalBalls[Number(overStr)] || 0) >= 6 && r === 0) {
        maidens += 1;
      }
    }
    bw.maidens = maidens;
  }

  // Mark active crease batters based on last ball
  if (balls.length > 0) {
    const last = balls[balls.length - 1];
    const strikerObj = batterMap.get(last.batter);
    const nonStrikerObj = batterMap.get(last.nonStriker);
    if (strikerObj && !strikerObj.isOut) strikerObj.isStriker = true;
    if (nonStrikerObj && !nonStrikerObj.isOut) nonStrikerObj.isNonStriker = true;
  }

  const maxLegalBalls = totalOvers * 6;
  const targetReached = target !== null && runs >= target;
  const isComplete = wickets >= 10 || legalBalls >= maxLegalBalls || targetReached;

  for (const overStr of Object.keys(overStarted)) {
    const overNum = Number(overStr);
    overCompleted[overNum] = (overLegalBalls[overNum] || 0) >= 6 || isComplete;
  }

  return {
    innings: inningsNumber,
    battingTeam,
    battingTeamShort,
    bowlingTeam,
    bowlingTeamShort,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calcRunRate(runs, legalBalls),
    extras,
    wides,
    noBalls,
    byes,
    legByes,
    fours,
    sixes,
    isComplete,
    batters: Array.from(batterMap.values()),
    bowlers: Array.from(bowlerMap.values()),
    fallOfWickets,
    overRuns,
    overCompleted,
    overStarted,
  };
}

export function computeScorecard(match: MatchRecord, cycleBalls: BallRecord[]): MatchScorecard {
  const sorted = [...cycleBalls].sort((a, b) => a.seq - b.seq);
  const inn1Balls = sorted.filter((b) => b.innings === 1);
  const inn2Balls = sorted.filter((b) => b.innings === 2);

  const inn1 = buildInningsScorecard({
    inningsNumber: 1,
    battingTeam: match.teamA,
    battingTeamShort: match.teamAShort,
    bowlingTeam: match.teamB,
    bowlingTeamShort: match.teamBShort,
    balls: inn1Balls,
    totalOvers: match.totalOvers,
    target: null,
  });

  const target = inn1.isComplete ? inn1.runs + 1 : null;
  const inn2 =
    inn1.isComplete || inn2Balls.length > 0
      ? buildInningsScorecard({
          inningsNumber: 2,
          battingTeam: match.teamB,
          battingTeamShort: match.teamBShort,
          bowlingTeam: match.teamA,
          bowlingTeamShort: match.teamAShort,
          balls: inn2Balls,
          totalOvers: match.totalOvers,
          target,
        })
      : null;

  const active = inn2 ? inn2 : inn1;
  const activeBalls = inn2 ? inn2Balls : inn1Balls;

  let status: MatchScorecard['status'] = 'live';
  let resultText: string | null = null;
  if (inn2 && inn2.isComplete) {
    status = 'completed';
    if (inn2.runs >= (target ?? Infinity)) {
      const wicketsLeft = 10 - inn2.wickets;
      resultText = `${match.teamB} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (inn2.runs === inn1.runs) {
      resultText = 'Match tied';
    } else {
      const runMargin = inn1.runs - inn2.runs;
      resultText = `${match.teamA} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
    }
  } else if (inn1.isComplete && inn2Balls.length === 0) {
    status = 'innings_break';
  }

  const maxLegalBalls = match.totalOvers * 6;
  const ballsRemaining =
    target !== null && inn2 ? Math.max(0, maxLegalBalls - inn2.legalBalls) : null;
  const requiredRuns =
    target !== null && inn2 ? Math.max(0, target - inn2.runs) : null;
  const requiredRunRate =
    requiredRuns !== null && ballsRemaining !== null && ballsRemaining > 0
      ? Number(((requiredRuns * 6) / ballsRemaining).toFixed(2))
      : null;

  // Determine current over & next open over for predictions
  const startedOvers = Object.keys(active.overStarted).map(Number);
  const highestStarted = startedOvers.length > 0 ? Math.max(...startedOvers) : 0;
  const currentOverNumber =
    active.legalBalls === 0 && highestStarted === 0
      ? 1
      : active.overCompleted[highestStarted]
      ? Math.min(match.totalOvers, highestStarted + 1)
      : highestStarted;

  const nextOverCandidate = highestStarted + 1;
  const nextOpenOver =
    status === 'completed' || nextOverCandidate > match.totalOvers
      ? null
      : active.isComplete
      ? 1 // innings break: next innings over 1 is open!
      : nextOverCandidate;

  // Balls in current over (for recent strip)
  const overBalls = activeBalls.filter((b) => b.over === currentOverNumber).map((b) => b.label);

  const lastActiveBall = activeBalls.length > 0 ? activeBalls[activeBalls.length - 1] : null;
  const lastOverall = sorted.length > 0 ? sorted[sorted.length - 1] : null;

  return {
    matchId: match.id,
    title: match.title,
    shortTitle: match.shortTitle,
    series: match.series,
    venue: match.venue,
    teamA: match.teamA,
    teamAShort: match.teamAShort,
    teamB: match.teamB,
    teamBShort: match.teamBShort,
    totalOvers: match.totalOvers,
    status,
    cycle: match.currentCycle,
    lastSeq: match.lastSeq,
    currentInnings: active.innings,
    battingTeam: active.battingTeam,
    battingTeamShort: active.battingTeamShort,
    bowlingTeam: active.bowlingTeam,
    bowlingTeamShort: active.bowlingTeamShort,
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    target,
    requiredRuns,
    requiredRunRate,
    ballsRemaining,
    resultText,
    currentStriker: lastActiveBall?.batter ?? null,
    currentNonStriker: lastActiveBall?.nonStriker ?? null,
    currentBowler: lastActiveBall?.bowler ?? null,
    currentOverBalls: overBalls,
    currentOverNumber,
    nextOpenOver,
    innings: inn2 ? [inn1, inn2] : [inn1],
    updatedAt: lastOverall?.createdAt ?? match.createdAt,
  };
}
