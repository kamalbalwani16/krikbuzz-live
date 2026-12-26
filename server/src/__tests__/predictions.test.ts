import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isOverLocked, isValidBucket, runsToBucket, scorePrediction } from '../cricket/predictions.js';

describe('prediction rules and scoring', () => {
  it('validates prediction buckets strictly', () => {
    assert.equal(isValidBucket('0-5'), true);
    assert.equal(isValidBucket('6-10'), true);
    assert.equal(isValidBucket('11+'), true);
    assert.equal(isValidBucket('12+'), false);
    assert.equal(isValidBucket(''), false);
    assert.equal(isValidBucket(6), false);
  });

  it('maps runs to the exact bucket', () => {
    assert.equal(runsToBucket(0), '0-5');
    assert.equal(runsToBucket(5), '0-5');
    assert.equal(runsToBucket(6), '6-10');
    assert.equal(runsToBucket(10), '6-10');
    assert.equal(runsToBucket(11), '11+');
    assert.equal(runsToBucket(24), '11+');
  });

  it('scores 10 for exact, 3 for adjacent, 0 for far miss', () => {
    assert.deepEqual(scorePrediction('0-5', 4), { actualBucket: '0-5', points: 10, outcome: 'exact' });
    assert.deepEqual(scorePrediction('0-5', 8), { actualBucket: '6-10', points: 3, outcome: 'close' });
    assert.deepEqual(scorePrediction('0-5', 14), { actualBucket: '11+', points: 0, outcome: 'miss' });

    assert.deepEqual(scorePrediction('6-10', 3), { actualBucket: '0-5', points: 3, outcome: 'close' });
    assert.deepEqual(scorePrediction('6-10', 10), { actualBucket: '6-10', points: 10, outcome: 'exact' });
    assert.deepEqual(scorePrediction('6-10', 12), { actualBucket: '11+', points: 3, outcome: 'close' });

    assert.deepEqual(scorePrediction('11+', 2), { actualBucket: '0-5', points: 0, outcome: 'miss' });
    assert.deepEqual(scorePrediction('11+', 9), { actualBucket: '6-10', points: 3, outcome: 'close' });
    assert.deepEqual(scorePrediction('11+', 16), { actualBucket: '11+', points: 10, outcome: 'exact' });
  });

  it('locks predictions once an over starts or innings passes', () => {
    assert.equal(
      isOverLocked({
        innings: 1,
        over: 2,
        currentInnings: 1,
        overStarted: false,
        totalOvers: 5,
        matchStatus: 'live',
      }).locked,
      false
    );
    assert.equal(
      isOverLocked({
        innings: 1,
        over: 1,
        currentInnings: 1,
        overStarted: true,
        totalOvers: 5,
        matchStatus: 'live',
      }).locked,
      true
    );
    assert.equal(
      isOverLocked({
        innings: 1,
        over: 5,
        currentInnings: 2,
        overStarted: false,
        totalOvers: 5,
        matchStatus: 'live',
      }).locked,
      true
    );
  });
});
