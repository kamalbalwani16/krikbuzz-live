import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calcRunRate, computeScorecard, formatOvers } from '../cricket/scorecard.js';
import type { BallRecord, MatchRecord } from '../types.js';

function makeMatch(overrides: Partial<MatchRecord> = {}): MatchRecord {
  return {
    id: 'test-match',
    title: 'India vs Australia',
    shortTitle: 'IND vs AUS',
    series: 'Test',
    venue: 'Mumbai',
    teamA: 'India',
    teamAShort: 'IND',
    teamB: 'Australia',
    teamBShort: 'AUS',
    totalOvers: 2,
    status: 'live',
    currentCycle: 1,
    lastSeq: 0,
    createdAt: '2026-12-26T00:00:00.000Z',
    ...overrides,
  };
}

function makeBall(overrides: Partial<BallRecord> & { seq: number }): BallRecord {
  return {
    matchId: 'test-match',
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    isLegal: true,
    runsOffBat: 0,
    extras: 0,
    totalRuns: 0,
    extraType: 'none',
    isWicket: false,
    wicketType: null,
    dismissedBatter: null,
    batter: 'Rohit Sharma',
    nonStriker: 'Yashasvi Jaiswal',
    bowler: 'Mitchell Starc',
    battingTeam: 'India',
    bowlingTeam: 'Australia',
    scoreAfterRuns: 0,
    scoreAfterWickets: 0,
    oversDisplay: '0.1',
    label: '0',
    commentary: '',
    commentarySource: 'grounded',
    createdAt: '2026-12-26T00:00:00.000Z',
    ...overrides,
  };
}

describe('scorecard calculations', () => {
  it('formats overs using legal balls only', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(1), '0.1');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(7), '1.1');
    assert.equal(formatOvers(12), '2.0');
  });

  it('computes run rate accurately', () => {
    assert.equal(calcRunRate(0, 0), 0);
    assert.equal(calcRunRate(12, 6), 12);
    assert.equal(calcRunRate(9, 6), 9);
    assert.equal(calcRunRate(10, 4), 15);
  });

  it('excludes wides and no-balls from legal ball count while counting runs', () => {
    const match = makeMatch({ lastSeq: 4 });
    const balls: BallRecord[] = [
      makeBall({ seq: 1, runsOffBat: 4, totalRuns: 4, label: '4', ballInOver: 1 }),
      makeBall({ seq: 2, isLegal: false, extras: 1, totalRuns: 1, extraType: 'wide', label: '1wd', ballInOver: 1 }),
      makeBall({ seq: 3, isLegal: false, runsOffBat: 2, extras: 1, totalRuns: 3, extraType: 'noball', label: '2+nb', ballInOver: 1 }),
      makeBall({ seq: 4, runsOffBat: 0, totalRuns: 0, isWicket: true, wicketType: 'bowled', dismissedBatter: 'Rohit Sharma', label: 'W', ballInOver: 2 }),
    ];

    const sc = computeScorecard(match, balls);
    assert.equal(sc.runs, 8); // 4 + 1 + 3 + 0
    assert.equal(sc.wickets, 1);
    assert.equal(sc.legalBalls, 2); // wide & noball excluded!
    assert.equal(sc.overs, '0.2');
    assert.equal(sc.runRate, 24); // 8 * 6 / 2
    assert.equal(sc.innings[0].extras, 2);
    assert.equal(sc.innings[0].wides, 1);
    assert.equal(sc.innings[0].noBalls, 1);

    // Batter faced 3 deliveries (wide does not count as ball faced)
    const rohit = sc.innings[0].batters.find((b) => b.name === 'Rohit Sharma');
    assert.ok(rohit);
    assert.equal(rohit.runs, 6);
    assert.equal(rohit.balls, 3);
    assert.equal(rohit.fours, 1);
    assert.equal(rohit.isOut, true);
    assert.equal(rohit.dismissal, 'b Mitchell Starc');

    // Bowler bowled 0.2 overs, conceded 8, took 1 wicket
    const starc = sc.innings[0].bowlers.find((bw) => bw.name === 'Mitchell Starc');
    assert.ok(starc);
    assert.equal(starc.overs, '0.2');
    assert.equal(starc.runs, 8);
    assert.equal(starc.wickets, 1);
  });

  it('tracks completed innings and target calculation accurately', () => {
    const match = makeMatch({ totalOvers: 1, lastSeq: 6 });
    const balls = Array.from({ length: 6 }, (_, i) =>
      makeBall({
        seq: i + 1,
        over: 1,
        ballInOver: i + 1,
        runsOffBat: 2,
        totalRuns: 2,
        label: '2',
        oversDisplay: formatOvers(i + 1),
      })
    );

    const sc = computeScorecard(match, balls);
    assert.equal(sc.status, 'innings_break');
    assert.equal(sc.target, 13);
    assert.equal(sc.currentInnings, 2);
    assert.equal(sc.nextOpenOver, 1);
  });
});
