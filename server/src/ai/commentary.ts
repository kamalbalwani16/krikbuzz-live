import type { BallRecord } from '../types.js';
import { generateWithLlm, verifyNumbersGrounded } from './llm.js';

export function buildGroundedCommentary(ball: BallRecord): string {
  const score = `${ball.battingTeam} ${ball.scoreAfterRuns}/${ball.scoreAfterWickets} (${ball.oversDisplay})`;

  if (ball.isWicket) {
    const method =
      ball.wicketType === 'bowled'
        ? 'clean bowled!'
        : ball.wicketType === 'lbw'
        ? 'trapped LBW!'
        : ball.wicketType === 'stumped'
        ? 'stumped sharply!'
        : ball.wicketType === 'runout'
        ? 'run out!'
        : 'caught!';
    return `WICKET! ${ball.bowler} strikes — ${ball.dismissedBatter || ball.batter} is ${method} (${score}).`;
  }

  if (ball.extraType === 'wide') {
    return `Wide ball from ${ball.bowler}, ${ball.extras} extra added; ${score}.`;
  }
  if (ball.extraType === 'noball') {
    return ball.runsOffBat > 0
      ? `No-ball by ${ball.bowler} and ${ball.batter} scores ${ball.runsOffBat} off it — ${ball.totalRuns} total; ${score}.`
      : `No-ball from ${ball.bowler}, extra run conceded; ${score}.`;
  }
  if (ball.extraType === 'bye') {
    return `${ball.extras} bye taken as ${ball.batter} misses; ${score}.`;
  }
  if (ball.extraType === 'legbye') {
    return `${ball.extras} leg bye off the pads from ${ball.bowler}; ${score}.`;
  }

  switch (ball.runsOffBat) {
    case 6:
      return `SIX! ${ball.batter} sends ${ball.bowler} over the ropes! ${score}.`;
    case 4:
      return `FOUR! ${ball.batter} drives ${ball.bowler} to the boundary! ${score}.`;
    case 3:
      return `Three runs taken by ${ball.batter} off ${ball.bowler}; ${score}.`;
    case 2:
      return `${ball.batter} works ${ball.bowler} for two runs; ${score}.`;
    case 1:
      return `${ball.batter} rotates strike with a single off ${ball.bowler}; ${score}.`;
    default:
      return `Dot ball — ${ball.bowler} keeps ${ball.batter} quiet; ${score}.`;
  }
}

export async function generateBallCommentary(ball: BallRecord): Promise<{
  commentary: string;
  source: 'gemini' | 'groq' | 'openrouter' | 'grounded';
}> {
  const facts = {
    over: ball.oversDisplay,
    batter: ball.batter,
    bowler: ball.bowler,
    battingTeam: ball.battingTeam,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    scoreAfterRuns: ball.scoreAfterRuns,
    scoreAfterWickets: ball.scoreAfterWickets,
  };
  const factsJson = JSON.stringify(facts);

  const llm = await generateWithLlm({
    systemPrompt:
      'You are a crisp cricket commentator. Write EXACTLY ONE short exciting sentence (max 140 chars) describing ONLY the delivery in the JSON. ' +
      'STRICT RULE: Do NOT invent any ball speed, shot distance, pitch area, fielder name, crowd detail, or any number not present in the JSON.',
    userPrompt: `Ball data: ${factsJson}`,
    maxTokens: 70,
  });

  if (llm) {
    const singleLine = llm.text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
    if (
      singleLine.length >= 10 &&
      singleLine.length <= 220 &&
      verifyNumbersGrounded(singleLine, factsJson)
    ) {
      return { commentary: singleLine, source: llm.provider };
    }
  }

  return { commentary: buildGroundedCommentary(ball), source: 'grounded' };
}
