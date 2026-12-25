import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Desk, LETTERS, Pockets, ROOM, TIMES } from "../server/door.js";
import { makeServer } from "../server/http.js";
import { loadSource } from "../server/source.js";
import { CollectionStore } from "../server/store.js";

const source = loadSource(resolve("source/met"));
const DAY = "2027-03-14";

async function museum(t, door = {}) {
  const dir = mkdtempSync(join(tmpdir(), "rest-door-"));
  const store = new CollectionStore(join(dir, "store.db"), source);
  const server = makeServer(store, resolve("."), {
    maxConnections: 500,
    door: { cost: 16, ...door },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  let n = 0;
  const post = async (path, body, key) => {
    const response = await fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(path === "/api/visits"
          ? { "Idempotency-Key": key ?? `booking-key-${++n}-${"x".repeat(8)}` }
          : {}),
      },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      retry: response.headers.get("retry-after"),
      ...(await response.json()),
    };
  };
  const left = async (day = DAY) =>
    (await (await fetch(`${base}/api/visits?day=${day}`)).json()).times;
  return { post, left, store, base };
}

test("a pocket empties, then fills up one at a time and never past the top", () => {
  const pockets = new Pockets({ goes: 3, every: 1000 });
  const take = (now) => pockets.take("a", now);
  assert.deepEqual(
    [0, 0, 0, 0].map((t) => take(t).ok),
    [true, true, true, false],
  );
  assert.equal(take(0).wait, 1);
  assert.equal(take(999).ok, false);
  assert.equal(take(1000).ok, true);
  assert.equal(take(1000).ok, false);
  assert.deepEqual(
    [90000, 90000, 90000, 90000].map((t) => take(t).ok),
    [true, true, true, false],
  );
  assert.equal(
    pockets.take("b", 90000).ok,
    true,
    "one visitor's tries don't use up another's",
  );
});

test("pockets don't pile up for ever", () => {
  const pockets = new Pockets({ most: 100 });
  for (let i = 0; i < 1000; i++) pockets.take(`visitor ${i}`, i);
  assert.equal(pockets.pockets.size, 100);
  assert.ok(pockets.pockets.has("visitor 999"));
});

test("the desk serves in order, and turns people away once the line is full", async () => {
  const desk = new Desk({ served: 1, line: 3 }),
    order = [],
    gates = [];
  const job = (name) =>
    desk.run(() => {
      order.push(name);
      return new Promise((r) => gates.push(() => r(name)));
    });
  const all = ["a", "b", "c", "d"].map(job);
  await assert.rejects(job("e"), { status: 503 });
  for (let i = 0; i < 4; i++) {
    assert.equal(order.length, i + 1, "one at a time");
    gates[i]();
    await all[i];
    await new Promise((r) => setImmediate(r));
  }
  assert.deepEqual(order, ["a", "b", "c", "d"]);
  assert.equal(desk.busy, 0);
});

test("a job that blows up lets the next one go", async () => {
  const desk = new Desk({ served: 1, line: 3 });
  const bad = desk.run(async () => {
    throw new Error("oops");
  });
  const good = desk.run(async () => "fine");
  await assert.rejects(bad, /oops/u);
  assert.equal(await good, "fine");
});

test("book, turn up once, and be told if you've been in already", async (t) => {
  const { post, left, store } = await museum(t);
  assert.deepEqual(
    (await left()).map((x) => x.time),
    TIMES,
  );
  const got = await post("/api/visits", { day: DAY, time: "10:00", people: 3 });
  assert.equal(got.status, 201);
  assert.match(got.code, new RegExp(`^[${LETTERS}]{6}$`, "u"));
  assert.equal((await left())[0].left, ROOM - 3);
  const first = await post("/api/visits/check", {
    visit: got.visit,
    code: got.code,
  });
  assert.equal(first.status, 200);
  assert.deepEqual([first.people, first.alreadyIn], [3, false]);
  assert.equal(
    (await post("/api/visits/check", { visit: got.visit, code: got.code }))
      .alreadyIn,
    true,
  );
  const row = store.db.prepare("SELECT * FROM visits").get();
  assert.ok(
    !JSON.stringify(row).includes(got.code) &&
      !Buffer.from(row.code).includes(got.code),
    "the code itself is never kept",
  );
});

test("a wrong code and a made-up visit get exactly the same answer", async (t) => {
  const { post } = await museum(t);
  const { visit } = await post("/api/visits", {
    day: DAY,
    time: "10:00",
    people: 1,
  });
  const wrong = await post("/api/visits/check", { visit, code: "AAAAAA" });
  const nobody = await post("/api/visits/check", {
    visit: 999,
    code: "AAAAAA",
  });
  assert.deepEqual([wrong.status, wrong.error], [404, "No ticket like that"]);
  assert.deepEqual([nobody.status, nobody.error], [404, "No ticket like that"]);
});

test("a hundred people going for the last places never oversell a time", async (t) => {
  const { post, left } = await museum(t);
  const all = await Promise.all(
    Array.from({ length: 100 }, () =>
      post("/api/visits", { day: DAY, time: "11:30", people: 1 }),
    ),
  );
  assert.equal(all.filter((r) => r.status === 201).length, ROOM);
  assert.equal(all.filter((r) => r.status === 409).length, 100 - ROOM);
  assert.equal((await left()).find((x) => x.time === "11:30").left, 0);
  assert.equal(
    (await left("2027-03-15")).find((x) => x.time === "11:30").left,
    ROOM,
  );
});

test("sending the same booking twice books once", async (t) => {
  const { post, left } = await museum(t);
  const key = "the-same-key-both-times",
    body = { day: DAY, time: "12:00", people: 2 };
  const [a, b] = await Promise.all([
    post("/api/visits", body, key),
    post("/api/visits", body, key),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  assert.equal(
    (a.status === 409 ? a : b).visit,
    (a.status === 201 ? a : b).visit,
  );
  assert.equal((await left()).find((x) => x.time === "12:00").left, ROOM - 2);
  const other = await post("/api/visits", { ...body, people: 3 }, key);
  assert.match(other.error, /different booking/u);
});

test("five guesses, then it says how long to wait", async (t) => {
  let now = 0;
  const { post } = await museum(t, { now: () => now });
  const guess = () => post("/api/visits/check", { visit: 1, code: "BBBBBB" });
  for (let i = 0; i < 5; i++) assert.equal((await guess()).status, 404);
  const stop = await guess();
  assert.deepEqual([stop.status, stop.retry], [429, "10"]);
  now = 10_000;
  assert.equal((await guess()).status, 404);
  assert.equal((await guess()).status, 429);
});

test("when the line's full the rest are told at once, and nobody's lost", async (t) => {
  const { post } = await museum(t, {
    pockets: null,
    cost: 4096,
    desk: { served: 1, line: 5 },
  });
  const { visit, code } = await post("/api/visits", {
    day: DAY,
    time: "10:00",
    people: 1,
  });
  const all = await Promise.all(
    Array.from({ length: 40 }, () =>
      post("/api/visits/check", { visit, code }),
    ),
  );
  const served = all.filter((r) => r.status === 200),
    turned = all.filter((r) => r.status === 503);
  assert.equal(served.length + turned.length, 40);
  assert.ok(served.length >= 6 && turned.length > 0);
  assert.ok(turned.every((r) => r.retry === "1"));
  assert.equal(served.filter((r) => !r.alreadyIn).length, 1);
});

test("nonsense is turned down politely", async (t) => {
  const { post, base } = await museum(t);
  for (const [body, status] of [
    [{ day: "2027-02-30", time: "10:00", people: 1 }, 422],
    [{ day: DAY, time: "09:00", people: 1 }, 422],
    [{ day: DAY, time: "10:00", people: 0 }, 422],
    [{ day: DAY, time: "10:00", people: 1.5 }, 422],
    [{ day: DAY, time: "10:00", people: 1, extra: 1 }, 422],
  ])
    assert.equal((await post("/api/visits", body)).status, status);
  assert.equal(
    (await post("/api/visits", { day: DAY, time: "10:00", people: 1 }, "short"))
      .status,
    400,
  );
  assert.equal((await fetch(`${base}/api/visits?day=soon`)).status, 422);
  assert.equal(
    (await post("/api/visits/check", { visit: "1", code: "x" })).status,
    422,
  );
});
