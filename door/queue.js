// One desk, a line, and people who turn up whenever they like.

/** Random numbers that come out the same every time. */
export function dice(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s + 0.5) / 2 ** 32; };
}
export const gapTo = (chance, rate) => -Math.log(chance()) / rate;

const nth = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

/**
 * Let a crowd through. level: how many arrive, against the most the desk can do. service: how long checks take.
 * rope: how many may wait. Everything comes back in whatever unit service is in.
 */
export function crowd({ level, service, rope = Infinity, people = 20000, seed = 1 }) {
  const chance = dice(seed), usual = service.reduce((a, b) => a + b, 0) / service.length, rate = level / usual;
  const waits = [], leaving = [];
  let now = 0, free = 0, turned = 0, head = 0;
  for (let i = 0; i < people; i++) {
    now += gapTo(chance, rate);
    while (head < leaving.length && leaving[head] <= now) head++;
    if (leaving.length - head > rope) { turned++; continue; }
    free = Math.max(free, now) + service[Math.floor(chance() * service.length)];
    leaving.push(free);
    waits.push(free - now);
  }
  waits.sort((a, b) => a - b);
  return { middle: nth(waits, 0.5), slow: nth(waits, 0.99), mean: waits.reduce((a, b) => a + b, 0) / waits.length, turned: turned / people };
}

/** The average, from the formula (Pollaczek and Khinchine, 1930s): waiting plus being served, with no rope. */
export function formula(level, service) {
  const usual = service.reduce((a, b) => a + b, 0) / service.length, square = service.reduce((a, b) => a + b * b, 0) / service.length;
  return (level * square) / (2 * usual * (1 - level)) + usual;
}

/** Years to have an even chance of guessing one code, at so many tries a second. */
export const years = (codes, perSecond) => codes / 2 / perSecond / 31_557_600;
