import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { HistoriaPojazduClient } from "../src/historiaPojazduClient.js";

function parseCookies(cookieHeader = "") {
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((cookies, part) => {
      const [name, ...rest] = part.split("=");
      cookies[name] = rest.join("=");
      return cookies;
    }, {});
}

test("ensureSession performs warmup and retries with XSRF token", async (t) => {
  const observed = {
    warmupGetCalls: 0,
    warmupPostCalls: 0,
    initDataCalls: 0,
    lastInitHeaders: {}
  };

  const server = createServer((req, res) => {
    const path = req.url || "";

    if (req.method === "GET" && path.startsWith("/nforms/engine/ng/index")) {
      observed.warmupGetCalls += 1;
      res.writeHead(200, {
        "Set-Cookie": "NFJSESSIONID=test-session; Path=/; HttpOnly"
      });
      res.end("<html>ok</html>");
      return;
    }

    if (req.method === "POST" && path.startsWith("/nforms/engine/ng/index")) {
      observed.warmupPostCalls += 1;
      req.resume();
      req.on("end", () => {
        res.writeHead(200, {
          "Set-Cookie": "XSRF-TOKEN=test-xsrf-token; Path=/"
        });
        res.end("<html>warmed up</html>");
      });
      return;
    }

    if (req.method === "GET" && path === "/api/init-data") {
      observed.initDataCalls += 1;
      observed.lastInitHeaders = req.headers;

      const cookies = parseCookies(req.headers.cookie || "");
      const xsrfHeader = req.headers["x-xsrf-token"];

      if (!cookies["XSRF-TOKEN"] || !xsrfHeader) {
        res.writeHead(406, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "XSRF-TOKEN" }));
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ready: true }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Server did not start on TCP socket");
  }

  const client = new HistoriaPojazduClient({
    baseUrl: `http://127.0.0.1:${address.port}/api`,
    timeoutMs: 5000
  });

  const initData = await client.ensureSession();

  assert.equal(initData.ready, true);
  assert.equal(observed.initDataCalls, 2);
  assert.equal(observed.warmupGetCalls, 1);
  assert.equal(observed.warmupPostCalls, 1);
  assert.match(String(observed.lastInitHeaders["nf_wid"] || ""), /^HistoriaPojazdu:/);
  assert.equal(observed.lastInitHeaders["x-xsrf-token"], "test-xsrf-token");
});
