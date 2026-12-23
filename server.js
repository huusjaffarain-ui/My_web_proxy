import { isIP } from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import express from "express";
import { ProxyAgent } from "undici";
import { render } from "dom-serializer";
import { parseDocument } from "htmlparser2";

const PUBLIC_DIR = fileURLToPath(new URL("./public/", import.meta.url));
const PORT = process.env.PORT || 3000;
const MAX_POST_BYTES = 1024 * 1024;
const MAX_HTML_BYTES = 10 * 1024 * 1024;
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_CLIENTS = 5_000;
const REQUEST_TIMEOUT_MS = 20_000;
const SAFE_POST_TYPES = new Set([
  "application/json",
  "application/x-www-form-urlencoded",
  "multipart/form-data",
  "text/plain"
]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "content-encoding",
  "set-cookie",
  "set-cookie2"
]);
const STRIPPED_UPSTREAM_HEADERS = new Set([
  ...HOP_BY_HOP_HEADERS,
  "x-frame-options",
  "content-security-policy",
  "content-security-policy-report-only",
  "cross-origin-opener-policy",
  "cross-origin-embedder-policy",
  "cross-origin-resource-policy"
]);

const ALLOWED_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "google.com",
  "www.google.com",
  "reddit.com",
  "www.reddit.com",
  "redditstatic.com",
  "www.redditstatic.com",
  "redditmedia.com",
  "styles.redditmedia.com",
  "instagram.com",
  "www.instagram.com",
  "tiktok.com",
  "www.tiktok.com",
  "x.com",
  "www.x.com",
  "twitter.com",
  "www.twitter.com",
  "pbs.twimg.com",
  "abs.twimg.com"
]);
const ALLOWED_HOST_SUFFIXES = [
  "instagram.com",
  "cdninstagram.com",
  "tiktok.com",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "tiktokv.com",
  "ttwstatic.com",
  "byteoversea.com",
  "ibytedtos.com",
  "ibyteimg.com",
  "muscdn.com",
  "x.com",
  "twitter.com",
  "twimg.com"
];

export function validateDestination(value) {
  let destination;
  try {
    destination = new URL(value);
  } catch {
    return { error: "Enter a valid website address." };
  }

  const hostname = destination.hostname.toLowerCase();
  if (
    destination.protocol !== "https:" ||
    destination.username ||
    destination.password ||
    (destination.port && destination.port !== "443") ||
    isIP(hostname.replace(/^\[|\]$/g, "")) !== 0 ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    (!ALLOWED_HOSTS.has(hostname)
      && !ALLOWED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(`.${suffix}`)))
  ) {
    return { error: "This address is not on the supported public-site allowlist." };
  }

  return { destination };
}

function proxyUrl(destination) {
  return `/proxy?url=${encodeURIComponent(destination.href)}`;
}

function rewriteResource(value, base) {
  if (!value || value.startsWith("#") || /^(data|javascript|mailto|tel):/i.test(value)) {
    return value;
  }

  let destination;
  try {
    destination = new URL(value, base);
  } catch {
    return value;
  }

  if (!validateDestination(destination.href).destination) return value;
  return proxyUrl(destination);
}

function rewriteSrcset(value, base) {
  const candidates = [];
  let position = 0;

  while (position < value.length) {
    while (position < value.length && /[\s,]/.test(value[position])) position += 1;
    if (position >= value.length) break;

    const urlStart = position;
    while (position < value.length && !/\s/.test(value[position])) position += 1;
    let url = value.slice(urlStart, position);
    const hasTrailingComma = url.endsWith(",");
    if (hasTrailingComma) {
      url = url.replace(/,+$/, "");
      if (url) candidates.push(rewriteResource(url, base));
      continue;
    }

    const descriptorsStart = position;
    let inParentheses = false;
    while (position < value.length) {
      if (value[position] === "(") inParentheses = true;
      if (value[position] === ")") inParentheses = false;
      if (value[position] === "," && !inParentheses) break;
      position += 1;
    }

    const descriptors = value.slice(descriptorsStart, position).trim();
    candidates.push(`${rewriteResource(url, base)}${descriptors ? ` ${descriptors}` : ""}`);
    if (value[position] === ",") position += 1;
  }

  return candidates.join(", ");
}

function rewriteCss(css, base) {
  return css.replace(/url\(\s*(?:(["'])(.*?)\1|([^)]*?))\s*\)/gi, (match, quote, quotedUrl, unquotedUrl) => {
    const value = (quotedUrl ?? unquotedUrl ?? "").trim();
    const rewritten = rewriteResource(value, base);
    return rewritten === value ? match : `url("${rewritten}")`;
  });
}

function rewriteHtml(html, base) {
  const document = parseDocument(html, { decodeEntities: false });
  const visit = (node) => {
    if (node.attribs) {
      for (const attribute of ["href", "src", "action", "poster"]) {
        const value = node.attribs[attribute];
        if (value) node.attribs[attribute] = rewriteResource(value, base);
      }
      if (node.attribs.srcset) {
        node.attribs.srcset = rewriteSrcset(node.attribs.srcset, base);
      }
      if (node.attribs.style) {
        node.attribs.style = rewriteCss(node.attribs.style, base);
      }
    }
    if (node.name === "style") {
      for (const child of node.children || []) {
        if (typeof child.data === "string") child.data = rewriteCss(child.data, base);
      }
    }
    if (node.children) {
      node.children = node.children.filter((child) => child.name !== "base");
      for (const child of node.children) visit(child);
    }
  };
  document.children = document.children.filter((child) => child.name !== "base");
  for (const node of document.children) {
    visit(node);
  }
  return render(document, { decodeEntities: false });
}

async function readTextLimited(body) {
  const reader = body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_HTML_BYTES) {
        await reader.cancel();
        throw new Error("The supported website returned content larger than the 10 MB limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function setUpstreamHeaders(response, res) {
  const connectionHeaders = (response.headers.get("connection") || "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  const blocked = new Set([...STRIPPED_UPSTREAM_HEADERS, ...connectionHeaders]);

  for (const [name, value] of response.headers) {
    if (!blocked.has(name.toLowerCase())) res.setHeader(name, value);
  }
  res.setHeader("cache-control", "no-store");
}

function createOutboundProxyDispatcher(proxyUrl) {
  if (!proxyUrl) return undefined;

  let destination;
  try {
    destination = new URL(proxyUrl);
  } catch {
    throw new Error("OUTBOUND_PROXY_URL must be a valid HTTP(S) proxy URL.");
  }
  if (!["http:", "https:"].includes(destination.protocol) || !destination.hostname) {
    throw new Error("OUTBOUND_PROXY_URL must use HTTP or HTTPS and include a hostname.");
  }
  if (destination.protocol !== "https:" && (destination.username || destination.password)) {
    throw new Error("OUTBOUND_PROXY_URL must use HTTPS when it contains credentials.");
  }

  return new ProxyAgent(destination.href);
}

function errorPage(res, message, status) {
  const escapedMessage = message.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
  const messageJson = JSON.stringify(message).replace(/</g, "\\u003c");
  res
    .status(status)
    .set({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    })
    .send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Proxy notice</title><body style="margin:0;padding:2rem;background:#101326;color:#f3f4ff;font:16px/1.6 system-ui,sans-serif"><main style="max-width:38rem;margin:10vh auto"><h1 style="color:#a99bff">We couldn’t open that page</h1><p>${escapedMessage}</p><p>Try a supported public website, or return to the home screen.</p></main><script>window.parent.postMessage({type:"proxy-error",message:${messageJson}},"*")</script></body></html>`);
}

function createRateLimiter() {
  const clients = new Map();
  return (ip, now = Date.now()) => {
    if (!ip) return false;
    const current = clients.get(ip);
    if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
      if (!current && clients.size >= RATE_LIMIT_MAX_CLIENTS) {
        const oldestIp = clients.keys().next().value;
        if (oldestIp) clients.delete(oldestIp);
      }
      clients.set(ip, { startedAt: now, count: 1 });
      return false;
    }

    current.count += 1;
    return current.count > RATE_LIMIT;
  };
}

function makeProxyHandler(fetchImpl, dispatcher) {
  const isRateLimited = createRateLimiter();
  return async (req, res) => {
    if (req.path !== "/") {
      return errorPage(res, "Use the address bar to open a supported website.", 404);
    }
    if (!["GET", "HEAD", "POST"].includes(req.method)) {
      res.setHeader("allow", "GET, HEAD, POST");
      return errorPage(res, "This proxy only supports GET, HEAD, and limited POST requests.", 405);
    }
    if (isRateLimited(req.ip)) {
      return errorPage(res, "Too many requests. Please wait a minute and try again.", 429);
    }

    const requestUrl = new URL(req.originalUrl, "http://localhost");
    const targetValue = requestUrl.searchParams.get("url") || "";
    if (targetValue.length > 8_192) {
      return errorPage(res, "That website address is too long.", 400);
    }
    const checked = validateDestination(targetValue);
    if (!checked.destination) return errorPage(res, checked.error, 400);
    const destination = checked.destination;

    const headers = new Headers();
    for (const name of ["accept", "accept-language", "content-type"]) {
      const value = req.get(name);
      if (value) headers.set(name, value);
    }

    let body;
    if (req.method === "POST") {
      const contentType = (req.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!SAFE_POST_TYPES.has(contentType)) {
        return errorPage(res, "That form or request type isn’t supported by this proxy.", 415);
      }
      if (!Buffer.isBuffer(req.body) || req.body.length > MAX_POST_BYTES) {
        return errorPage(res, "The submitted data is larger than the 1 MB limit.", 413);
      }
      body = req.body;
    }

    let upstream;
    try {
      upstream = await fetchImpl(destination, {
        method: req.method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        ...(dispatcher ? { dispatcher } : {})
      });
    } catch {
      return errorPage(res, "The supported website could not be reached. Please try again later.", 502);
    }

    console.info(`[proxy] ${destination.host} returned HTTP ${upstream.status}`);
    setUpstreamHeaders(upstream, res);
    if (REDIRECT_STATUSES.has(upstream.status)) {
      const location = upstream.headers.get("location");
      if (!location) {
        res.status(upstream.status).end();
        return;
      }

      let redirectUrl;
      try {
        redirectUrl = new URL(location, destination);
      } catch {
        return errorPage(res, "The website returned an invalid redirect.", 502);
      }
      const redirectCheck = validateDestination(redirectUrl.href);
      if (!redirectCheck.destination) {
        return errorPage(res, "The website redirected to a destination that this proxy does not support.", 502);
      }
      res.setHeader("location", proxyUrl(redirectCheck.destination));
      res.status(upstream.status).end();
      return;
    }

    res.status(upstream.status);
    if (req.method === "HEAD" || !upstream.body) {
      res.end();
      return;
    }

    const contentType = upstream.headers.get("content-type") || "";
    if (contentType.toLowerCase().includes("text/html")) {
      let html;
      try {
        html = await readTextLimited(upstream.body);
      } catch (error) {
        if (error.message.includes("larger than the 10 MB limit")) {
          return errorPage(res, error.message, 502);
        }
        console.error(`[proxy] Failed to read HTML from ${destination.host}:`, error);
        return errorPage(res, "The supported website returned a page that could not be processed.", 502);
      }

      let rewrittenHtml;
      try {
        rewrittenHtml = rewriteHtml(html, destination);
      } catch (error) {
        console.error(`[proxy] Failed to rewrite HTML from ${destination.host}:`, error);
        return errorPage(res, "The supported website returned a page that could not be processed.", 502);
      }
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.removeHeader("content-encoding");
      res.removeHeader("content-length");
      res.end(rewrittenHtml);
      return;
    }

    if (contentType.toLowerCase().includes("text/css")) {
      let css;
      try {
        css = await readTextLimited(upstream.body);
      } catch (error) {
        if (error.message.includes("larger than the 10 MB limit")) {
          return errorPage(res, error.message, 502);
        }
        console.error(`[proxy] Failed to read CSS from ${destination.host}:`, error);
        return errorPage(res, "The supported website returned a stylesheet that could not be processed.", 502);
      }
      res.setHeader("content-type", "text/css; charset=utf-8");
      res.removeHeader("content-encoding");
      res.removeHeader("content-length");
      res.end(rewriteCss(css, destination));
      return;
    }

    try {
      await pipeline(Readable.fromWeb(upstream.body), res);
    } catch {
      if (!res.destroyed) res.destroy();
    }
  };
}

export function createApp({
  fetchImpl = globalThis.fetch,
  outboundProxyUrl = process.env.OUTBOUND_PROXY_URL
} = {}) {
  const dispatcher = createOutboundProxyDispatcher(outboundProxyUrl);
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.raw({
    type: [...SAFE_POST_TYPES],
    limit: MAX_POST_BYTES
  }));
  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });
  app.use("/proxy", makeProxyHandler(fetchImpl, dispatcher));
  app.use(express.static(PUBLIC_DIR, {
    dotfiles: "deny",
    fallthrough: true,
    index: "index.html",
    maxAge: "1h"
  }));
  app.use((_req, res) => {
    res.status(404).type("text/plain").send("Not found");
  });
  app.use((error, _req, res, _next) => {
    if (res.headersSent) {
      res.destroy(error);
      return;
    }
    if (error.type === "entity.too.large") {
      return errorPage(res, "The submitted data is larger than the 1 MB limit.", 413);
    }
    if (error.type === "encoding.unsupported" || error.type === "entity.parse.failed") {
      return errorPage(res, "The submitted data could not be read.", 400);
    }
    return errorPage(res, "The request could not be processed. Please try again.", 500);
  });
  return app;
}

const isMainModule = process.argv[1]
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  const app = createApp();
  app.listen(PORT, "0.0.0.0", () => {
    process.stdout.write(`My Web Proxy listening on 0.0.0.0:${PORT}\n`);
  });
}
