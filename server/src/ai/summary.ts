import crypto from 'node:crypto';
import type { InningsScorecard, InningsSummaryRecord } from '../types.js';
import { generateWithLlm, verifyNumbersGrounded } from './llm.js';

function buildDeterministicHighlights(innings: InningsScorecard): string[] {
  const topBat = [...innings.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const bestBowl = [...innings.bowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs
  )[0];

  const h1 = `${innings.battingTeam} finished on ${innings.runs}/${innings.wickets} in ${innings.overs} overs at a run rate of ${innings.runRate}.`;
  const h2 = topBat
    ? `Top batter: ${topBat.name} scored ${topBat.runs} off ${topBat.balls} balls (${topBat.fours} fours, ${topBat.sixes} sixes, SR ${topBat.strikeRate}).`
    : `Batting unit struck ${innings.fours} fours and ${innings.sixes} sixes with ${innings.extras} extras.`;
  const h3 = bestBowl
    ? `Best bowler: ${bestBowl.name} took ${bestBowl.wickets} wicket${bestBowl.wickets === 1 ? '' : 's'} for ${bestBowl.runs} runs in ${bestBowl.overs} overs (economy ${bestBowl.economy}).`
    : `${innings.bowlingTeam} conceded ${innings.extras} extras across the innings.`;

  return [h1, h2, h3];
}

export async function generateInningsSummary(params: {
  matchId: string;
  cycle: number;
  innings: InningsScorecard;
}): Promise<InningsSummaryRecord> {
  const { matchId, cycle, innings } = params;
  const fallbackHighlights = buildDeterministicHighlights(innings);

  const facts = {
    innings: innings.innings,
    battingTeam: innings.battingTeam,
    bowlingTeam: innings.bowlingTeam,
    runs: innings.runs,
    wickets: innings.wickets,
    overs: innings.overs,
    runRate: innings.runRate,
    fours: innings.fours,
    sixes: innings.sixes,
    extras: innings.extras,
    topBatters: [...innings.batters]
      .sort((a, b) => b.runs - a.runs)
      .slice(0, 3)
      .map((b) => ({ name: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes })),
    topBowlers: [...innings.bowlers]
      .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
      .slice(0, 3)
      .map((bw) => ({ name: bw.name, wickets: bw.wickets, runs: bw.runs, overs: bw.overs })),
  };
  const factsJson = JSON.stringify(facts);

  let highlights = fallbackHighlights;
  let source = 'grounded';

  const llm = await generateWithLlm({
    systemPrompt:
      'Summarize this cricket innings as EXACTLY 3 concise highlight bullet points in JSON format: {"highlights":["...","...","..."]}. ' +
      'STRICT RULE: Use ONLY numbers and player names present in the JSON. Do NOT invent any stat.',
    userPrompt: `Innings data: ${factsJson}`,
    maxTokens: 200,
  });

  if (llm) {
    try {
      const cleaned = llm.text.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleaned) as { highlights?: unknown };
      if (
        Array.isArray(parsed.highlights) &&
        parsed.highlights.length === 3 &&
        parsed.highlights.every(
          (h) => typeof h === 'string' && h.trim().length > 8 && verifyNumbersGrounded(h, factsJson)
        )
      ) {
        highlights = parsed.highlights.map((h) => h.trim());
        source = llm.provider;
      }
    } catch {
      // Keep deterministic grounded highlights
    }
  }

  return {
    id: crypto.randomUUID(),
    matchId,
    cycle,
    innings: innings.innings,
    battingTeam: innings.battingTeam,
    score: `${innings.runs}/${innings.wickets}`,
    overs: innings.overs,
    highlights,
    source,
    createdAt: new Date().toISOString(),
  };
}
