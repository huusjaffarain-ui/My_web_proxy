import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp, validateDestination } from "../server.js";

async function startServer(fetchImpl = globalThis.fetch) {
  const server = createApp({ fetchImpl }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    })
  };
}

test("allows HTTPS URLs only for explicitly configured hostnames", () => {
  const allowed = validateDestination("https://www.youtube.com/watch?v=abc");
  assert.equal(allowed.destination.hostname, "www.youtube.com");

  for (const address of [
    "https://example.com/",
    "https://www.youtube.com.example.com/",
    "https://youtube.com@127.0.0.1/",
    "https://localhost/",
    "https://192.168.1.1/",
    "https://127.0.0.1/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://169.254.169.254/latest/meta-data/",
    "https://metadata.google.internal/",
    "http://www.reddit.com/",
    "ftp://www.google.com/",
    "file:///etc/passwd",
    "https://user:pass@www.google.com/",
    "https://www.google.com:8443/"
  ]) {
    assert.ok(validateDestination(address).error, `${address} should be rejected`);
  }
});

test("serves the homepage and health endpoint", async (t) => {
  const server = await startServer();
  t.after(() => server.close());

  const health = await fetch(`${server.origin}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });

  const homepage = await fetch(server.origin);
  const html = await homepage.text();
  assert.equal(homepage.status, 200);
  for (const site of ["YouTube", "Google Search", "Reddit", "Instagram", "TikTok", "X"]) {
    assert.ok(html.includes(site), `${site} shortcut should be present`);
  }
  assert.match(html, /id="home-button"[^>]+aria-label="Home"/);
  assert.match(html, /sandbox="allow-scripts allow-forms allow-popups/);
  assert.match(html, /may show a blank page or block proxy access/);
  assert.match(html, /site may need unsupported JavaScript or block proxy access/);
});

test("rejects unlisted destinations without making an upstream request", async (t) => {
  let upstreamCalls = 0;
  const server = await startServer(async () => {
    upstreamCalls += 1;
    return new Response("unexpected");
  });
  t.after(() => server.close());

  const response = await fetch(
    `${server.origin}/proxy?url=${encodeURIComponent("https://example.com/")}`
  );
  assert.equal(response.status, 400);
  assert.match(await response.text(), /not on the supported public-site allowlist/);
  assert.equal(upstreamCalls, 0);
});

test("rejects oversized POST bodies before making an upstream request", async (t) => {
  let upstreamCalls = 0;
  const server = await startServer(async () => {
    upstreamCalls += 1;
    return new Response("unexpected");
  });
  t.after(() => server.close());

  const response = await fetch(
    `${server.origin}/proxy?url=${encodeURIComponent("https://www.google.com/")}`,
    {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "x".repeat(1024 * 1024 + 1)
    }
  );
  assert.equal(response.status, 413);
  assert.equal(upstreamCalls, 0);
});

test("returns a gateway error when a supported website is unavailable", async (t) => {
  const server = await startServer(async () => {
    throw new Error("upstream unavailable");
  });
  t.after(() => server.close());

  const response = await fetch(
    `${server.origin}/proxy?url=${encodeURIComponent("https://www.google.com/")}`
  );
  assert.equal(response.status, 502);
  assert.match(await response.text(), /could not be reached/);
});

test("proxies allowed HTML while rewriting links and dropping credentials and cookies", async (t) => {
  let upstreamRequest;
  const server = await startServer(async (url, options) => {
    upstreamRequest = { url: String(url), options };
    return new Response(
      '<!doctype html><html><head><base href="/assets/"><link rel="stylesheet" href="site.css"><script src="app.js"></script></head><body><a href="/watch">Watch</a><a href="relative">Relative</a><img src="https://pbs.twimg.com/photo.jpg" srcset="small.jpg 1x, /large.jpg 2x"><form action="submit"><source src="clip.mp4"></form></body></html>',
      {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "set-cookie": "session=secret; HttpOnly",
          "content-security-policy": "default-src 'self'",
          "content-security-policy-report-only": "default-src 'none'",
          "x-frame-options": "DENY",
          "cross-origin-opener-policy": "same-origin",
          "cross-origin-embedder-policy": "require-corp",
          "cross-origin-resource-policy": "same-origin",
          "content-encoding": "gzip",
          "content-length": "999"
        }
      }
    );
  });
  t.after(() => server.close());

  const response = await fetch(
    `${server.origin}/proxy?url=${encodeURIComponent("https://www.youtube.com/")}`,
    { headers: { authorization: "Bearer secret", cookie: "session=private" } }
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.equal(upstreamRequest.url, "https://www.youtube.com/");
  assert.equal(upstreamRequest.options.headers.has("authorization"), false);
  assert.equal(upstreamRequest.options.headers.has("cookie"), false);
  assert.equal(response.headers.has("set-cookie"), false);
  for (const name of [
    "x-frame-options",
    "content-security-policy",
    "content-security-policy-report-only",
    "cross-origin-opener-policy",
    "cross-origin-embedder-policy",
    "cross-origin-resource-policy",
    "content-encoding",
    "content-length"
  ]) {
    assert.equal(response.headers.has(name), false, `${name} should be stripped`);
  }
  assert.match(html, /href="\/proxy\?url=https%3A%2F%2Fwww\.youtube\.com%2Fwatch"/);
  assert.match(html, /href="\/proxy\?url=https%3A%2F%2Fwww\.youtube\.com%2Frelative"/);
  assert.match(html, /href="\/proxy\?url=https%3A%2F%2Fwww\.youtube\.com%2Fsite\.css"/);
  assert.match(html, /src="\/proxy\?url=https%3A%2F%2Fwww\.youtube\.com%2Fapp\.js"/);
  assert.match(html, /srcset="\/proxy\?url=https%3A%2F%2Fwww\.youtube\.com%2Fsmall\.jpg 1x, \/proxy\?url=https%3A%2F%2Fwww\.youtube\.com%2Flarge\.jpg 2x"/);
  assert.match(html, /action="\/proxy\?url=https%3A%2F%2Fwww\.youtube\.com%2Fsubmit"/);
  assert.match(html, /src="\/proxy\?url=https%3A%2F%2Fwww\.youtube\.com%2Fclip\.mp4"/);
  assert.doesNotMatch(html, /<base\b/i);
  assert.match(html, /src="\/proxy\?url=https%3A%2F%2Fpbs\.twimg\.com%2Fphoto\.jpg"/);
});

test("rejects redirects outside the allowlist", async (t) => {
  const server = await startServer(async () => new Response(null, {
    status: 302,
    headers: { location: "https://example.com/" }
  }));
  t.after(() => server.close());

  const response = await fetch(
    `${server.origin}/proxy?url=${encodeURIComponent("https://www.google.com/")}`
  );
  assert.equal(response.status, 502);
  assert.match(await response.text(), /redirected to a destination that this proxy does not support/);
});
