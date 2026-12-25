// Crowd the real ticket desk and write down how long everyone waited: node door/load.mjs
//
// People arrive when they feel like it, not when the last one's been served. So each wait is measured from when a
// request was due, even if this program was late sending it. One run at the end does it the easy, wrong way, to compare.
import { fork } from 'node:child_process';
import http from 'node:http';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const SECONDS = Number(process.argv[2] ?? 8), LEVELS = [0.2, 0.35, 0.5, 0.6, 0.7, 0.8, 0.87, 0.93, 0.97, 1.05, 1.2, 1.5];
let seed = 20261225;
const chance = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed + 0.5) / 2 ** 32; };
const at = (sorted, q) => +sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))].toFixed(2);
const sum = (list) => list.reduce((a, b) => a + b, 0);

async function start(line) {
  const child = fork(here('serve.mjs'), [String(line)]);
  const ready = await new Promise((done, fail) => { child.once('message', done); child.once('exit', fail); });
  return { ...ready, stop: () => new Promise((done) => { child.once('exit', done); child.kill(); }) };
}
const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity });
function ask({ port, visit, code }) {
  const body = JSON.stringify({ visit, code });
  return new Promise((done, fail) => {
    const req = http.request({ port, host: '127.0.0.1', agent, method: 'POST', path: '/api/visits/check', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => { res.resume(); res.on('end', () => done(res.statusCode)); });
    req.on('error', fail);
    req.end(body);
  });
}

/** One after another, as fast as it will go. */
async function flatOut(desk, seconds) {
  const times = [], end = performance.now() + seconds * 1000;
  while (performance.now() < end) { const t = performance.now(); await ask(desk); times.push(performance.now() - t); }
  return times;
}

/** The most it can do: enough people that the desk is never idle. */
async function packed(desk, seconds) {
  let served = 0;
  const start = performance.now(), end = start + seconds * 1000;
  await Promise.all(Array.from({ length: 12 }, async () => { while (performance.now() < end) { await ask(desk); served++; } }));
  return (served / (performance.now() - start)) * 1000;
}

/** Arrivals at random, so many a second on average, whatever the desk is doing. */
async function crowd(desk, rate, seconds) {
  const due = [];
  for (let t = 0; (t += (-Math.log(chance()) / rate) * 1000) < seconds * 1000;) due.push(t);
  const zero = performance.now() + 30, waits = [], all = [];
  let served = 0, turned = 0, i = 0;
  await new Promise((done) => {
    (function tick() {
      const now = performance.now() - zero;
      for (; i < due.length && due[i] <= now; i++) {
        const when = due[i];
        all.push(ask(desk).then((status) => { if (status === 200) { served++; waits.push(performance.now() - zero - when); } else if (status === 503) turned++; else throw new Error(`Unexpected ${status}`); }));
      }
      // Nap until the next one's due, so this program doesn't steal the desk's processor. Being a hair late still counts as waiting.
      if (i < due.length) setTimeout(tick, Math.max(0, due[i] - (performance.now() - zero))); else done();
    })();
  });
  await Promise.all(all);
  waits.sort((a, b) => a - b);
  return { came: due.length, served, turned, middle: at(waits, 0.5), slow: at(waits, 0.99), mean: +(sum(waits) / waits.length).toFixed(2) };
}

/** Three goes, keeping the middle one, so a hiccup on this computer doesn't pass for a busy desk. */
async function middle(desk, rate) {
  const goes = [];
  for (let i = 0; i < 3; i++) { goes.push(await crowd(desk, rate, SECONDS)); await new Promise((r) => setTimeout(r, 300)); }
  return goes.sort((a, b) => a.slow - b.slow)[1];
}

/** The easy way: a fixed number of testers who each wait for an answer before asking again. */
async function polite(desk, testers, rate, seconds) {
  const waits = [], end = performance.now() + seconds * 1000, pause = (testers / rate) * 1000;
  await Promise.all(Array.from({ length: testers }, async () => {
    await new Promise((r) => setTimeout(r, chance() * pause));
    while (performance.now() < end) { const t = performance.now(); await ask(desk); const took = performance.now() - t; waits.push(took); if (took < pause) await new Promise((r) => setTimeout(r, pause - took)); }
  }));
  waits.sort((a, b) => a - b);
  return { came: waits.length, middle: at(waits, 0.5), slow: at(waits, 0.99) };
}

const open = await start(1e9);
await flatOut(open, 2);
const service = (await flatOut(open, 6)).sort((a, b) => a - b), most = await packed(open, 8);
console.log('flat out', most.toFixed(0), 'a second, each', at(service, 0.5), 'ms');
const runs = [];
for (const level of LEVELS) {
  const run = { level, free: await middle(open, level * most) };
  runs.push(run);
  console.log(level, JSON.stringify(run.free));
}
const testers = await polite(open, 4, 1.2 * most, SECONDS);
await open.stop();
const roped = await start(20);
await flatOut(roped, 2);
for (const run of runs) { run.rope = await middle(roped, run.level * most); console.log(run.level, 'rope', JSON.stringify(run.rope)); }
await roped.stop();
writeFileSync(here('load.json'), JSON.stringify({ seconds: SECONDS, rope: 20, most: +most.toFixed(1), service: Array.from({ length: 200 }, (_, i) => at(service, (i + 0.5) / 200)), runs, polite: { testers: 4, level: 1.2, ...testers } }, null, 1) + '\n');
process.exit(0);
