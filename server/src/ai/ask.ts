import type {
  BallRecord,
  BatterStats,
  BowlerStats,
  InningsSummaryRecord,
  MatchScorecard,
} from '../types.js';
import { generateWithLlm, verifyNumbersGrounded } from './llm.js';

export interface AskResult {
  answer: string;
  source: 'gemini' | 'groq' | 'openrouter' | 'grounded';
  refused: boolean;
}

const UNSUPPORTED_PATTERNS = [
  /\b(weather|rain|temperature|humidity|wind|forecast)\b/i,
  /\b(speed|km\/h|mph|fastest ball|pace|bounce|swing|spin rate)\b/i,
  /\b(pitch report|toss|umpire|referee|crowd|attendance|ticket|stadium capacity)\b/i,
  /\b(win probability|who will win|predict|prediction|odds|betting|dream11|fantasy)\b/i,
  /\b(salary|net worth|wife|girlfriend|age|height|birthday|career|ipl|world cup|last match|head to head|record)\b/i,
  /\b(drs|hawk ?eye|ultra ?edge|snicko|wagon wheel|shot zone|distance|meters|metres|feet)\b/i,
  /\b(president|prime minister|capital|recipe|code|python|javascript|joke|poem)\b/i,
];

const REFUSAL_MESSAGE =
  "I can only answer questions using this match's stored ball-by-ball data, and that information isn't available in the recorded stats.";

function buildMatchFactsContext(
  scorecard: MatchScorecard,
  cycleBalls: BallRecord[],
  summaries: InningsSummaryRecord[]
) {
  const allBatters: Array<BatterStats & { team: string; innings: number }> = [];
  const allBowlers: Array<BowlerStats & { team: string; innings: number }> = [];

  for (const inn of scorecard.innings) {
    for (const b of inn.batters) {
      allBatters.push({ ...b, team: inn.battingTeam, innings: inn.innings });
    }
    for (const bw of inn.bowlers) {
      allBowlers.push({ ...bw, team: inn.bowlingTeam, innings: inn.innings });
    }
  }

  const topBatter =
    [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? null;
  const bestBowler =
    [...allBowlers].sort(
      (a, b) => b.wickets - a.wickets || a.runs - b.runs || b.legalBalls - a.legalBalls
    )[0] ?? null;

  const recentBalls = cycleBalls.slice(-6);
  const lastOverNum = scorecard.currentOverNumber;
  const activeInnings = scorecard.innings[scorecard.innings.length - 1];
  const totalFours = scorecard.innings.reduce((s, i) => s + i.fours, 0);
  const totalSixes = scorecard.innings.reduce((s, i) => s + i.sixes, 0);
  const totalExtras = scorecard.innings.reduce((s, i) => s + i.extras, 0);

  return {
    match: scorecard.title,
    venue: scorecard.venue,
    status: scorecard.status,
    resultText: scorecard.resultText,
    totalOvers: scorecard.totalOvers,
    currentInnings: scorecard.currentInnings,
    battingTeam: scorecard.battingTeam,
    bowlingTeam: scorecard.bowlingTeam,
    runs: scorecard.runs,
    wickets: scorecard.wickets,
    overs: scorecard.overs,
    runRate: scorecard.runRate,
    target: scorecard.target,
    requiredRuns: scorecard.requiredRuns,
    requiredRunRate: scorecard.requiredRunRate,
    ballsRemaining: scorecard.ballsRemaining,
    totalDeliveriesRecorded: cycleBalls.length,
    totalFours,
    totalSixes,
    totalExtras,
    currentStriker: scorecard.currentStriker,
    currentNonStriker: scorecard.currentNonStriker,
    currentBowler: scorecard.currentBowler,
    topBatter,
    bestBowler,
    inningsSummaries: scorecard.innings.map((i) => ({
      innings: i.innings,
      battingTeam: i.battingTeam,
      score: `${i.runs}/${i.wickets}`,
      overs: i.overs,
      runRate: i.runRate,
      fours: i.fours,
      sixes: i.sixes,
      extras: i.extras,
      overRuns: i.overRuns,
    })),
    batters: allBatters.map((b) => ({
      name: b.name,
      team: b.team,
      innings: b.innings,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.strikeRate,
      isOut: b.isOut,
      dismissal: b.dismissal,
    })),
    bowlers: allBowlers.map((bw) => ({
      name: bw.name,
      team: bw.team,
      innings: bw.innings,
      overs: bw.overs,
      runs: bw.runs,
      wickets: bw.wickets,
      economy: bw.economy,
      wides: bw.wides,
      noBalls: bw.noBalls,
    })),
    lastOver: {
      over: lastOverNum,
      runs: activeInnings?.overRuns[lastOverNum] ?? 0,
      balls: recentBalls.map((b) => ({
        overs: b.oversDisplay,
        batter: b.batter,
        bowler: b.bowler,
        label: b.label,
        totalRuns: b.totalRuns,
      })),
    },
    aiSummaries: summaries.map((s) => ({ innings: s.innings, highlights: s.highlights })),
  };
}

function answerDeterministically(
  question: string,
  facts: ReturnType<typeof buildMatchFactsContext>
): { answer: string; refused: boolean } {
  const q = question.toLowerCase().trim();

  if (facts.totalDeliveriesRecorded === 0) {
    return {
      answer: 'No deliveries have been bowled yet in this match cycle, so there are no stats to report yet.',
      refused: true,
    };
  }

  // Hard refusal for unsupported external / non-DB questions
  for (const pat of UNSUPPORTED_PATTERNS) {
    if (pat.test(q)) {
      return { answer: REFUSAL_MESSAGE, refused: true };
    }
  }

  // Player-specific lookup
  for (const b of facts.batters) {
    const firstLast = b.name.toLowerCase();
    const parts = firstLast.split(' ');
    const last = parts[parts.length - 1];
    if (q.includes(firstLast) || (last.length >= 4 && q.includes(last))) {
      const bowl = facts.bowlers.find((bw) => bw.name === b.name);
      const batText = `${b.name} (${b.team}) has scored ${b.runs} runs off ${b.balls} balls (${b.fours} fours, ${b.sixes} sixes, strike rate ${b.strikeRate})${b.isOut ? `, dismissed ${b.dismissal}` : ', currently not out'}.`;
      if (bowl && (q.includes('bowl') || q.includes('wicket') || q.includes('economy'))) {
        return {
          answer: `${b.name} has bowled ${bowl.overs} overs, conceding ${bowl.runs} runs and taking ${bowl.wickets} wicket${bowl.wickets === 1 ? '' : 's'} (economy ${bowl.economy}).`,
          refused: false,
        };
      }
      return { answer: batText, refused: false };
    }
  }

  for (const bw of facts.bowlers) {
    const firstLast = bw.name.toLowerCase();
    const last = firstLast.split(' ').pop() || '';
    if (q.includes(firstLast) || (last.length >= 4 && q.includes(last))) {
      return {
        answer: `${bw.name} (${bw.team}) has bowled ${bw.overs} overs, conceding ${bw.runs} runs and taking ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} (economy ${bw.economy}).`,
        refused: false,
      };
    }
  }

  // Top scorer / highest runs / most runs
  if (/(top|highest|best|leading|most).*(scorer|run|bat|batter|batsman)|who.*leading/i.test(q)) {
    const top = facts.topBatter;
    if (!top) return { answer: REFUSAL_MESSAGE, refused: true };
    return {
      answer: `${top.name} (${top.team}) is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`,
      refused: false,
    };
  }

  // Best bowler / most wickets
  if (/(top|highest|best|leading|most).*(wicket|bowl)/i.test(q)) {
    const bw = facts.bestBowler;
    if (!bw) return { answer: REFUSAL_MESSAGE, refused: true };
    return {
      answer: `${bw.name} (${bw.team}) leads the bowling with ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} for ${bw.runs} runs in ${bw.overs} overs (economy ${bw.economy}).`,
      refused: false,
    };
  }

  // Sixes / fours / boundaries
  if (/\b(six|sixes|6s)\b/i.test(q)) {
    const mostSixes = [...facts.batters].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0];
    return {
      answer: mostSixes && mostSixes.sixes > 0
        ? `There have been ${facts.totalSixes} sixes in this match. ${mostSixes.name} has hit the most with ${mostSixes.sixes}.`
        : `There have been ${facts.totalSixes} sixes hit in this match so far.`,
      refused: false,
    };
  }
  if (/\b(four|fours|4s|boundar)\b/i.test(q)) {
    return {
      answer: `There have been ${facts.totalFours} fours and ${facts.totalSixes} sixes recorded in this match (${facts.totalFours + facts.totalSixes} boundaries total).`,
      refused: false,
    };
  }

  // Extras
  if (/\b(extra|extras|wide|wides|no.?ball|bye|leg.?bye)\b/i.test(q)) {
    const innLines = facts.inningsSummaries.map(
      (i) => `${i.battingTeam}: ${i.extras} extras`
    );
    return {
      answer: `Total extras recorded: ${facts.totalExtras} (${innLines.join(', ')}).`,
      refused: false,
    };
  }

  // Target / required rate / chase
  if (/\b(target|need|require|required|chase|rrr)\b/i.test(q)) {
    if (facts.target === null) {
      return {
        answer: `The first innings is still in progress (${facts.battingTeam} ${facts.runs}/${facts.wickets} in ${facts.overs} overs), so no target has been set yet.`,
        refused: false,
      };
    }
    if (facts.status === 'completed' && facts.resultText) {
      return { answer: `Target was ${facts.target}. Result: ${facts.resultText}.`, refused: false };
    }
    return {
      answer: `${facts.battingTeam} need ${facts.requiredRuns} runs from ${facts.ballsRemaining} balls to chase ${facts.target} (required run rate ${facts.requiredRunRate ?? 0}).`,
      refused: false,
    };
  }

  // Run rate
  if (/\b(run rate|crr|scoring rate)\b/i.test(q)) {
    return {
      answer: `${facts.battingTeam}'s current run rate is ${facts.runRate} (${facts.runs}/${facts.wickets} in ${facts.overs} overs).`,
      refused: false,
    };
  }

  // Last over / recent balls
  if (/\b(last over|recent|previous over|this over|current over)\b/i.test(q)) {
    const labels = facts.lastOver.balls.map((b) => b.label).join(', ');
    return {
      answer: `Over ${facts.lastOver.over} has produced ${facts.lastOver.runs} runs so far. Recent deliveries: ${labels}.`,
      refused: false,
    };
  }

  // Who is batting / bowling right now
  if (/\b(who is batting|current batter|crease|striker|on strike|who is bowling|current bowler)\b/i.test(q)) {
    return {
      answer: `At the crease: ${facts.currentStriker ?? 'N/A'} and ${facts.currentNonStriker ?? 'N/A'}. Current bowler: ${facts.currentBowler ?? 'N/A'}.`,
      refused: false,
    };
  }

  // Score / status / summary / wickets
  if (/\b(score|status|summary|how many runs|how many wickets|overs|result|who won)\b/i.test(q)) {
    const base = `${facts.battingTeam} are ${facts.runs}/${facts.wickets} in ${facts.overs} overs (run rate ${facts.runRate}).`;
    if (facts.resultText) {
      return { answer: `Match completed: ${facts.resultText}. ${base}`, refused: false };
    }
    if (facts.target !== null) {
      return {
        answer: `${base} Target is ${facts.target}; ${facts.requiredRuns} needed from ${facts.ballsRemaining} balls.`,
        refused: false,
      };
    }
    return { answer: base, refused: false };
  }

  // Any unmatched question refuses safely rather than fabricating stats
  return { answer: REFUSAL_MESSAGE, refused: true };
}

export async function askTheMatch(params: {
  question: string;
  scorecard: MatchScorecard;
  cycleBalls: BallRecord[];
  summaries: InningsSummaryRecord[];
}): Promise<AskResult> {
  const facts = buildMatchFactsContext(params.scorecard, params.cycleBalls, params.summaries);
  const deterministic = answerDeterministically(params.question, facts);

  // Never let an LLM override a clear out-of-scope refusal or zero-ball refusal
  if (deterministic.refused) {
    return { answer: deterministic.answer, source: 'grounded', refused: true };
  }

  const factsJson = JSON.stringify(facts);
  const llm = await generateWithLlm({
    systemPrompt:
      'You are Krikbuzz Live\'s strictly grounded cricket stats assistant. ' +
      'Answer the user question in 1-2 concise sentences using ONLY the exact JSON match data provided. ' +
      'NEVER invent, estimate, round differently, or mention any number, player, or event not in the JSON. ' +
      `If the JSON cannot answer the question, respond EXACTLY: "${REFUSAL_MESSAGE}"`,
    userPrompt: `Match data: ${factsJson}\nQuestion: ${params.question}`,
    maxTokens: 140,
  });

  if (llm) {
    const candidate = llm.text.replace(/\s+/g, ' ').trim();
    if (candidate.length > 0 && verifyNumbersGrounded(candidate, factsJson)) {
      const refused = candidate.toLowerCase().includes("can't answer") || candidate.toLowerCase().includes("isn't available");
      return { answer: candidate, source: llm.provider, refused };
    }
  }

  return { answer: deterministic.answer, source: 'grounded', refused: false };
}
