import { PREDICTION_BUCKETS, type PredictionBucket } from '../types.js';

export function isValidBucket(value: unknown): value is PredictionBucket {
  return typeof value === 'string' && PREDICTION_BUCKETS.includes(value as PredictionBucket);
}

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predicted: PredictionBucket, actualRuns: number): {
  actualBucket: PredictionBucket;
  points: number;
  outcome: 'exact' | 'close' | 'miss';
} {
  const actualBucket = runsToBucket(actualRuns);
  const predIndex = PREDICTION_BUCKETS.indexOf(predicted);
  const actualIndex = PREDICTION_BUCKETS.indexOf(actualBucket);
  const diff = Math.abs(predIndex - actualIndex);

  if (diff === 0) {
    return { actualBucket, points: 10, outcome: 'exact' };
  }
  if (diff === 1) {
    return { actualBucket, points: 3, outcome: 'close' };
  }
  return { actualBucket, points: 0, outcome: 'miss' };
}

/**
 * Check whether an over is locked for new predictions.
 * An over locks as soon as its first delivery is bowled (or if the innings/match has moved past it).
 */
export function isOverLocked(params: {
  innings: number;
  over: number;
  currentInnings: number;
  overStarted: boolean;
  totalOvers: number;
  matchStatus: 'live' | 'innings_break' | 'completed';
}): { locked: boolean; reason?: string } {
  const { innings, over, currentInnings, overStarted, totalOvers, matchStatus } = params;

  if (matchStatus === 'completed') {
    return { locked: true, reason: 'Match is already completed' };
  }
  if (innings < 1 || innings > 2) {
    return { locked: true, reason: 'Innings must be 1 or 2' };
  }
  if (over < 1 || over > totalOvers) {
    return { locked: true, reason: `Over must be between 1 and ${totalOvers}` };
  }
  if (innings < currentInnings) {
    return { locked: true, reason: `Innings ${innings} is already finished` };
  }
  if (innings === currentInnings && overStarted) {
    return { locked: true, reason: `Over ${over} has already started and is locked` };
  }
  return { locked: false };
}
