import { resolve, dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadSource } from "./source.js";
import { CollectionStore } from "./store.js";
import { makeServer } from "./http.js";
import { startLegacy } from "./legacy.js";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
let port = 8911,
  database = resolve(root, ".runtime/collections.sqlite3");
for (let i = 0; i < args.length; i += 2) {
  if (args[i] === "--port") port = Number(args[i + 1]);
  else if (args[i] === "--database") database = resolve(args[i + 1]);
  else throw new Error("Use --port and --database");
}
if (!Number.isInteger(port) || port < 0 || port > 65535)
  throw new Error("Invalid port");
mkdirSync(dirname(database), { recursive: true });
const source = loadSource(resolve(root, "source/met"));
const store = new CollectionStore(database, source);
const legacy = await startLegacy(root, database + ".notes.db");
const server = makeServer(store, root, { legacyPort: legacy.port });
server.listen(port, "127.0.0.1", () =>
  console.log(`REST Studio: http://127.0.0.1:${server.address().port}`),
);
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  server.close();
  server.closeAllConnections();
  await legacy.close();
  store.close();
  process.exit(0);
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
legacy.child.on("exit", () => {
  if (!closing) {
    console.error("Legacy child stopped; shutting down owned server");
    close();
  }
});
