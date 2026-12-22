# My Web Proxy

A browser-style, mobile-friendly portal for selected public websites, served by a Cloudflare Worker. It uses a strict hostname allowlist; it is not an unrestricted proxy, anonymity service, or a way to bypass site protections.

## Features

- Dark, responsive interface with address bar, navigation controls, loading feedback, and shortcuts.
- Cloudflare Worker Fetch API backend with HTTPS-only destinations, limited redirects, and basic URL rewriting for HTML attributes.
- Static files served through the Worker Assets binding, so Wrangler has an explicit entry point and static-file directory.
- Allowlisted destinations: YouTube, Google Search, Reddit, Instagram, TikTok, and X/Twitter, plus a small number of explicitly listed asset hostnames.

## Requirements

- Node.js 20.0.0 or later
- A Cloudflare account for deployment

## Install and run locally

```sh
npm install
npm test
npx wrangler dev
```

Open the local URL printed by Wrangler. The Worker expects the Cloudflare `ASSETS` binding configured in `wrangler.jsonc`; Wrangler provides it during local development.

## GitHub Codespaces

1. Open this repository in a Codespace.
2. In the integrated terminal, run `npm install`.
3. Run `npm test` and `npx wrangler dev`.
4. Open the forwarded port URL from the Codespaces Ports panel.

## Deploy to Cloudflare Workers

1. Authenticate once with `npx wrangler login` (or configure a Cloudflare API token in your deployment environment).
2. Run `npm install`.
3. Run `npx wrangler deploy`.

`wrangler.jsonc` sets `main` to `src/index.js` and configures `public/` as static assets bound as `ASSETS`. This directly addresses Wrangler's “Could not detect a directory containing static files” error: the assets directory is explicitly configured.

## Security considerations

- Destination URLs must use HTTPS and an exact hostname in the source-code allowlist. Redirect destinations are checked against the same list. IP literals, localhost, private-network names, credentials in URLs, and nonstandard ports are not accepted.
- Only GET, HEAD, and limited POST requests are supported. POST bodies are capped at 1 MB and restricted to common content types.
- The Worker does not forward browser cookies, authorization headers, or referrers, and removes upstream `Set-Cookie` headers. This avoids passing credentials between proxied sites, but means sign-in and account-specific features generally do not work.
- Upstream security headers—including CSP and frame restrictions—are preserved. The Worker does not remove or weaken them. A site may therefore refuse to render in the embedded view.
- The in-memory per-IP limiter allows up to 60 requests per minute per Worker isolate. This is best-effort, not a global quota; configure Cloudflare WAF/rate-limiting rules for production enforcement. IPs are held only transiently in isolate memory and are not logged by this application.
- Do not use this service to evade authentication, DRM, CAPTCHA, anti-bot controls, geographic restrictions, or a website’s terms. Restrict deployment access if it should be private.

## Known compatibility limitations

This project does not guarantee that any listed website will work reliably. Site layouts, domains, and protections change over time.

- Authentication, cookies, account sessions, and some POST workflows are intentionally unsupported.
- Streaming video, DRM-protected media, adaptive playback, and large media assets may not work.
- Cross-origin requests, complex JavaScript navigation, WebSockets, service workers, and resources on unlisted CDN hosts may fail.
- CSP, `X-Frame-Options`, anti-bot systems, CAPTCHA, and other site protections remain active and can block access or embedded rendering.
- The HTML URL rewriting is deliberately limited; it does not rewrite arbitrary script-generated URLs or every CSS/JavaScript resource reference.
- Rate limiting is best effort unless Cloudflare edge rules are configured.

## Checks

```sh
npm run check
npm test
npx wrangler deploy --dry-run
```
