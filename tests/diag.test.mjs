import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assess4k144, meets144 } from '../public/diag-target.js';

const system = { refresh: { hz: 144.9 }, screen: { physicalWidth: 3840, physicalHeight: 2160 } };
const sample = { id: 'ultra', native4k: true, battleActive: true, canvas: { width: 3840, height: 2160 }, frames: 2880, elapsedMs: 20000, frameMs: { p99: 7 }, hitches100: 0 };
const game = (s = sample) => ({ stress: { towersAdded: 16 }, tiers: [{ ...s, spawned: 220 }, { ...s, worstCase: true, spawned: 600 }] });

test('a 4K monitor does not turn a 77 FPS windowed run into a 4K/144 result', () => {
  const s = { ...sample, native4k: false, canvas: { width: 2118, height: 1138 }, frames: 1545, frameMs: { p99: 16.9 } };
  assert.equal(meets144(s), false);
  const verdict = assess4k144(game(s), { ...system, refresh: { hz: 120.5 } }, false);
  assert.equal(verdict.status, 'unverified');
  assert.match(verdict.reasons.join(' '), /120\.5 Hz/);
  assert.match(verdict.reasons.join(' '), /2118 x 1138/);
});

test('both Ultra crowds must meet unrounded throughput and frame pacing', () => {
  assert.equal(assess4k144(game(), system, false).status, 'passed');
  for (const change of [{ elapsedMs: 20001 }, { frameMs: { p99: 8.3 } }, { hitches100: 1 }]) {
    const g = game(); Object.assign(g.tiers[1], change);
    assert.equal(assess4k144(g, system, false).status, 'missed');
  }
});

test('incomplete stress, hidden samples and interrupted tests cannot qualify', () => {
  for (const change of [{ spawned: 0 }, { invalid: true }, { hiddenFrames: 1 }, { id: 'high' }, { battleActive: false }, { frames: 0 }]) {
    const g = game(); Object.assign(g.tiers[1], change);
    assert.equal(assess4k144(g, system, false).status, 'unverified');
  }
  assert.equal(assess4k144(game(), system, true).status, 'unverified');
});
