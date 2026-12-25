import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crowd, dice, formula, gapTo, years } from './queue.js';

const load = JSON.parse(readFileSync(new URL('load.json', import.meta.url), 'utf8'));
const close = (a, b, part) => assert.ok(Math.abs(a / b - 1) < part, `${a} ${b}`);

test('the crowd matches the formula for the average wait', () => {
  for (const service of [[2], [1, 3], [1, 1, 1, 9]]) for (const level of [0.2, 0.5, 0.8]) close(crowd({ level, service, people: 400000, seed: 3 }).mean, formula(level, service), 0.04);
});

test('the gaps between people average out right', () => {
  const chance = dice(9);
  let sum = 0;
  for (let i = 0; i < 200000; i++) sum += gapTo(chance, 4);
  close(sum / 200000, 0.25, 0.02);
});

test('a rope keeps waits short however many come', () => {
  for (const level of [0.5, 1, 3]) {
    const r = crowd({ level, service: [1], rope: 20 });
    assert.ok(r.slow <= 21.0001);
    if (level === 3) close(r.turned, 2 / 3, 0.02);
    if (level === 0.5) assert.equal(r.turned, 0);
  }
});

test('with no line allowed, it turns away the share Erlang worked out in 1917', () => {
  for (const level of [0.5, 1, 2]) close(crowd({ level, service: [1], rope: 0, people: 300000 }).turned, level / (1 + level), 0.02);
});

test('guessing takes as long as it takes', () => {
  assert.equal(years(2 * 31_557_600, 1), 1);
});

test('nobody went missing in the real test', () => {
  assert.equal(load.runs.length, 12);
  for (const { level, free, rope } of load.runs) {
    assert.equal(free.served, free.came);
    assert.equal(free.turned, 0);
    assert.equal(rope.served + rope.turned, rope.came);
    close(free.came, level * load.most * load.seconds, 0.1);
  }
});

test('the committed page is current', () => {
  const at = new URL('index.html', import.meta.url), before = readFileSync(at, 'utf8');
  execFileSync(process.execPath, [fileURLToPath(new URL('build.mjs', import.meta.url))]);
  assert.equal(readFileSync(at, 'utf8'), before);
});
