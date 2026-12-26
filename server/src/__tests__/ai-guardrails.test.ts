import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { askTheMatch } from '../ai/ask.js';
import { buildGroundedCommentary } from '../ai/commentary.js';
import { verifyNumbersGrounded } from '../ai/llm.js';
import { computeScorecard } from '../cricket/scorecard.js';
import type { BallRecord, MatchRecord } from '../types.js';

describe('AI grounding guardrails', () => {
  const match: MatchRecord = {
    id: 'demo',
    title: 'India vs Australia',
    shortTitle: 'IND vs AUS',
    series: 'Demo',
    venue: 'Wankhede',
    teamA: 'India',
    teamAShort: 'IND',
    teamB: 'Australia',
    teamBShort: 'AUS',
    totalOvers: 5,
    status: 'live',
    currentCycle: 1,
    lastSeq: 3,
    createdAt: '2026-12-26T00:00:00.000Z',
  };

  const balls: BallRecord[] = [
    {
      matchId: 'demo',
      seq: 1,
      cycle: 1,
      innings: 1,
      over: 1,
      ballInOver: 1,
      isLegal: true,
      runsOffBat: 6,
      extras: 0,
      totalRuns: 6,
      extraType: 'none',
      isWicket: false,
      wicketType: null,
      dismissedBatter: null,
      batter: 'Rohit Sharma',
      nonStriker: 'Virat Kohli',
      bowler: 'Mitchell Starc',
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      scoreAfterRuns: 6,
      scoreAfterWickets: 0,
      oversDisplay: '0.1',
      label: '6',
      commentary: '',
      commentarySource: 'grounded',
      createdAt: '2026-12-26T00:00:00.000Z',
    },
    {
      matchId: 'demo',
      seq: 2,
      cycle: 1,
      innings: 1,
      over: 1,
      ballInOver: 2,
      isLegal: true,
      runsOffBat: 4,
      extras: 0,
      totalRuns: 4,
      extraType: 'none',
      isWicket: false,
      wicketType: null,
      dismissedBatter: null,
      batter: 'Rohit Sharma',
      nonStriker: 'Virat Kohli',
      bowler: 'Mitchell Starc',
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      scoreAfterRuns: 10,
      scoreAfterWickets: 0,
      oversDisplay: '0.2',
      label: '4',
      commentary: '',
      commentarySource: 'grounded',
      createdAt: '2026-12-26T00:00:01.000Z',
    },
    {
      matchId: 'demo',
      seq: 3,
      cycle: 1,
      innings: 1,
      over: 1,
      ballInOver: 3,
      isLegal: true,
      runsOffBat: 0,
      extras: 0,
      totalRuns: 0,
      extraType: 'none',
      isWicket: true,
      wicketType: 'bowled',
      dismissedBatter: 'Rohit Sharma',
      batter: 'Rohit Sharma',
      nonStriker: 'Virat Kohli',
      bowler: 'Mitchell Starc',
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      scoreAfterRuns: 10,
      scoreAfterWickets: 1,
      oversDisplay: '0.3',
      label: 'W',
      commentary: '',
      commentarySource: 'grounded',
      createdAt: '2026-12-26T00:00:02.000Z',
    },
  ];

  const scorecard = computeScorecard(match, balls);

  it('rejects candidate text containing invented numbers', () => {
    const source = '{"runs":10,"wickets":1,"overs":"0.3"}';
    assert.equal(verifyNumbersGrounded('India are 10/1 in 0.3 overs.', source), true);
    assert.equal(verifyNumbersGrounded('Bowled at 148 km/h!', source), false);
    assert.equal(verifyNumbersGrounded('Rohit hit a 96 meter six!', source), false);
  });

  it('answers top scorer accurately from stored data', async () => {
    const res = await askTheMatch({
      question: 'Who is the top scorer?',
      scorecard,
      cycleBalls: balls,
      summaries: [],
    });
    assert.equal(res.refused, false);
    assert.match(res.answer, /Rohit Sharma/);
    assert.match(res.answer, /\b10\b/);
  });

  it('refuses questions the database cannot answer', async () => {
    const weather = await askTheMatch({
      question: 'What is the weather forecast tomorrow?',
      scorecard,
      cycleBalls: balls,
      summaries: [],
    });
    assert.equal(weather.refused, true);

    const speed = await askTheMatch({
      question: 'How fast was the last ball in km/h?',
      scorecard,
      cycleBalls: balls,
      summaries: [],
    });
    assert.equal(speed.refused, true);

    const unrelated = await askTheMatch({
      question: 'Tell me a funny joke about cats',
      scorecard,
      cycleBalls: balls,
      summaries: [],
    });
    assert.equal(unrelated.refused, true);
  });

  it('generates crisp grounded commentary for every ball type without extra numbers', () => {
    const sixLine = buildGroundedCommentary(balls[0]);
    assert.match(sixLine, /SIX/);
    assert.match(sixLine, /Rohit Sharma/);

    const wicketLine = buildGroundedCommentary(balls[2]);
    assert.match(wicketLine, /WICKET/);
    assert.match(wicketLine, /Mitchell Starc/);
  });
});
