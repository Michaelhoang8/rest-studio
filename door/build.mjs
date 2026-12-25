// Pack the page into one file that opens anywhere: node door/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { crowd } from './queue.js';

const at = (name) => new URL(name, import.meta.url);
const text = (name) => readFileSync(at(name), 'utf8').replaceAll('\r\n', '\n');
const base64 = (name) => readFileSync(at(name)).toString('base64');
const load = JSON.parse(text('load.json'));

const scale = 1000 / load.most / (load.service.reduce((a, b) => a + b, 0) / load.service.length), service = load.service.map((v) => v * scale);
// What the sums say the unluckiest 1 in 100 would wait, with nothing in the way but the line itself.
const theory = Array.from({ length: 46 }, (_, i) => 0.2 + i * 0.0175).filter((v) => v < 0.985).map((level) => +crowd({ level, service, people: 200000, seed: 5 }).slow.toFixed(2));
const art = ['vase', 'plate', 'flask', 'picture'].map((name) => `<img alt="" src="data:image/webp;base64,${base64(`page/art/${name}.webp`)}">`).join('');

let page = text('page/source.html');
for (const [key, value] of Object.entries({
  '@@SHOW@@': base64('page/Show.woff2'),
  '@@TEXT@@': base64('page/Text500.woff2'),
  '@@BOLD@@': base64('page/Text900.woff2'),
  '@@ART@@': art,
  '@@ROPE@@': String(load.rope),
  '@@DATA@@': JSON.stringify({ load, theory }),
  '@@CODE@@': (text('queue.js') + text('page/page.js')).replace(/^export /gm, ''),
}))
  page = page.replaceAll(key, () => value);
writeFileSync(at('index.html'), page);
