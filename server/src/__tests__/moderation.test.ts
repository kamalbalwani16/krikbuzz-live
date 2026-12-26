import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkDeterministicModeration } from '../ai/moderation.js';

describe('chat moderation', () => {
  it('allows passionate normal cricket banter', () => {
    assert.equal(checkDeterministicModeration('What a massive six by Kohli!').allowed, true);
    assert.equal(checkDeterministicModeration('India will chase this down easily!').allowed, true);
    assert.equal(checkDeterministicModeration('Bumrah is on fire today').allowed, true);
  });

  it('blocks profanity, obfuscated slurs, and harassment', () => {
    assert.equal(checkDeterministicModeration('you fucking idiot').allowed, false);
    assert.equal(checkDeterministicModeration('f*ck this bowler').allowed, false);
    assert.equal(checkDeterministicModeration('go die loser').allowed, false);
    assert.equal(checkDeterministicModeration('win cash free crypto https://spam.example').allowed, false);
  });
});
