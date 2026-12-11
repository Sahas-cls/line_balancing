import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelFor, studyFigures, type Cutoffs } from './calc.js';

const CUT: Cutoffs = [30, 50, 70, 85];

test('wireframe sample: SMV 0.65, ~36 s cycles → about 107.9 % → L4', () => {
  const f = studyFigures([36.2, 35.4, 37.0, 35.8, 36.5, 35.9].map((seconds) => ({ seconds })), 0.65, CUT);
  assert.equal(f.standardSeconds, 39);
  assert.equal(f.readingCount, 6);
  assert.equal(f.avgSeconds, 36.13);
  assert.equal(f.performance, 107.93);
  assert.equal(f.level, 4);
});

test('excluded readings are left out', () => {
  const f = studyFigures([{ seconds: 27.5 }, { seconds: 41.2, excluded: true }, { seconds: 28.5 }], 0.4, CUT);
  assert.equal(f.readingCount, 2);
  assert.equal(f.avgSeconds, 28);
  assert.equal(f.maxSeconds, 28.5);
});

test('levels at and around the cut-offs', () => {
  assert.equal(levelFor(29.99, CUT), 0);
  assert.equal(levelFor(30, CUT), 1);
  assert.equal(levelFor(69.9, CUT), 2);
  assert.equal(levelFor(70, CUT), 3);
  assert.equal(levelFor(140, CUT), 4);
});

test('no usable readings gives no figures and level 0', () => {
  const f = studyFigures([{ seconds: 30, excluded: true }], 0.5, CUT);
  assert.equal(f.performance, null);
  assert.equal(f.level, 0);
});
