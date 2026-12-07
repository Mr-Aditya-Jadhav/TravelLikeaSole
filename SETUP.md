# Complete setup guide

The source is prepared for two Vercel projects. **Do not run runtime tests, metered checks or publish publicly yet.** Configure the services first, then perform the deferred validation stage. A build does not verify credentials, SQL migrations or deployment behavior.

## 1. Install locally and create env files

Use Node.js 24. From repository root:

```powershell
npm ci
Copy-Item .env.example .env
Copy-Item server/.env.example server/.env
```

If those files already exist, edit them instead of overwriting values. Both real env files are ignored by Git. Do not put keys in chat, source code, screenshots or browser storage.

- Frontend env file: `.env`.
- Backend env file: `server/.env`.
- Frontend public variable: `VITE_TURNSTILE_SITE_KEY` only.
- Frontend `BACKEND_URL` is a public deployment origin used by the pairing script; it is not a provider credential.

## 2. Create a fresh Neon database

Create a Neon project/database in your chosen region. No existing local database is imported. In Neon's connection dialog, obtain both connection strings for the same database/role:

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@HOST-pooler/DB?sslmode=require
DATABASE_URL_UNPOOLED=postgresql://USER:PASSWORD@HOST/DB?sslmode=require
```

Use the pooled connection for the app and the direct connection for migrations. Preserve any connection parameters Neon supplies. For previews, use a separate Neon branch/database and its matching pair of URLs.

After the env is configured, initialize the database:

```powershell
npm run db:migrate
```

This is setup, not a test. It applies numbered migrations transactionally and records them in `sole_migrations`. Do not start the app until every migration succeeds. Do not manually copy table definitions or edit already-applied migration files.

## 3. Configure OpenAI

Create a project API key in the OpenAI API dashboard, enable billing/limits as appropriate, and set:

```dotenv
OPENAI_API_KEY=YOUR_PROJECT_KEY
OPENAI_MODEL_FAST=YOUR_SUPPORTED_FAST_MODEL
OPENAI_MODEL_MAIN=YOUR_SUPPORTED_MAIN_MODEL
```

Both models must support Responses, function calling and strict structured outputs. The fast model must also support image inputs for the social vision path. Choose actual model identifiers available to your project; the app does not silently substitute one. Token/output budgets are enforced in code. Configure provider billing controls separately from application budget estimates.

## 4. Configure Tavily

Create a Tavily account/API key in its dashboard:

```dotenv
TAVILY_API_KEY=YOUR_TAVILY_KEY
```

The application uses Search and Extract, with no generated Search answer. News requests use an explicit recency window. Ensure both API capabilities are available to the account. Source failures become partial results, not fake venue data.

## 5. Configure the approved Apify actors

Create an account and generate a token at [Apify Console → Settings → Integrations](https://console.apify.com/settings/integrations). Set:

```dotenv
APIFY_TOKEN=YOUR_APIFY_TOKEN
APIFY_INSTAGRAM_ACTOR=apify/instagram-scraper
APIFY_FACEBOOK_ACTOR=apify/facebook-posts-scraper
APIFY_MAX_RUN_USD=0.25
SOCIAL_CACHE_REV=1
```

These are the actors and organization-only scope approved for this project. No monthly paid Apify subscription is required by the code; runs consume the account's available credits and use its current tier pricing. Check the live pricing pages before enabling them.

`server/social-sources.ts` is the organization registry. The included Kyoto sources were linked by the official Kyoto tourism website: `visit_kyoto` on Instagram and `kyokanko` on Facebook. Each new entry must include a non-social official verification URL. Never add personal handles, arbitrary user inputs or broad hashtag/location feeds. Only use organization-owned page inputs; hashtag/location matching remains within that scope.

The input builder lives in `server/providers/apify.ts` and normalizers in `server/social.ts`. IDs alone are not interchangeable: when changing an actor, review maintenance, charges, input and output schemas, and update both files. The installed client uses `runTimeoutSecs` for the actor duration and `timeoutSecs` for the short API request.

Runs start asynchronously and persist their IDs. Results are cached 12 hours per place. At most 15 images per place are interpreted; only the first three carousel images are eligible. Reels/videos and non-matching account results are discarded. Captions/alt text are interpreted before downloading an image. Image bytes are fetched transiently by the backend and never stored in the app database.

Raw datasets/key-value stores/queues are deleted after normalization. Apify may retain run logs or backups under its own policies. Inspect the Console if a cleanup gap is reported. An ambiguous start is not automatically duplicated; inspect recent account runs before manually retrying.

At approval-time Free-tier rates, 15 Instagram results plus 15 date-filtered Facebook posts were roughly **$0.15 per refresh**, before OpenAI. This is an estimate, not a bill or a guarantee. Discarded posts can still be charged. See [Instagram pricing](https://apify.com/apify/instagram-scraper/pricing) and [Facebook pricing](https://apify.com/apify/facebook-posts-scraper/pricing). Public access does not establish permission under Meta's terms; review this before public use.

To check one place **later**, run the app with configured services, build one Kyoto trip, inspect the recorded Apify run IDs and the Know Before You Go panel, and confirm raw-storage cleanup in Apify Console. This is a metered live check and remains deferred now.

## 6. Configure email

Use an SMTP provider that permits your From address:

```dotenv
SMTP_HOST=YOUR_SMTP_HOST
SMTP_PORT=587
SMTP_USER=YOUR_SMTP_USERNAME
SMTP_PASS=YOUR_SMTP_PASSWORD_OR_APP_CREDENTIAL
EMAIL_FROM=Your approved sender address
```

Port 465 uses immediate TLS; other ports require STARTTLS. No password is requested from travelers. Code delivery happens after the HTTP response. Codes expire after 10 minutes, are hashed at rest, and allow five attempts. Linking a new email also requires verification.

A working SMTP login alone does not establish sender deliverability. Without a verified sender/domain, messages can be rejected, limited or sent to spam. Follow the provider's sender verification and DNS instructions. No custom frontend domain is required for the application, but a verified sending domain may be necessary for reliable email.

## 7. Configure Turnstile

Create a Cloudflare Turnstile widget for the exact frontend hostnames you will use. Include local development and stable preview hostnames as needed; do not allow arbitrary deployments from other projects.

Frontend `.env`:

```dotenv
VITE_TURNSTILE_SITE_KEY=YOUR_PUBLIC_SITE_KEY
```

Backend `server/.env`:

```dotenv
TURNSTILE_SECRET_KEY=YOUR_MATCHING_SECRET_KEY
```

The server validates hostname, action and token result, then applies its own token-replay guard. There is no production bypass. Missing keys block generation with an explicit message. For the later automated validation stage, use a separate non-production configuration and label any provider test keys as fixtures; never present them as live bot verification.

## 8. Generate session/internal secrets

Generate two independent random strings, each at least 32 characters, using a password manager or a local cryptographic generator. Put them only in the backend env:

```dotenv
COOKIE_SECRET=YOUR_RANDOM_SESSION_HASH_SECRET
CRON_SECRET=YOUR_DIFFERENT_RANDOM_INTERNAL_SECRET
```

Changing COOKIE_SECRET invalidates browser ownership/recovery hashes. Keep it stable for an environment and different between production and previews. CRON_SECRET protects cleanup and self-invocation; do not expose it to the frontend.

## 9. Start local development

For local mutation-origin checks, the development server accepts its own HTTP origin. Optionally set:

```dotenv
FRONTEND_ORIGINS=http://127.0.0.1:5173
BACKEND_URL=
```

Start from repository root:

```powershell
npm run dev
```

Use `http://127.0.0.1:5173/` consistently. A blank local BACKEND_URL disables remote self-invocation; the open planner's polling advances jobs. Local and deployed sessions are separate.

## 10. Create two Vercel projects

Connect the same repository twice, with Node 24:

| Project  | Root Directory | Configuration                                 |
| -------- | -------------- | --------------------------------------------- |
| Frontend | `.`            | root `vercel.json`, Vite static `dist/`       |
| Backend  | `server`       | `server/vercel.json`, routed `api/handler.ts` |

On the backend, enable **Include source files outside of the Root Directory in the Build Step**. It installs dependencies from repository root and imports the shared `src/lib/` files. Do not move or duplicate those models.

Copy frontend variables only to the frontend project, and backend variables only to the backend. Configure Development, Preview and Production independently. Use the default `*.vercel.app` domains.

Create the projects to learn their stable domain names, configure the exact frontend production/preview origins in backend `FRONTEND_ORIGINS`, then deploy the backend. In production, mutations from an unlisted origin are rejected.

## 11. Pair frontend and backend before deployment

The checked-in frontend rewrite deliberately points to an invalid placeholder. Static `vercel.json` does not interpolate BACKEND_URL, so pairing must occur **before Vercel reads the configuration**.

1. Deploy the backend first from the intended commit, using its configured Root Directory. Record the exact deployment URL, especially for previews.
2. Set frontend `BACKEND_URL` to that backend origin, both in local `.env` for pairing and in the corresponding frontend Vercel environment.
3. From repository root run `npm run pair:frontend`. This changes the public rewrite destination in `vercel.json`.
4. Link the root working tree to the existing frontend Vercel project using the Vercel CLI, then deploy that prepared tree. Use a preview deployment first. Do not commit the generated deployment-specific rewrite.
5. Verify both deployments show the intended commit. Use a stable frontend preview alias already allowlisted on the backend. Never silently connect a preview to production data.

Until an ordered CI process performs these steps, keep independent automatic frontend Git deployments disabled; they would use the placeholder or an incorrectly paired backend. See DEPLOY.md for pairing/protection caveats. Backend self-invocation uses its own immutable VERCEL_URL automatically when available.

If backend deployment protection blocks the proxy, configure that access explicitly or use the application-protected externally reachable backend. `VERCEL_AUTOMATION_BYPASS_SECRET` can enable backend self-invocation, but it does not automatically authorize the static frontend rewrite. Do not expose this secret in frontend code.

## 12. Optional spend/IP controls

```dotenv
PROVIDER_KILL_SWITCH=false
PROVIDER_SPEND_CAP_USD=
PROVIDER_RUN_SPEND_CAP_USD=
PROVIDER_SEARCH_RESERVE_USD=
PROVIDER_EXTRACT_RESERVE_USD=
PROVIDER_MODEL_FAST_RESERVE_USD=
PROVIDER_MODEL_MAIN_RESERVE_USD=
PROVIDER_APIFY_RESERVE_USD=
CLIENT_IP_FORWARDING_VERIFIED=false
GENERATION_IP_LIMIT_24H=
```

Empty spend caps are off. If enabled, set conservative request-cost bounds for every operation you enable; unknown bounds stop paid work and return partial results. These reservations are application guards, not invoices. The actor charge cap is separate. The kill switch stops new provider work.

Do not enable the IP flag until the later deployed check proves the real traveler IP survives the two-project proxy. Until then, limits use user/email identities. The optional IP default is deliberately looser for shared networks.

## 13. Validation and public-launch gate — later

Runtime tests and metered checks remain deferred. After configuration, separately validate fresh migrations, fixtures, quotas, stale edits, locks/commitments, email codes/deletion, bot checks, Kyoto journeys, social cleanup, keyboard/mobile/dark layouts, deployment bundles, proxy cookies, preview pairing, IP forwarding and cron/self-invocation. See `docs/validation.md` for the checklist and metered commands.

Hobby cron is daily cleanup only; it never advances jobs. waitUntil is not durable execution by itself. If self-invocation fails and no client is polling, work can wait for a later request. Hobby is limited to personal/non-commercial use under Vercel's terms.

Complete the operator/contact details and legal review for `/terms` and `/privacy` before public launch. Review source/platform permissions, email deliverability, provider billing limits and retention policies. No working credentials are included in this repository.
