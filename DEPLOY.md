# Deployment

Platform, identity/protection and Tavily/OpenAI research implementation is available; test execution, live deployment and service checks are deferred until credentials are supplied. Do not publish this intermediate phase as the completed migration.

## Projects and layout

Create two Vercel projects connected to this monorepo, both using Node 24 and default `*.vercel.app` domains:

| Project  | Root Directory | Configuration        | Output                          |
| -------- | -------------- | -------------------- | ------------------------------- |
| Frontend | `.`            | `vercel.json`        | Vite `dist/`                    |
| Backend  | `server`       | `server/vercel.json` | `api/handler.ts`, Node Function |

Enable **Include source files outside of the Root Directory in the Build Step** on the backend. Its install command installs from the repository root; shared TypeScript models remain in `src/lib/`. The function explicitly includes that shared directory. Verify the deployment bundle contains it; local typechecking alone does not prove Vercel tracing.

No existing directory needs to move. The backend project has a small package manifest, but dependencies and the lockfile remain at repository root.

## Environment and Neon

Use `.env.example` for the frontend and `server/.env.example` for the backend. Locally copy each to `.env` alongside it. Set corresponding Vercel project variables separately for Development, Preview and Production. Credentials belong only to the backend. `VITE_TURNSTILE_SITE_KEY` is public; no other secret belongs in `VITE_` variables.

Create a fresh Neon database. Use the pooled URL for `DATABASE_URL` and the direct URL for `DATABASE_URL_UNPOOLED`. Apply the reviewed, idempotent platform schema with:

```sh
npm ci
npm run db:migrate
```

The migration uses the direct URL, executes each numbered migration in a transaction, journals applied files, and does not read or migrate SQLite. Application reads/writes use Drizzle and the Neon HTTP driver. Ownership, optimistic versions, submission deduplication and leases are enforced in SQL. The Phase 2 migrations add users, email codes, atomic limits, bot-token replay protection and optional spending reservations. Apply all migrations before starting the backend. Intermediate pre-user sessions are invalidated; this remains a fresh-database deployment.

Set independent random `COOKIE_SECRET` and `CRON_SECRET`, each at least 32 characters. Changing COOKIE_SECRET invalidates existing session ownership. Unsaved trips expire after 24 hours; request-time access checks enforce expiry even before cleanup runs. Saved trips do not expire automatically.

## Pair each deployment

External rewrite destinations in static `vercel.json` are concrete URLs, not environment substitutions. The pairing helper must run **before** Vercel reads configuration, not in its build command.

1. Deploy the backend first from the intended commit. Record its deployment-specific URL (not a moving branch alias).
2. Set the frontend's `BACKEND_URL` to that exact origin in the appropriate environment, and in its local `.env` for pairing.
3. Run `npm run pair:frontend` before deploying the frontend working tree using Vercel CLI. It writes the actual external rewrite into `vercel.json`. Do not commit that deployment-specific edit. The frontend build rejects an unpaired Vercel deployment.
4. Add the exact frontend production/preview origins to the backend's comma-separated `FRONTEND_ORIGINS`. Redeploy the backend when this list changes. Do not allow arbitrary `*.vercel.app` origins.
5. Preview frontend/backend deployments must come from the same commit. Backend self-invocation uses its immutable `VERCEL_URL` when available, otherwise `BACKEND_URL`.

For preview origins, reserve the frontend branch alias in the allowlist before the paired deploy; users should open that alias. Allowing arbitrary immutable preview domains requires a trusted CI update to the backend allowlist and a new backend deployment, followed by re-pairing the frontend. Do not silently reuse the production backend for previews. Use separate Neon branches for preview data.

Until an ordered CI workflow performs these steps, do not enable independent automatic frontend Git deployments: they would use the intentionally invalid checked-in backend placeholder. Keep frontend/backend deployment protection compatible with the proxy. The simplest Hobby setup is an externally reachable backend, protected by application sessions, strict origin checks and secret-authenticated internal endpoints. If retaining Vercel protection, verify proxy access explicitly; `VERCEL_AUTOMATION_BYPASS_SECRET` only solves backend self-invocation, not the static frontend rewrite.

## Jobs and cleanup

`POST /api/internal/advance` accepts only the CRON_SECRET bearer token, processes one bounded job step through `waitUntil`, and self-invokes the next step. Browser requests return promptly. Polling an owned active trip also attempts one step, so refresh/reconnection recovers interrupted chains. Expiring Neon leases fence duplicate workers; provider IDs and ambiguous-start flags are saved. A timed-out provider start is recovered or reported partial, never blindly duplicated.

`waitUntil` is bounded by the function lifetime; it is not a durable scheduler. If chaining fails while no browser is polling, a job may wait until the next request. No claim of unattended guaranteed progress is made. The function is configured for 120 seconds, provider requests are capped at 20 seconds, and leases last 110 seconds. Neon requests have a seven-second timeout. Each invocation performs one search, one small extraction batch, one model/tool action, or final validation, then persists before continuing. The 120-second budget includes database work and recovery overhead; browser responses do not wait for that work.

The daily cron calls `/api/internal/cleanup` at 03:00 UTC using Vercel's CRON_SECRET authorization. It removes expired unsaved trips and related jobs, deduplication keys and leases, expired sessions, stale email codes, expired bot grants, old rate/spending counters and caches. Request-time checks enforce expiry before cleanup runs. It never advances jobs. Hobby cron has daily frequency and imprecise timing.

## Users, email and bot protection

First visit creates a random UUID user bound to the keyed hash of an HttpOnly cookie. No name, email or reusable preferences are saved until the traveler opts in. Travel inputs still belong to the transient trip for research. Explicit saved-profile changes require the current profile version. Saved trips use the UUID owner, rather than the cookie hash.

Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `EMAIL_FROM`. Port 465 uses immediate TLS; other ports require STARTTLS. SMTP work runs after the response through `waitUntil`. Codes expire after 10 minutes, are hashed at rest, permit five attempts and belong to the requesting session. Sending requests have both user/session and address limits. Verification rotates the cookie and attaches the saved profile; generation counts are carried across identities to prevent quota resets. Current-browser trips are not silently merged when switching to another saved profile.

Linking a new email also requires a code: saving an unverified address cannot claim someone else's profile. Existing and unknown recovery requests return the same status, message and challenge shape. Unknown-address recovery sends no email. SMTP failures never reveal whether an address has a profile. Without a verified sender domain, providers may reject the From address, enforce sending limits, or route mail to spam; SMTP credentials alone do not establish sender deliverability. Configure a verified sender and its provider-prescribed DNS records before public launch.

Create a Cloudflare Turnstile widget allowing the actual frontend production and preview hostnames. Put the public site key in the frontend and the matching secret in the backend. Generation and paid research retries require a server-verified token with the expected hostname and `generate` action. Siteverify has a seven-second timeout. Its tokens expire after five minutes; an additional unique token-hash record prevents cross-request replay, including within Cloudflare's eventual-consistency window. No development bypass is enabled.

New generation is limited to **two per user per rolling 24 hours**, additionally keyed by verified email when present. Limits use SQL row locks and atomic inserts across all relevant identities; repeating the same accepted request key does not consume another generation. Replanning is 20/hour, paid research retry 4/hour, profile interpretation 10/hour, profile saves 10/minute, email requests 5/hour per session/address, email confirmation 10/10 minutes, reads 180/minute. Responses use HTTP 429, `Retry-After` and the existing safe error envelope.

`CLIENT_IP_FORWARDING_VERIFIED` defaults to false. Only enable it after a deployed check proves `x-vercel-forwarded-for` contains the traveler IP across both projects. Then `GENERATION_IP_LIMIT_24H` enables a looser backstop, default 30/day, to accommodate shared networks. Never substitute the proxy socket address or arbitrary client-supplied forwarding headers.

`PROVIDER_KILL_SWITCH=true` stops research and returns a labeled partial plan. Optional `PROVIDER_SPEND_CAP_USD` and `PROVIDER_RUN_SPEND_CAP_USD` reserve configured request-cost upper bounds against a rolling 24-hour global budget and per-run budget. Empty caps are off. When enabled, set the relevant `PROVIDER_SEARCH_RESERVE_USD`, `PROVIDER_EXTRACT_RESERVE_USD` and `PROVIDER_MODEL_MAIN_RESERVE_USD`; unknown bounds stop research before a new paid request. Reservations are conservative application budgets, not invoices, and remain charged on ambiguous failures. Configure bounds for actual Tavily/OpenAI and approved Apify/vision operations; provider-side billing controls remain authoritative.

Delete-my-data removes profile, email, preferences, trips, jobs, provider IDs, deduplication records and all associated sessions/codes/bot grants. In-flight requests cannot recreate private rows after deletion; already submitted synchronous provider work may still finish. Pseudonymous anti-abuse counters and de-identified spend totals use a 24-hour enforcement window and are removed by the next daily cleanup (up to 48 hours in storage). `/terms` and `/privacy` are explicitly labeled drafts requiring operator details and legal review before launch.

Implementation references: [Turnstile server verification](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), [Turnstile explicit rendering](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/), [Nodemailer SMTP](https://nodemailer.com/smtp).

## Verification before launch

- Run typecheck, build and deterministic tests. Run metered provider checks only after explicitly enabling them.
- Apply migrations to a fresh preview database; verify ownership, stale edits, concurrent job claims, expiry and cancellation against Neon.
- Verify shared files are bundled and Node 24 is selected.
- Through the frontend, verify `/api/status`, host-only HttpOnly/Secure cookies, subsequent cookie forwarding, no-store responses, rejection of foreign origins and job reconnection after refresh.
- Verify real client-IP forwarding across both projects. Until proven, limits must use user/email identities rather than the backend proxy IP.
- Verify external rewrite errors, preview protection, correct preview pairing and secret-authenticated cleanup/self-invocation.
- Run the deferred validation stage and complete legal review before public launch.

Logs use Vercel logs only. Never log environment values, cookies, email addresses, provider response bodies or authenticated URLs.

## Current platform constraints

Hobby is for personal or non-commercial use under [Vercel Terms §4](https://vercel.com/legal/terms). Fluid Compute Hobby permits up to 300 seconds, but the app deliberately configures shorter functions; external rewrites time out after 120 seconds. No request uses long-lived streaming. Daily cron is cleanup-only.

References: [monorepo roots](https://vercel.com/docs/monorepos/monorepo-faq), [rewrites](https://vercel.com/docs/routing/rewrites), [function limits](https://vercel.com/docs/functions/limitations), [waitUntil](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package), [request headers](https://vercel.com/docs/headers/request-headers), [cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing), [deployment protection](https://vercel.com/docs/deployment-protection), [Neon driver](https://neon.com/docs/serverless/serverless-driver).

See [provider contracts and bounded research](docs/providers.md) for Phase 3 limits, grounding, usage logging and metered checks. Test execution and live checks remain deferred.

For all service/account/env steps, use [SETUP.md](SETUP.md). The approved organization-only actors and source registry are implemented; social runtime checks and deployed validation remain pending.
