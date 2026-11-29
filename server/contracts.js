import { createHash } from "node:crypto";
export class Problem extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const hash = (value) => createHash("sha256").update(value).digest("hex");
export const canonical = (value) => JSON.stringify(value);
export function matchesReadTag(header, current) {
  if (header === undefined) return false;
  if (typeof header !== "string" || header.length > 2048)
    throw new Problem(400, "Invalid If-None-Match");
  let remaining = header.trim();
  if (remaining === "*") return true;
  let count = 0,
    match = false;
  while (remaining) {
    const token = /^(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"/u.exec(remaining);
    if (!token || ++count > 16)
      throw new Problem(400, "Invalid If-None-Match list");
    if (token[0].replace(/^W\//u, "") === current) match = true;
    remaining = remaining.slice(token[0].length).trimStart();
    if (!remaining) return match;
    if (remaining[0] !== ",")
      throw new Problem(400, "Invalid If-None-Match separator");
    remaining = remaining.slice(1).trimStart();
    if (!remaining) throw new Problem(400, "Invalid If-None-Match ending");
  }
  throw new Problem(400, "Empty If-None-Match");
}
export function object(value, keys) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    throw new Problem(422, "Unexpected object fields");
}
export function text(value, max, name, empty = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!empty && !value.trim()) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value) ||
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
      value,
    )
  )
    throw new Problem(422, `Invalid ${name}`);
  return value;
}
export function draft(value, catalog) {
  object(value, ["title", "introduction", "items"]);
  const result = {
    title: text(value.title, 100, "title"),
    introduction: text(value.introduction, 600, "introduction", true),
    items: [],
  };
  if (
    !Array.isArray(value.items) ||
    value.items.length < 1 ||
    value.items.length > 24
  )
    throw new Problem(422, "Choose between 1 and 24 objects");
  const seen = new Set();
  for (const item of value.items) {
    object(item, ["objectId", "caption", "alt"]);
    if (
      !Number.isSafeInteger(item.objectId) ||
      !catalog.has(item.objectId) ||
      seen.has(item.objectId)
    )
      throw new Problem(
        422,
        "Object must be unique and present in the verified source snapshot",
      );
    seen.add(item.objectId);
    result.items.push({
      objectId: item.objectId,
      caption: text(item.caption, 700, "caption", true),
      alt: text(item.alt, 300, "image description"),
    });
  }
  return result;
}
// A bounded JSON parser rejects duplicate keys before they can collapse in JSON.parse.
export function parseJSON(raw) {
  let i = 0;
  const ws = () => {
    while (/[ \t\r\n]/u.test(raw[i] ?? "") && i < raw.length) i++;
  };
  function string() {
    const start = i++;
    while (i < raw.length) {
      if (raw[i] === "\\") {
        i += 2;
        continue;
      }
      if (raw[i++] === '"') return JSON.parse(raw.slice(start, i));
    }
    throw new Error("Unterminated string");
  }
  function value(depth) {
    if (depth > 20) throw new Error("JSON nesting limit");
    ws();
    if (raw[i] === '"') return string();
    if (raw[i] === "{") {
      i++;
      ws();
      const result = Object.create(null),
        seen = new Set();
      if (raw[i] === "}") {
        i++;
        return result;
      }
      for (;;) {
        ws();
        if (raw[i] !== '"') throw new Error("Expected key");
        const key = string();
        if (seen.has(key)) throw new Error("Duplicate JSON key");
        seen.add(key);
        ws();
        if (raw[i++] !== ":") throw new Error("Expected colon");
        result[key] = value(depth + 1);
        ws();
        const next = raw[i++];
        if (next === "}") return result;
        if (next !== ",") throw new Error("Expected comma");
      }
    }
    if (raw[i] === "[") {
      i++;
      ws();
      const result = [];
      if (raw[i] === "]") {
        i++;
        return result;
      }
      for (;;) {
        result.push(value(depth + 1));
        ws();
        const next = raw[i++];
        if (next === "]") return result;
        if (next !== ",") throw new Error("Expected comma");
      }
    }
    const token =
      /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/u.exec(
        raw.slice(i),
      );
    if (!token) throw new Error("Invalid JSON token");
    i += token[0].length;
    const parsed = JSON.parse(token[0]);
    if (typeof parsed === "number" && !Number.isFinite(parsed))
      throw new Error("Nonfinite JSON number");
    return parsed;
  }
  try {
    const result = value(0);
    ws();
    if (i !== raw.length) throw new Error("Trailing JSON");
    return result;
  } catch (error) {
    throw new Problem(400, error.message);
  }
}
