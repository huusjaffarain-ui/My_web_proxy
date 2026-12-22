# My Web Proxy

A browser-style, mobile-friendly portal for selected public websites, served by a Node.js/Express app. It uses a strict hostname allowlist; it is not an unrestricted proxy, anonymity service, or a way to bypass site protections.

## Features

- Dark, responsive interface with address bar, navigation controls, loading feedback, and shortcuts for YouTube, Google Search, Reddit, Instagram, TikTok, and X.
- Express serves the existing frontend from `public/` and exposes `/health` for service health checks.
- HTTPS-only proxying for explicit public hostnames, with redirect validation, basic HTML URL rewriting, bounded POST bodies, and in-memory rate limiting.

## Run locally

Requirements: Node.js 20.18 or later.

```sh
npm install
npm test
npm start
```

Open `http://localhost:3000`. To choose another port, set `PORT` before starting. `npm run dev` starts the app with Node's watch mode.

## Deploy on Render

1. Create a Render **Web Service** connected to this repository.
2. Set the build command to `npm install`.
3. Set the start command to `npm start`.
4. Set the health-check path to `/health`.

The app listens on `0.0.0.0` and uses Render's `PORT` environment variable (falling back to port `3000`). No extra environment variables or Cloudflare credentials are needed.

## Cloudflare backup files

The original `wrangler.jsonc` and `src/index.js` are retained as a Cloudflare configuration/source backup. They are not used by the Render start command. Wrangler was removed from the Render application's package dependencies.

## Security considerations

- Destinations must use HTTPS and an exact hostname in the source-code allowlist. Redirect destinations are checked against the same list. IP literals, localhost, private-network names, URL credentials, and nonstandard ports are rejected.
- Only GET, HEAD, and limited POST requests are supported. POST bodies are capped at 1 MB and restricted to common content types.
- Browser cookies, authorization headers, and referrers are not forwarded, and upstream `Set-Cookie` headers are removed. Authentication and account-specific features generally will not work.
- The proxy removes upstream frame and cross-origin policy headers so pages can render in its iframe. This does not bypass site access controls; a destination may still block proxy traffic or fail to render.
- The in-memory limit is 60 requests per minute per client IP per Node process. It is best effort and resets on restart; configure a Render-compatible edge/WAF rate limit for production. The application does not log client IPs or proxy URLs.
- Express trusts one reverse proxy hop to determine the client IP. Keep this setting aligned with the hosting proxy topology; do not expose the app behind an arbitrary proxy chain.
- Do not use this service to evade authentication, DRM, CAPTCHA, anti-bot controls, geographic restrictions, or a website’s terms. Restrict deployment access if it should be private.

## Known compatibility limitations

This project does not guarantee that any listed website will work reliably. Site layouts, domains, and protections change over time.

- Authentication, cookies, account sessions, and some POST workflows are intentionally unsupported.
- Streaming video, DRM-protected media, adaptive playback, and large media assets may not work.
- Cross-origin requests, complex JavaScript navigation, WebSockets, service workers, and resources on unlisted CDN hosts may fail.
- Anti-bot systems, CAPTCHA, JavaScript requirements, and other site protections remain active and can block access or leave an embedded page blank. The UI displays a compatibility note for these cases.
- HTML rewriting covers common `href`, `src`, `action`, and `poster` attributes only; it does not rewrite arbitrary script-generated URLs or every CSS/JavaScript reference.
- HTML pages larger than 10 MB are rejected, and rate limiting is process-local.

## Checks

```sh
npm run check
npm test
```
