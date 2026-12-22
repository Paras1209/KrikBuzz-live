import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDelivery,
  bucketForRuns,
  comparePredictionTarget,
  computeRunRate,
  formatBallTemplateCommentary,
  formatOvers,
  getPredictionTarget,
  isLegalDelivery,
  isValidDelivery,
  scorePrediction,
  verifyNumbers,
} from './domain';
import type { Delivery, InningsState } from './types';

function makeDelivery(overrides: Partial<Delivery> = {}): Delivery {
  return {
    batter: 'Aarav Mehta',
    bowler: 'Diya Kapoor',
    runsBat: 0,
    extras: { type: null, runs: 0 },
    wicket: null,
    ...overrides,
  };
}

test('formatOvers formats legal balls correctly (INV-04)', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(29), '4.5');
  assert.equal(formatOvers(30), '5.0');
});

test('computeRunRate returns 2dp and 0 when no legal balls', () => {
  assert.equal(computeRunRate(0, 0), 0);
  assert.equal(computeRunRate(10, 0), 0);
  assert.equal(computeRunRate(30, 30), 6);
  assert.equal(computeRunRate(7, 4), 10.5);
  assert.equal(computeRunRate(13, 7), 11.14);
});

test('bucketForRuns maps ranges accurately', () => {
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');
  assert.equal(bucketForRuns(40), '11+');
});

test('scorePrediction awards 10 exact, 3 adjacent either side, 0 otherwise', () => {
  assert.equal(scorePrediction('0-5', '0-5'), 10);
  assert.equal(scorePrediction('6-10', '6-10'), 10);
  assert.equal(scorePrediction('11+', '11+'), 10);

  assert.equal(scorePrediction('0-5', '6-10'), 3);
  assert.equal(scorePrediction('6-10', '0-5'), 3);
  assert.equal(scorePrediction('6-10', '11+'), 3);
  assert.equal(scorePrediction('11+', '6-10'), 3);

  assert.equal(scorePrediction('0-5', '11+'), 0);
  assert.equal(scorePrediction('11+', '0-5'), 0);
});

test('isLegalDelivery treats wides and no-balls as illegal, byes/leg-byes as legal (INV-02)', () => {
  assert.equal(isLegalDelivery(makeDelivery()), true);
  assert.equal(isLegalDelivery(makeDelivery({ extras: { type: 'bye', runs: 2 } })), true);
  assert.equal(isLegalDelivery(makeDelivery({ extras: { type: 'leg_bye', runs: 1 } })), true);
  assert.equal(isLegalDelivery(makeDelivery({ extras: { type: 'wide', runs: 1 } })), false);
  assert.equal(isLegalDelivery(makeDelivery({ extras: { type: 'no_ball', runs: 1 } })), false);
});

test('applyDelivery updates runs, wickets, legalBalls, and completion flags (INV-02, INV-03)', () => {
  let state: InningsState = {
    innings: 1,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    target: null,
    oversPerInnings: 2,
    inningsComplete: false,
    matchComplete: false,
  };

  // Wide adds 1 run, 0 legal balls
  state = applyDelivery(state, makeDelivery({ extras: { type: 'wide', runs: 1 } }));
  assert.equal(state.runs, 1);
  assert.equal(state.legalBalls, 0);

  // No-ball + 4 off bat adds 5 runs, 0 legal balls
  state = applyDelivery(state, makeDelivery({ runsBat: 4, extras: { type: 'no_ball', runs: 1 } }));
  assert.equal(state.runs, 6);
  assert.equal(state.legalBalls, 0);

  // Bye adds 2 runs, 1 legal ball
  state = applyDelivery(state, makeDelivery({ extras: { type: 'bye', runs: 2 } }));
  assert.equal(state.runs, 8);
  assert.equal(state.legalBalls, 1);

  // Wicket on legal ball
  state = applyDelivery(
    state,
    makeDelivery({ wicket: { kind: 'bowled', playerOut: 'Aarav Mehta' } })
  );
  assert.equal(state.wickets, 1);
  assert.equal(state.legalBalls, 2);
  assert.equal(state.inningsComplete, false);

  // Complete innings via 10 wickets
  state = applyDelivery(
    { ...state, wickets: 9 },
    makeDelivery({ wicket: { kind: 'caught', playerOut: 'Kavya Rao' } })
  );
  assert.equal(state.wickets, 10);
  assert.equal(state.inningsComplete, true);
  assert.equal(state.matchComplete, false);

  // Innings 2 chase completes when target reached
  const chaseState = applyDelivery(
    {
      innings: 2,
      runs: 18,
      wickets: 3,
      legalBalls: 5,
      target: 22,
      oversPerInnings: 2,
      inningsComplete: false,
      matchComplete: false,
    },
    makeDelivery({ runsBat: 4 })
  );
  assert.equal(chaseState.runs, 22);
  assert.equal(chaseState.inningsComplete, true);
  assert.equal(chaseState.matchComplete, true);
});

test('getPredictionTarget handles empty, mid-over, innings rollover, and cycle rollover', () => {
  const cfg = { oversPerInnings: 5 };
  assert.deepEqual(getPredictionTarget(null, cfg), { innings: 1, over: 0 });
  assert.deepEqual(
    getPredictionTarget(
      { cycle: 1, innings: 1, over: 0, ballInOver: 1, inningsComplete: false, matchComplete: false },
      cfg
    ),
    { innings: 1, over: 1 }
  );
  assert.deepEqual(
    getPredictionTarget(
      { cycle: 1, innings: 1, over: 4, ballInOver: 3, inningsComplete: false, matchComplete: false },
      cfg
    ),
    { innings: 2, over: 0 }
  );
  assert.deepEqual(
    getPredictionTarget(
      { cycle: 1, innings: 1, over: 4, ballInOver: 6, inningsComplete: true, matchComplete: false },
      cfg
    ),
    { innings: 2, over: 0 }
  );
  assert.deepEqual(
    getPredictionTarget(
      { cycle: 1, innings: 2, over: 4, ballInOver: 6, inningsComplete: true, matchComplete: true },
      cfg
    ),
    { innings: 1, over: 0 }
  );
});

test('comparePredictionTarget classifies open, locked, and not_open', () => {
  const last = {
    cycle: 1,
    innings: 1 as const,
    over: 1,
    ballInOver: 2,
    inningsComplete: false,
    matchComplete: false,
  };
  const target = { innings: 1 as const, over: 2 };
  assert.equal(comparePredictionTarget({ innings: 1, over: 2 }, target, last), 'open');
  assert.equal(comparePredictionTarget({ innings: 1, over: 1 }, target, last), 'locked');
  assert.equal(comparePredictionTarget({ innings: 1, over: 3 }, target, last), 'not_open');
  assert.equal(comparePredictionTarget({ innings: 2, over: 0 }, target, last), 'not_open');
});

test('verifyNumbers accepts allowed numbers and rejects hallucinated numbers (INV-10)', () => {
  const allowed = new Set([23, 14, 6.5, 4]);
  assert.equal(verifyNumbers('Kavya Rao scored 23 runs off 14 balls.', allowed), true);
  assert.equal(verifyNumbers('Run rate sits at 6.50 with 4 off the bat.', allowed), true);
  assert.equal(verifyNumbers('Kavya Rao hit a four and a six.', allowed), true);
  assert.equal(verifyNumbers('Kavya Rao scored 57 runs off 14 balls.', allowed), false);
  assert.equal(verifyNumbers('They need 99 runs to win.', allowed), false);
});

test('isValidDelivery rejects impossible combinations', () => {
  assert.equal(isValidDelivery(makeDelivery({ runsBat: 4, extras: { type: 'wide', runs: 1 } })), false);
  assert.equal(isValidDelivery(makeDelivery({ runsBat: 2, extras: { type: 'bye', runs: 1 } })), false);
  assert.equal(
    isValidDelivery(
      makeDelivery({
        extras: { type: 'wide', runs: 1 },
        wicket: { kind: 'bowled', playerOut: 'Aarav Mehta' },
      })
    ),
    false
  );
  assert.equal(
    isValidDelivery(
      makeDelivery({
        extras: { type: 'no_ball', runs: 1 },
        wicket: { kind: 'run_out', playerOut: 'Aarav Mehta' },
      })
    ),
    true
  );
});

test('formatBallTemplateCommentary generates crisp single-line commentary', () => {
  const line = formatBallTemplateCommentary({
    ballLabel: '2.4',
    batter: 'Kavya Rao',
    bowler: 'Varun Kulkarni',
    runsBat: 6,
    extras: { type: null, runs: 0 },
    wicket: null,
    totalRuns: 6,
  });
  assert.ok(line.includes('2.4'));
  assert.ok(line.includes('Kavya Rao'));
  assert.ok(line.includes('6'));
  assert.equal(line.includes('\n'), false);
});
