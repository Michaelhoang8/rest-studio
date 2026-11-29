import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { request } from "node:http";
import { resolve } from "node:path";

export async function startLegacy(
  root,
  database,
  python = process.env.PYTHON ?? "python",
) {
  const child = spawn(
    python,
    ["-u", resolve(root, "scripts/legacy_service.py"), database],
    { cwd: root, stdio: ["pipe", "pipe", "inherit"], windowsHide: true },
  );
  const lines = createInterface({ input: child.stdout });
  const port = await new Promise((resolvePort, reject) => {
    const timer = setTimeout(() => {
      child.stdin.end();
      child.kill();
      reject(new Error("Legacy startup timed out"));
    }, 8000);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Legacy exited before readiness: ${code}`));
    });
    lines.once("line", (line) => {
      clearTimeout(timer);
      try {
        const data = JSON.parse(line);
        if (!Number.isInteger(data.port) || data.port < 1 || data.port > 65535)
          throw new Error("Invalid legacy port");
        resolvePort(data.port);
      } catch (error) {
        child.stdin.end();
        reject(error);
      }
    });
  });
  return {
    port,
    child,
    async close() {
      lines.close();
      child.stdin.end();
      if (child.exitCode !== null) return;
      await new Promise((resolveExit) => {
        const timer = setTimeout(() => child.kill(), 2500);
        child.once("exit", () => {
          clearTimeout(timer);
          resolveExit();
        });
      });
    },
  };
}

export function proxyLegacy(req, res, port, body, deadlineMs = 10000) {
  return new Promise((resolveProxy, reject) => {
    let settled = false;
    let timer;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      res.off("close", disconnect);
      if (error) reject(error);
      else resolveProxy();
    };
    const disconnect = () => {
      if (!res.writableEnded)
        upstream.destroy(new Error("Client disconnected"));
    };
    const headers = {
      ...req.headers,
      host: `127.0.0.1:${port}`,
      connection: "close",
    };
    delete headers.origin;
    const upstream = request(
      {
        host: "127.0.0.1",
        port,
        path: req.url.slice("/legacy".length),
        method: req.method,
        headers,
        timeout: 10000,
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size > 2_000_000)
            upstream.destroy(new Error("Legacy response limit"));
          else chunks.push(chunk);
        });
        response.on("end", () => {
          let bytes = Buffer.concat(chunks);
          const out = { ...response.headers };
          delete out.connection;
          delete out["transfer-encoding"];
          const path = req.url.split("?")[0];
          if (
            req.method === "HEAD" &&
            ["/legacy/", "/legacy/rest.js", "/legacy/openapi.json"].includes(
              path,
            )
          )
            delete out["content-length"];
          if (path === "/legacy/" && req.method !== "HEAD")
            bytes = Buffer.from(
              bytes
                .toString("utf8")
                .replaceAll('href="/', 'href="/legacy/')
                .replaceAll('src="/', 'src="/legacy/')
                .replace(
                  "</head>",
                  '<link rel="stylesheet" href="/legacy-theme.css" /></head>',
                ),
            );
          if (path === "/legacy/rest.js" && req.method !== "HEAD")
            bytes = Buffer.from(
              bytes
                .toString("utf8")
                .replace(
                  'let path = "/api/v1/notes"',
                  'let path = "/legacy/api/v1/notes"',
                ),
            );
          if (out.location?.startsWith("/"))
            out.location = "/legacy" + out.location;
          if (path === "/legacy/openapi.json" && req.method !== "HEAD") {
            const contract = JSON.parse(bytes);
            contract.servers = [{ url: "/legacy" }];
            bytes = Buffer.from(JSON.stringify(contract));
          }
          if (
            req.method !== "HEAD" &&
            ![204, 304].includes(response.statusCode)
          )
            out["content-length"] = String(bytes.length);
          res.writeHead(response.statusCode, out);
          res.end(req.method === "HEAD" ? undefined : bytes);
          finish();
        });
        response.on("error", finish);
      },
    );
    upstream.on("timeout", () =>
      upstream.destroy(new Error("Legacy response idle timeout")),
    );
    upstream.on("error", finish);
    timer = setTimeout(
      () =>
        upstream.destroy(
          new Error("Legacy absolute response deadline exceeded"),
        ),
      deadlineMs,
    );
    res.on("close", disconnect);
    upstream.end(body);
  });
}
