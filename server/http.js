import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { resolve, extname } from "node:path";
import { TextDecoder } from "node:util";
import { Problem, parseJSON, hash, matchesReadTag } from "./contracts.js";
import { proxyLegacy } from "./legacy.js";
import { Door } from "./door.js";

export function makeServer(
  store,
  root,
  {
    legacyPort,
    bodyDeadline = 5000,
    legacyResponseDeadline = 10000,
    maxConnections = 24,
    door: doorRules,
  } = {},
) {
  const source = store.source;
  const door = new Door(store.db, doorRules);
  const send = (res, status, value, headers = {}) => {
    const bytes = Buffer.isBuffer(value)
      ? value
      : Buffer.from(JSON.stringify(value));
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": bytes.length,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    });
    res.end(bytes);
  };
  const body = (req, limit = 32768, allowEmpty = false) =>
    new Promise((resolveBody, reject) => {
      if (
        req.headers["transfer-encoding"] ||
        !/^\d{1,6}$/u.test(req.headers["content-length"] ?? "")
      )
        return reject(
          new Problem(
            411,
            "One Content-Length is required; chunked bodies are not supported",
          ),
        );
      const length = Number(req.headers["content-length"]);
      if (length < (allowEmpty ? 0 : 1) || length > limit)
        return reject(
          new Problem(413, `Body exceeds the ${limit}-byte profile`),
        );
      let size = 0;
      const chunks = [];
      const timer = setTimeout(() => {
        req.pause();
        reject(new Problem(408, "Absolute request body deadline exceeded"));
      }, bodyDeadline);
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > length) {
          clearTimeout(timer);
          req.pause();
          reject(new Problem(413, "Body too large"));
        } else chunks.push(chunk);
      });
      req.on("end", () => {
        clearTimeout(timer);
        if (size !== length) reject(new Problem(400, "Incomplete body"));
        else resolveBody(Buffer.concat(chunks));
      });
      req.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
  const server = createServer({ maxHeaderSize: 16384 }, async (req, res) => {
    const queue = req.url === "/queue";
    res.setHeader(
      "Content-Security-Policy",
      // The queue page is one closed file: everything it needs is inside it, and it can't fetch anything.
      queue
        ? "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; frame-ancestors 'none'"
        : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      const host = req.headers.host,
        port = server.address().port;
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`)
        throw new Problem(400, "Use this server’s loopback host and port");
      if (req.headers.origin && req.headers.origin !== `http://${host}`)
        throw new Problem(403, "Cross-origin requests are not accepted");
      const url = new URL(req.url, `http://${host}`),
        path = url.pathname;
      if (req.url.includes("\\") || /%2f|%5c|%2e/iu.test(req.url))
        throw new Problem(400, "Invalid encoded path");
      if (path === "/legacy") {
        res.writeHead(308, { Location: "/legacy/" });
        res.end();
        return;
      }
      if (path.startsWith("/legacy/")) {
        if (!legacyPort) throw new Problem(503, "Legacy service unavailable");
        if (req.headers["transfer-encoding"])
          throw new Problem(400, "Legacy transfer encoding is not supported");
        const legacyBody =
          req.headers["content-length"] !== undefined
            ? await body(req, 65536, true)
            : undefined;
        await proxyLegacy(
          req,
          res,
          legacyPort,
          legacyBody,
          legacyResponseDeadline,
        );
        return;
      }
      const mutation = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      if (mutation && req.headers["content-type"] !== "application/json")
        throw new Problem(415, "Use application/json");
      let raw;
      if (mutation) raw = await body(req);
      if (req.method === "GET" || req.method === "HEAD") {
        const json = (value, tag) => {
          if (tag && matchesReadTag(req.headers["if-none-match"], tag)) {
            res.writeHead(304, { ETag: tag, "Cache-Control": "no-store" });
            res.end();
            return;
          }
          send(res, 200, value, tag ? { ETag: tag } : {});
        };
        if (queue) {
          send(res, 200, readFileSync(resolve(root, "door/index.html")), {
            "Content-Type": "text/html; charset=utf-8",
          });
          return;
        }
        if (path === "/api/catalog") {
          json({
            sourceHash: source.hash,
            objects: [...source.catalog.values()],
          });
          return;
        }
        if (path === "/api/source") {
          json(source.manifest);
          return;
        }
        if (path === "/api/openapi") {
          json(JSON.parse(readFileSync(resolve(root, "docs/openapi.json"))));
          return;
        }
        if (path === "/api/workspace") {
          const w = store.workspace();
          json(w, w.etag);
          return;
        }
        if (path === "/api/publications") {
          json(store.history());
          return;
        }
        if (path === "/api/public/collection") {
          const p = store.current();
          if (!p) throw new Problem(404, "No collection has been published");
          json(p, p.etag);
          return;
        }
        if (path === "/api/visits") {
          const day = url.searchParams.get("day");
          json({ day, times: door.left(day) });
          return;
        }
        const publication =
          /^\/api\/public\/publications\/([1-9]\d{0,8})$/u.exec(path);
        if (publication) {
          const p = store.publication(Number(publication[1]));
          if (url.searchParams.get("download") === "1")
            res.setHeader(
              "Content-Disposition",
              `attachment; filename="collection-${p.id}.json"`,
            );
          json(p, p.etag);
          return;
        }
        const sourceId = /^\/api\/source\/([1-9]\d{0,8})$/u.exec(path);
        if (sourceId) {
          const entry = source.manifest.records.find(
            (r) => r.id === Number(sourceId[1]),
          );
          if (!entry) throw new Problem(404, "Source record not found");
          const bytes = readFileSync(resolve(root, "source/met", entry.file));
          if (hash(bytes) !== entry.sha256)
            throw new Error("Source file changed after startup");
          send(res, 200, bytes, {
            "Content-Disposition": `attachment; filename="met-${entry.id}.json"`,
          });
          return;
        }
        const media = /^\/media\/([1-9]\d{0,8})\.jpg$/u.exec(path);
        if (media) {
          const bytes = source.images.get(Number(media[1]));
          if (!bytes) throw new Problem(404, "Image not found");
          send(res, 200, bytes, {
            "Content-Type": "image/jpeg",
            "Cache-Control": "public, max-age=3600",
          });
          return;
        }
        const file =
          path === "/" || path === "/gallery" ? "index.html" : path.slice(1);
        if (
          !/^(index\.html|legacy-theme\.css|assets\/[a-zA-Z0-9_.-]+|fonts\/[a-zA-Z0-9_.-]+)$/u.test(
            file,
          )
        )
          throw new Problem(404, "Not found");
        const full = resolve(root, "dist", file);
        if (!existsSync(full))
          throw new Problem(404, "Build the client with npm run build");
        const mime =
          {
            ".html": "text/html; charset=utf-8",
            ".js": "text/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".woff2": "font/woff2",
            ".txt": "text/plain; charset=utf-8",
          }[extname(full)] ?? "application/octet-stream";
        const bytes = readFileSync(full);
        send(res, 200, bytes, {
          "Content-Type": mime,
        });
        return;
      }
      const data = parseJSON(
        new TextDecoder("utf-8", { fatal: true }).decode(
          raw ?? Buffer.alloc(0),
        ),
      );
      if (req.method === "PUT" && path === "/api/workspace") {
        const value = store.save(data, req.headers["if-match"]);
        send(res, 200, value, { ETag: value.etag });
        return;
      }
      if (
        req.method === "POST" &&
        (path === "/api/publications" || path === "/api/rollback")
      ) {
        const value = store.publish(
          data,
          req.headers["if-match"],
          req.headers["idempotency-key"],
          path === "/api/rollback",
        );
        send(res, value.replayed ? 200 : 201, value, {
          ETag: value.workspace.etag,
          "Idempotency-Replayed": String(value.replayed),
          Location: `/api/public/publications/${value.publication.id}`,
        });
        return;
      }
      if (req.method === "POST" && path === "/api/visits") {
        const visit = await door.book(data, req.headers["idempotency-key"]);
        send(res, 201, visit);
        return;
      }
      if (req.method === "POST" && path === "/api/visits/check") {
        send(res, 200, await door.check(data, req.socket.remoteAddress));
        return;
      }
      throw new Problem(404, "Route not found");
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const status =
        error instanceof Problem
          ? error.status
          : error instanceof TypeError
            ? 400
            : 500;
      send(
        res,
        status,
        {
          error: status === 500 ? "Internal error" : error.message,
          ...(error.details ?? {}),
        },
        error.details?.retryAfter
          ? { "Retry-After": String(error.details.retryAfter) }
          : { Connection: "close" },
      );
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 8000;
  server.keepAliveTimeout = 3000;
  server.maxConnections = maxConnections;
  return server;
}
