const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const L = DATA.load, USUAL = 1000 / L.most;
// The timed checks went one at a time, over the network. Shrink them so their average is what the desk really manages.
const SHRINK = USUAL / (L.service.reduce((a, b) => a + b, 0) / L.service.length), SERVICE = L.service.map((v) => v * SHRINK);
const many = (n) => Math.round(n).toLocaleString('en-CA');
const time = (ms) => (ms < 9.95 ? `${ms.toFixed(1)} ms` : ms < 995 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const share = (v) => (v && v < 0.01 ? 'under 1%' : `${Math.round(v * 100)}%`);

let level = 0.7, rope = false;
function told() {
  level = +$('level').value / 100;
  rope = $('rope').checked;
  $('busy').innerHTML = `<b>${many(level * L.most)} a second</b>. The desk can do ${many(L.most)}, so that’s ${Math.round(level * 100)}% of all it’s got.`;
  const r = crowd({ level, service: SERVICE, rope: rope ? L.rope : Infinity });
  const endless = level >= 1 && !rope;
  $('mid').textContent = endless ? 'Longer' : time(r.middle);
  $('slow').textContent = endless ? 'No end' : time(r.slow);
  $('gone').textContent = share(r.turned);
}

// ---- the room, in slow motion ----
const SLOW = 480 / USUAL; // one usual check takes about half a second to watch
const canvas = $('scene'), pen = canvas.getContext('2d');
const TINS = ['#0e6e78', '#ff9ec0', '#ffd53d', '#ffffff', '#7a4fd0', '#9fe0b8'];
let W = 1600, desk = 1290, gap = 58, crowdNow = [], line = [], serving = null, nextCome = 0, clock = 0, before = 0, made = 0, onScreen = true;
const chance = dice(Date.now() % 1e9);
function fit() {
  W = innerWidth < 700 ? 800 : 1600;
  canvas.width = W;
  desk = W - 310;
  gap = W === 800 ? 50 : 58;
}
const spot = (i) => desk - 92 - i * gap;
const make = (x) => ({ x, lane: 0, tin: TINS[made++ % TINS.length], step: chance() * 9, state: 'line' });
function advance(ms) {
  clock += ms;
  while (clock > nextCome) {
    nextCome += gapTo(chance, level / 480);
    if (nextCome < clock - 2000) nextCome = clock;
    const p = make(-60 - (chance() * 40));
    if (rope && line.length >= L.rope) { p.state = 'away'; p.lane = 1; crowdNow.push(p); continue; }
    line.push(p);
    if (line.length < 400) crowdNow.push(p);
  }
  if (serving && clock > serving.until) { serving.p.state = 'in'; serving = null; }
  if (!serving && line.length && Math.abs(line[0].x - spot(0)) < 60) {
    const p = line.shift();
    p.state = 'served';
    serving = { p, until: clock + SERVICE[Math.floor(chance() * SERVICE.length)] * SLOW };
  }
  const place = new Map(line.map((p, i) => [p, i]));
  for (const p of crowdNow) {
    let to = p.x, fast = 0.55;
    if (p.state === 'line') { to = Math.max(-80, spot(place.get(p))); fast = 0.9; }
    else if (p.state === 'served') { to = desk - 34; fast = 1.2; }
    else if (p.state === 'in') { to = W + 80; fast = 0.6; }
    else if (p.state === 'away') { if (p.x > 90) p.state = 'leaving'; to = 100; }
    else { to = -90; }
    const d = Math.max(-fast * ms, Math.min(fast * ms, to - p.x));
    p.x += d;
    p.moving = Math.abs(d) > 0.2;
    if (p.moving) p.step += Math.abs(d) * 0.055;
  }
  crowdNow = crowdNow.filter((p) => !(p.state === 'in' && p.x > W + 60) && !(p.state === 'leaving' && p.x < -70));
}
function body(x, y, tin, step, moving, r = 25) {
  pen.strokeStyle = '#141414';
  pen.lineWidth = 6;
  pen.lineCap = 'round';
  for (const side of [0, Math.PI]) {
    const swing = moving ? Math.sin(step + side) * 11 : side ? 6 : -6;
    pen.beginPath();
    pen.moveTo(x + (side ? 6 : -6), y + r - 4);
    pen.lineTo(x + swing, y + r + 24);
    pen.stroke();
  }
  pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fillStyle = tin; pen.fill();
  pen.lineWidth = 4; pen.stroke();
  pen.beginPath(); pen.arc(x, y, r - 8, 3.5, 4.9); pen.strokeStyle = '#ffffffc0'; pen.lineWidth = 5; pen.stroke();
  pen.fillStyle = '#141414';
  pen.beginPath(); pen.arc(x + 5, y - 1, 3, 0, 7); pen.arc(x + 15, y - 1, 3, 0, 7); pen.fill();
}
function paint() {
  pen.setTransform(1, 0, 0, 1, 0, -56);
  pen.clearRect(0, 0, W, 520);
  // Black and white tiles, running away from you.
  const top = 322;
  pen.fillStyle = '#fff';
  pen.fillRect(0, top, W, 140);
  pen.fillStyle = '#141414';
  const rows = [0, 22, 54, 98, 160];
  for (let r = 0; r < 4; r++) {
    const y0 = top + rows[r], y1 = top + rows[r + 1], w0 = 74 + rows[r] * 0.5, w1 = 74 + rows[r + 1] * 0.5;
    for (let c = -20; c < 20; c++) if ((c + r) & 1) { pen.beginPath(); pen.moveTo(W / 2 + c * w0, y0); pen.lineTo(W / 2 + (c + 1) * w0, y0); pen.lineTo(W / 2 + (c + 1) * w1, y1); pen.lineTo(W / 2 + c * w1, y1); pen.fill(); }
  }
  pen.fillRect(0, top - 8, W, 8);
  // The way in, and the desk.
  pen.fillStyle = '#ffd9a8';
  pen.beginPath(); pen.moveTo(W - 122, top); pen.lineTo(W - 122, 130); pen.arc(W - 62, 130, 60, Math.PI, 0); pen.lineTo(W - 2, top); pen.fill();
  pen.strokeStyle = '#e2ae3b'; pen.lineWidth = 10; pen.stroke();
  for (const p of crowdNow) if (p.state === 'in') body(p.x, 304, p.tin, p.step, p.moving);
  body(desk + 78, 222, '#141414', 0, false, 27);
  pen.fillStyle = '#fff';
  pen.beginPath(); pen.arc(desk + 83, 221, 5, 0, 7); pen.arc(desk + 67, 221, 5, 0, 7); pen.fill();
  pen.fillStyle = '#141414';
  pen.fillRect(desk + 14, 252, 136, 118);
  pen.fillStyle = '#e2ae3b';
  pen.fillRect(desk + 4, 240, 156, 16);
  pen.font = '30px Show'; pen.textAlign = 'center'; pen.fillStyle = '#fff';
  pen.fillText('Tickets', desk + 82, 320);
  pen.fillStyle = serving ? '#ffd53d' : '#444';
  pen.beginPath(); pen.arc(desk + 30, 228, 11, 0, 7); pen.fill();
  if (rope) {
    const x = spot(L.rope - 1) - 34 > 30 ? spot(L.rope - 1) - 34 : 34;
    pen.strokeStyle = '#b0132b'; pen.lineWidth = 12; pen.beginPath(); pen.moveTo(x, 268); pen.quadraticCurveTo(x + 28, 338, x + 44, 372); pen.stroke();
    for (const [px, py] of [[x, 262], [x + 46, 366]]) { pen.strokeStyle = '#e2ae3b'; pen.lineWidth = 9; pen.beginPath(); pen.moveTo(px, py); pen.lineTo(px, py + 78); pen.stroke(); pen.fillStyle = '#e2ae3b'; pen.beginPath(); pen.arc(px, py - 4, 11, 0, 7); pen.fill(); }
  }
  for (const p of crowdNow) if (p.state === 'line' && p.x > -60) body(p.x, 312, p.tin, p.step, p.moving);
  for (const p of crowdNow) if (p.state === 'served') body(p.x, 312, p.tin, p.step, p.moving);
  for (const p of crowdNow) if (p.state === 'away' || p.state === 'leaving') body(p.x, 372, p.tin, p.step, p.moving);
  const hidden = line.filter((p, i) => spot(i) < 0).length;
  if (hidden) { pen.fillStyle = '#fff'; pen.fillRect(16, 172, 210, 74); pen.fillStyle = '#141414'; pen.textAlign = 'left'; pen.font = '26px Show'; pen.fillText(`${many(hidden)} more`, 34, 205); pen.font = '900 20px Text'; pen.fillText('out of the door', 34, 232); }
}
function frame(now) {
  const ms = Math.min(50, now - before);
  before = now;
  if (onScreen) { advance(ms); paint(); }
  requestAnimationFrame(frame);
}
new IntersectionObserver((e) => { onScreen = e[0].isIntersecting; }).observe(canvas);

// ---- what the real desk did ----
function chart() {
  const floor = 2, roof = 3000, x = (v) => 70 + ((v - 0.1) / 1.45) * 690, y = (ms) => 420 - (Math.log(ms / floor) / Math.log(roof / floor)) * 390;
  const dots = (way, key, fill) => L.runs.map((r) => `<circle cx="${x(r.level).toFixed(1)}" cy="${y(r[way][key]).toFixed(1)}" r="8" fill="${fill}"/>`).join('');
  const line_ = (way, key, colour, dash = '') => `<path d="M${L.runs.map((r) => `${x(r.level).toFixed(1)} ${y(r[way][key]).toFixed(1)}`).join('L')}" fill="none" stroke="${colour}" stroke-width="5" stroke-linejoin="round"${dash}/>`;
  const steps = Array.from({ length: 46 }, (_, i) => 0.2 + i * 0.0175).filter((v) => v < 0.985);
  const sum = `<path d="M${steps.map((v) => `${x(v).toFixed(1)} ${y(DATA.theory[Math.round((v - 0.2) / 0.0175)]).toFixed(1)}`).join('L')}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="5" stroke-dasharray="1 11" stroke-linecap="round"/>`;
  const last = L.runs.at(-1);
  $('chart').innerHTML = [[10, '10 ms'], [100, '100 ms'], [1000, '1 second']].map(([v, t]) => `<path d="M70 ${y(v)}H760" stroke="#fff" stroke-opacity=".28" stroke-width="2"/><text x="60" y="${y(v) + 5}" text-anchor="end" fill="#fff">${t.replace(' second', ' s')}</text>`).join('') +
    `<path d="M${x(1)} 20V420" stroke="#fff" stroke-opacity=".6" stroke-width="3" stroke-dasharray="8 9"/><text x="${x(1) - 10}" y="38" text-anchor="end" fill="#fff">All it can do</text>` +
    [0.25, 0.5, 0.75, 1, 1.25, 1.5].map((v) => `<text x="${x(v)}" y="448" text-anchor="middle" fill="#fff">${Math.round(v * 100)}%</text>`).join('') +
    sum + line_('free', 'slow', '#ffd53d') + dots('free', 'slow', '#ffd53d') + line_('rope', 'slow', '#ff9ec0') + dots('rope', 'slow', '#ff9ec0') +
    `<text x="${x(last.level) - 6}" y="${y(last.free.slow) - 18}" text-anchor="end" fill="#ffd53d">Anyone can join the line</text><text x="${x(last.level) + 4}" y="${y(last.rope.slow) + 32}" text-anchor="end" fill="#ff9ec0">Roped off at ${L.rope}</text>`;
  const calmRun = L.runs.find((r) => r.level === 0.5), busy = L.runs.find((r) => r.level === 0.93), over = L.runs.find((r) => r.level === 1.2);
  $('chart').setAttribute('aria-label', `The wait of the unluckiest 1 in 100, by how busy the desk was. Without a rope it goes from ${time(calmRun.free.slow)} at half busy to ${time(last.free.slow)} at one and a half times what it can do. With one, it stays at ${time(last.rope.slow)}.`);
  $('charttext').innerHTML = `It’s the ticket check in this repo, and these are ${many(L.runs.reduce((a, r) => a + r.free.came + r.rope.came, 0))} real requests. The dots are the unluckiest 1 in 100. Half busy, they waited <b>${time(calmRun.free.slow)}</b>. At 93% it was <b>${time(busy.free.slow)}</b>. Past what the desk can do, the line never stops growing: <b>${time(over.free.slow)}</b> after only ${L.seconds} seconds of it. With a rope, ${share(over.rope.turned / over.rope.came)} got turned away and nobody else waited more than about <b>${time(over.rope.slow)}</b>. The dotted line is what the sums say should happen.`;
}

function words() {
  const crowdRun = L.runs.find((r) => r.level === L.polite.level).free;
  $('fooltext').textContent = `The usual way to test a website is a few fake visitors who ask, wait for the answer, and ask again. But when it slows down, so do they. Real people don’t: they keep turning up. ${L.polite.testers} polite testers set out to send ${many(L.polite.level * L.most * L.seconds)} requests in ${L.seconds} seconds, more than the desk can do, and reported that all was well. They’d sent ${many(L.polite.came)}.`;
  $('politeb').textContent = time(L.polite.slow);
  $('crowdb').textContent = time(crowdRun.slow);
  const codes = 18 ** 6;
  $('guesstext').innerHTML = `Codes are six letters, so there are <b>${many(codes / 1e6)} million</b> of them. Somebody hammering the desk flat out would have an even chance after <b>${Math.round(years(codes, L.most) * 365.25 * 10) / 10} days</b>. So each visitor gets five tries, then one more every ten seconds. Now it takes <b>${many(years(codes, 0.1))} years</b>.`;
  $('how').textContent = `The desk is one line of requests in a web server, checking one code at a time. The crowd turns up at random moments, ${L.seconds} seconds at each of ${L.runs.length} levels, and each wait is counted from when the request was due to be sent. The bottom of the chart goes up in steps of ten times, so a straight climb is a steep one.`;
}
for (const id of ['level', 'rope']) $(id).addEventListener('input', told);
addEventListener('resize', fit);
fit();
told();
chart();
words();
document.fonts.ready.then(() => {
  // Start with a line already there.
  for (let i = 0; i < 500; i++) advance(40);
  paint();
  if (!calm) requestAnimationFrame((now) => { before = now; frame(now); });
  else for (const id of ['level', 'rope']) $(id).addEventListener('input', () => { for (let i = 0; i < 300; i++) advance(40); paint(); });
});
