// The real server with one booked ticket, for load.mjs to crowd. The per-visitor limit is off: here, everyone's one computer.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeServer } from '../server/http.js';
import { loadSource } from '../server/source.js';
import { CollectionStore } from '../server/store.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url))), folder = mkdtempSync(join(tmpdir(), 'door-'));
const store = new CollectionStore(join(folder, 'door.db'), loadSource(join(root, 'source/met')));
const server = makeServer(store, root, { maxConnections: 100_000, door: { pockets: null, cost: 1024, desk: { served: 1, line: Number(process.argv[2]) } } });
server.keepAliveTimeout = 60_000;
server.listen(0, '127.0.0.1', async () => {
  const { port } = server.address();
  const booked = await fetch(`http://127.0.0.1:${port}/api/visits`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'load-test-ticket-1' }, body: JSON.stringify({ day: '2027-01-02', time: '10:00', people: 2 }) });
  const { visit, code } = await booked.json();
  process.send({ port, visit, code });
});
process.on('SIGTERM', () => { server.closeAllConnections(); server.close(); store.close(); rmSync(folder, { recursive: true, force: true }); process.exit(0); });
