// The front door: free timed tickets, a desk that checks them, and two rules that keep a crowd from flattening it.
import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { canonical, hash, object, Problem } from "./contracts.js";

/** So many people in each half hour. */
export const ROOM = 40;
export const TIMES = Array.from(
  { length: 14 },
  (_, i) => `${10 + (i >> 1)}:${i % 2 ? "30" : "00"}`,
);
/** No vowels, so no accidental words, and nothing that looks like something else. */
export const LETTERS = "BCDFGHJKMNPQRTVWXY";

/** A desk with a rope: a few people served at once, a few in line, and nobody else let in to wait. */
export class Desk {
  constructor({ served = 1, line = 20 } = {}) {
    this.served = served;
    this.line = line;
    this.busy = 0;
    this.waiting = [];
  }
  run(work) {
    if (this.busy >= this.served && this.waiting.length >= this.line)
      return Promise.reject(
        new Problem(503, "The line is full. Try again in a second.", {
          retryAfter: 1,
        }),
      );
    return new Promise((done, fail) => {
      this.waiting.push({ work, done, fail });
      this.next();
    });
  }
  next() {
    while (this.busy < this.served && this.waiting.length) {
      const { work, done, fail } = this.waiting.shift();
      this.busy++;
      work()
        .then(done, fail)
        .finally(() => {
          this.busy--;
          this.next();
        });
    }
  }
}

/** A pocketful of goes for each visitor. One comes back every so often, up to a full pocket. */
export class Pockets {
  constructor({ goes = 5, every = 10_000, most = 10_000 } = {}) {
    this.goes = goes;
    this.every = every;
    this.most = most;
    this.pockets = new Map();
  }
  take(who, now) {
    const pocket = this.pockets.get(who) ?? { left: this.goes, at: now };
    const left = Math.min(
      this.goes,
      pocket.left + Math.max(0, now - pocket.at) / this.every,
    );
    // Oldest first in the map, so a flood of new names pushes out whoever has been quiet the longest.
    this.pockets.delete(who);
    if (this.pockets.size >= this.most)
      this.pockets.delete(this.pockets.keys().next().value);
    const ok = left >= 1;
    this.pockets.set(who, { left: ok ? left - 1 : left, at: now });
    return {
      ok,
      left: Math.floor(ok ? left - 1 : 0),
      wait: ok ? 0 : Math.ceil(((1 - left) * this.every) / 1000),
    };
  }
}

const slow = (secret, salt, cost) =>
  new Promise((done, fail) =>
    scrypt(secret, salt, 32, { N: cost, r: 8, p: 1 }, (error, key) =>
      error ? fail(error) : done(key),
    ),
  );

export class Door {
  /** cost: how slow checking a code is on purpose, so a stolen list of codes is no use to anyone. */
  constructor(db, { cost = 1024, desk, pockets, now = () => Date.now() } = {}) {
    this.db = db;
    this.cost = cost;
    this.now = now;
    this.desk = new Desk(desk);
    this.pockets = pockets === null ? null : new Pockets(pockets);
    db.exec(`CREATE TABLE IF NOT EXISTS visits(id INTEGER PRIMARY KEY, day TEXT NOT NULL, time TEXT NOT NULL, people INTEGER NOT NULL CHECK(people BETWEEN 1 AND 6), salt BLOB NOT NULL, code BLOB NOT NULL, arrived_at TEXT);
      CREATE INDEX IF NOT EXISTS visits_when ON visits(day,time);
      CREATE TABLE IF NOT EXISTS visit_retries(key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, visit INTEGER NOT NULL REFERENCES visits(id));`);
  }
  day(value) {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/u.test(value) ||
      new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) !== value
    )
      throw new Problem(422, "Pick a real day, like 2027-03-14");
    return value;
  }
  left(day) {
    const taken = new Map(
      this.db
        .prepare(
          "SELECT time,SUM(people) AS n FROM visits WHERE day=? GROUP BY time",
        )
        .all(this.day(day))
        .map((r) => [r.time, r.n]),
    );
    return TIMES.map((time) => ({ time, left: ROOM - (taken.get(time) ?? 0) }));
  }
  /** The code is only ever shown here. What's kept is a scrambled copy that can't be turned back. */
  async book(value, key) {
    object(value, ["day", "time", "people"]);
    const day = this.day(value.day);
    if (!TIMES.includes(value.time))
      throw new Problem(422, "Pick one of the times on the list");
    if (!Number.isInteger(value.people) || value.people < 1 || value.people > 6)
      throw new Problem(422, "Between 1 and 6 people");
    if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{16,100}$/u.test(key))
      throw new Problem(
        400,
        "Send an Idempotency-Key of 16 to 100 letters and digits",
      );
    const fingerprint = hash(canonical([day, value.time, value.people]));
    const code = Array.from(
      { length: 6 },
      () => LETTERS[randomInt(LETTERS.length)],
    ).join("");
    const salt = randomBytes(16);
    const scrambled = await slow(code, salt, this.cost);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const before = this.db
        .prepare("SELECT * FROM visit_retries WHERE key=?")
        .get(key);
      if (before)
        throw new Problem(
          409,
          before.fingerprint === fingerprint
            ? "That booking went through already. Its code was only shown once."
            : "That key was used for a different booking",
          { visit: before.visit },
        );
      const { n } = this.db
        .prepare(
          "SELECT COALESCE(SUM(people),0) AS n FROM visits WHERE day=? AND time=?",
        )
        .get(day, value.time);
      if (n + value.people > ROOM)
        throw new Problem(
          409,
          `Only ${ROOM - n} places left at ${value.time}`,
          { left: ROOM - n },
        );
      const id = Number(
        this.db
          .prepare(
            "INSERT INTO visits(day,time,people,salt,code) VALUES(?,?,?,?,?)",
          )
          .run(day, value.time, value.people, salt, scrambled).lastInsertRowid,
      );
      this.db
        .prepare("INSERT INTO visit_retries VALUES(?,?,?)")
        .run(key, fingerprint, id);
      this.db.exec("COMMIT");
      return { visit: id, code, day, time: value.time, people: value.people };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  /** At the desk. Wrong codes and made-up numbers take just as long and get the same answer. */
  async check(value, who) {
    object(value, ["visit", "code"]);
    if (
      !Number.isSafeInteger(value.visit) ||
      value.visit < 1 ||
      typeof value.code !== "string" ||
      value.code.length > 32
    )
      throw new Problem(422, "Send the visit number and its code");
    const pocket = this.pockets?.take(who, this.now());
    if (pocket && !pocket.ok)
      throw new Problem(429, `Too many tries. Wait ${pocket.wait} seconds.`, {
        retryAfter: pocket.wait,
      });
    return this.desk.run(async () => {
      const row = this.db
        .prepare("SELECT * FROM visits WHERE id=?")
        .get(value.visit);
      const got = await slow(
        value.code,
        row?.salt ?? Buffer.alloc(16),
        this.cost,
      );
      if (!row || !timingSafeEqual(got, row.code))
        throw new Problem(404, "No ticket like that", {
          triesLeft: pocket?.left,
        });
      const first = this.db
        .prepare(
          "UPDATE visits SET arrived_at=? WHERE id=? AND arrived_at IS NULL",
        )
        .run(new Date(this.now()).toISOString(), row.id).changes;
      return {
        visit: row.id,
        day: row.day,
        time: row.time,
        people: row.people,
        alreadyIn: !first,
      };
    });
  }
}
