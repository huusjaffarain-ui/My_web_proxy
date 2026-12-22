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

const MAX_POST_BYTES = 1024 * 1024;
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;
const requestCounts = new Map();
const FORWARDED_REQUEST_HEADERS = ["accept", "accept-language", "content-type"];
const SAFE_POST_TYPES = new Set([
  "application/json",
  "application/x-www-form-urlencoded",
  "multipart/form-data",
  "text/plain"
]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function validateDestination(value) {
  let destination;
  try {
    destination = new URL(value);
  } catch {
    return { error: "Enter a valid website address." };
  }

  if (
    destination.protocol !== "https:" ||
    destination.username ||
    destination.password ||
    (destination.port && destination.port !== "443") ||
    !ALLOWED_HOSTS.has(destination.hostname.toLowerCase())
  ) {
    return { error: "This address is not on the supported public-site allowlist." };
  }

  return { destination };
}

function rateLimited(request, now = Date.now()) {
  const clientIp = request.headers.get("cf-connecting-ip");
  if (!clientIp) return false;

  const current = requestCounts.get(clientIp);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
    requestCounts.set(clientIp, { startedAt: now, count: 1 });
    if (requestCounts.size > 2_000) {
      for (const [ip, entry] of requestCounts) {
        if (now - entry.startedAt >= RATE_WINDOW_MS) requestCounts.delete(ip);
      }
    }
    return false;
  }

  current.count += 1;
  return current.count > RATE_LIMIT;
}

function errorPage(message, status) {
  const safeMessage = message.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Proxy notice</title><body style="margin:0;padding:2rem;background:#101326;color:#f3f4ff;font:16px/1.6 system-ui,sans-serif"><main style="max-width:38rem;margin:10vh auto"><h1 style="color:#a99bff">We couldn’t open that page</h1><p>${safeMessage}</p><p>Try a supported public website, or return to the home screen.</p></main><script>window.parent.postMessage({type:"proxy-error",message:${JSON.stringify(message)}},"*")</script></body></html>`,
    {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff"
      }
    }
  );
}

function makeProxyUrl(destination, origin) {
  return `${origin}/proxy?url=${encodeURIComponent(destination.href)}`;
}

function rewriteResource(value, base, origin) {
  if (!value || value.startsWith("#") || value.startsWith("data:") || value.startsWith("javascript:")) {
    return value;
  }

  let destination;
  try {
    destination = new URL(value, base);
  } catch {
    return value;
  }

  if (!validateDestination(destination.href).destination) return value;
  return makeProxyUrl(destination, origin);
}

function sanitizeResponseHeaders(response) {
  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  headers.delete("set-cookie2");
  headers.set("cache-control", "no-store");
  return headers;
}

async function handleProxy(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "POST") {
    return errorPage("This proxy only supports GET, HEAD, and limited POST requests.", 405);
  }
  if (rateLimited(request)) {
    return errorPage("Too many requests. Please wait a minute and try again.", 429);
  }

  const incomingUrl = new URL(request.url);
  const checked = validateDestination(incomingUrl.searchParams.get("url") || "");
  if (!checked.destination) return errorPage(checked.error, 400);
  const destination = checked.destination;

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  let body;
  if (request.method === "POST") {
    const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!SAFE_POST_TYPES.has(contentType)) {
      return errorPage("That form or request type isn’t supported by this proxy.", 415);
    }
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > MAX_POST_BYTES) {
      return errorPage("The submitted data is larger than the 1 MB limit.", 413);
    }
    body = await request.arrayBuffer();
    if (body.byteLength > MAX_POST_BYTES) {
      return errorPage("The submitted data is larger than the 1 MB limit.", 413);
    }
  }

  let upstream;
  try {
    upstream = await fetch(destination, {
      method: request.method,
      headers,
      body,
      redirect: "manual"
    });
  } catch {
    return errorPage("The supported website could not be reached. Please try again later.", 502);
  }

  const responseHeaders = sanitizeResponseHeaders(upstream);
  if (REDIRECT_STATUSES.has(upstream.status)) {
    const location = upstream.headers.get("location");
    if (!location) return new Response(null, { status: upstream.status, headers: responseHeaders });

    const redirectCheck = validateDestination(new URL(location, destination).href);
    if (!redirectCheck.destination) {
      return errorPage("The website redirected to a destination that this proxy does not support.", 502);
    }
    responseHeaders.set("location", makeProxyUrl(redirectCheck.destination, incomingUrl.origin));
    return new Response(null, { status: upstream.status, headers: responseHeaders });
  }

  const contentType = upstream.headers.get("content-type") || "";
  let responseBody = upstream.body;
  if (contentType.toLowerCase().includes("text/html") && responseBody) {
    responseHeaders.delete("content-length");
    responseBody = new HTMLRewriter()
      .on("[href]", new AttributeRewriter("href", destination, incomingUrl.origin))
      .on("[src]", new AttributeRewriter("src", destination, incomingUrl.origin))
      .on("[action]", new AttributeRewriter("action", destination, incomingUrl.origin))
      .on("[poster]", new AttributeRewriter("poster", destination, incomingUrl.origin))
      .transform(upstream).body;
  }

  return new Response(responseBody, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders
  });
}

class AttributeRewriter {
  constructor(attribute, base, origin) {
    this.attribute = attribute;
    this.base = base;
    this.origin = origin;
  }

  element(element) {
    const value = element.getAttribute(this.attribute);
    if (value) element.setAttribute(this.attribute, rewriteResource(value, this.base, this.origin));
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/proxy") return handleProxy(request, env);
    if (url.pathname.startsWith("/proxy/")) {
      return errorPage("Use the address bar to open a supported website.", 404);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" }
      });
    }
    return env.ASSETS.fetch(request);
  }
};
