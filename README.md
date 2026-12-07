# TravelLikeASole

**Find your current. Travel your way.**

A selection-first travel planner with a React/Vite frontend, a Vercel Functions backend, Drizzle/Neon storage, Tavily source research, OpenAI interpretation/research/vision and approved Apify organization-only discovery.

Start with [SETUP.md](SETUP.md), then [DEPLOY.md](DEPLOY.md). The product contract is [PRD v1.1](TravelLikeaSole.md).

## Development status

Implementation and configuration are being completed before runtime validation. Tests, paid provider checks, migrations against a real Neon database and deployed Vercel checks are **deferred by request**. A successful build is not a claim of live research quality or a verified deployment. See [validation status](docs/validation.md).

Kyoto is the only launch destination. Other destinations remain best effort and are labeled untested. All itineraries remain proposed plans with visible gaps, not reservations or availability guarantees.

## Local development

Use Node 24 and install from repository root. Copy the two example env files to the corresponding local files and configure the services as described in SETUP.md. No database starts automatically and there is no local database fallback.

```sh
npm ci
npm run db:migrate
npm run dev
```

The planner is at `http://127.0.0.1:5173/`, the product explanation at `/about`, and the legal-review drafts at `/terms` and `/privacy`. Keep the same hostname to preserve the browser cookie. Add the local frontend hostname to your bot-check configuration.

`npm run build` performs frontend/backend typechecks and the Vite production build. `npx tsc -p tsconfig.tests.json` compiles fixture code without executing tests. Do not run runtime or metered checks until configuration is ready and the validation stage is authorized.

## Product behavior

- Three screens: trip details, travel style, review. Dates, party/rooms, arrival/departure times and fixed commitments remain editable.
- Explicit comfort, diet and exclusion requirements are checked deterministically. Missing suitability does not become a confirmed match.
- Sources include retrieval timestamps and field-level supporting excerpts. Unknown prices remain unknown; incomparable currencies and units are not silently normalized.
- Source-grounded alternatives, locks, scoped swaps, quieter days and version checks protect a plan during edits.
- Stays are sourced leads labeled **Search availability**. Booking and payment stay with providers.
- Know Before You Go merges recent news, advisories and public organization discoveries. Social post dates are separate from event dates. Social material is **discovered, not verified** unless a matching non-social source corroborates it.
- Profile saving is opt-in. An optional email is linked/retrieved with an expiring code. There are no passwords or account setup. Delete-my-data removes the private profile and trips.
- New generation is capped at two per user per rolling 24 hours, also keyed by verified email when present. Bot checks and separate lighter limits protect paid work.
- Research steps persist in Neon and reconnect after refresh. Provider failures, limits and unknown facts yield labeled partial results.
- The Ocean editorial visual system is light-first with a dark option. Keyboard focus, selected-state labels and reduced motion are supported.

## Apify setup

1. Create an Apify token in [Console → Settings → Integrations](https://console.apify.com/settings/integrations). Put it in `server/.env` as `APIFY_TOKEN`, and in backend Vercel env settings for each environment.
2. The approved actors are `apify/instagram-scraper` and `apify/facebook-posts-scraper`. Their IDs live in `APIFY_INSTAGRAM_ACTOR` and `APIFY_FACEBOOK_ACTOR`.
3. Vetted organization sources live in `server/social-sources.ts`, with an official non-social verification link. The Kyoto tourism Instagram and domestic official Facebook pages are seeded. Do not add personal accounts or arbitrary submitted handles.
4. Inputs are built in `server/providers/apify.ts`: posts only, one vetted page per run, 15 results, a 30-day recency filter, no video transcript or login credentials. Hashtag/location matching remains within vetted organization content; broad feeds are excluded by the approved scope.
5. To swap an actor, verify its maintenance, pricing, input and output schemas first; update the env ID **and** the input builder/normalizer. An ID substitution alone does not make different schemas compatible.
6. To check one place later, configure credentials, start a Kyoto trip and inspect the social step and Apify run IDs in the Console. This is metered. Keep runtime/live checks deferred until the validation stage.

The app processes at most 15 images per place refresh, at most the first three images of a carousel, and caches results for 12 hours. Caption/alt extraction runs first; a complete answer avoids the image call. Images are fetched by the backend and sent as bytes to the fast model; binaries are not stored. Raw actor datasets are deleted after normalization. Failed cleanup is reported for Console review.

As checked during actor approval, Free-tier rates were $2.70/1,000 Instagram results and $5/1,000 Facebook posts, plus $0.001 per Facebook start and $2/1,000 posts for its date filter. Fifteen results from each platform are roughly $0.15 with that filter, before OpenAI. These are estimates; discarded results may still be charged. Check the [Instagram pricing](https://apify.com/apify/instagram-scraper/pricing) and [Facebook pricing](https://apify.com/apify/facebook-posts-scraper/pricing) before enabling runs. Each actor start has an application-configured charge bound.

Public access does not establish permission to scrape or reuse content. Platform terms, privacy obligations and provider retention need legal review. The product does not scrape private accounts, request login cookies, identify people, or treat social posts as verified operational facts.

## Repository map

| Path                                                 | Responsibility                                                                               |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `src/`                                               | App shell, selections, itinerary, profile retrieval, source panels and central design tokens |
| `server/api.ts`, `server/api/handler.ts`             | HTTP contracts and the routed Vercel function                                                |
| `server/store.ts`, `server/db/`                      | Neon/Drizzle repositories, atomic ownership/version writes and migrations                    |
| `server/jobs.ts`, `server/dispatch.ts`               | Durable steps, leases, self-invocation and polling recovery                                  |
| `server/providers/`, `server/agent.ts`               | Tavily, OpenAI and Apify adapters plus bounded research tools                                |
| `server/planning.ts`, `ranking.ts`, `constraints.ts` | Deterministic constraints, ranking, scheduling and commitments                               |
| `server/social*.ts`, `know-before.ts`                | Organization-only ingestion, vision, caching and corroboration                               |
| `docs/`                                              | Provider contracts, ranking notes, validation record and design samples                      |
| `public/`                                            | Local inspiration photography, mascot artwork and legal drafts                               |
| `scripts/`                                           | Deployment pairing helpers                                                                   |

Secrets belong only in env files or the matching backend deployment env settings. Never commit them or put them in client storage. The only secret-like value permitted in a `VITE_` variable is the public Turnstile site key.
