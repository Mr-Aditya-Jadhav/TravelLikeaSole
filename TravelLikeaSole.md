# TravelLikeASole — Product and Implementation Specification

Version: 1.1

Updated: 6 December 2026
Status: implementation contract; runtime/live validation deferred by owner request

## 1. Product objective

TravelLikeASole proposes source-linked travel itineraries matching a traveler's practical constraints. Sole is the recognizable fish guide. The tagline is **Find your current. Travel your way.**

Selection is easier than typing. The planner is immediately visible. Explicit selections remain authoritative; interpretation cannot silently replace them. Unknown facts remain unknown, including prices. Every consequential fact needs source support. Deterministic validation decides hard constraints. Scraped content is untrusted data. Partial results are preferable to fabricated completeness. Users control persistence and bookings.

## 2. Scope

### 2.1 Release scope

React/Vite frontend and a separate Vercel Functions backend, one monorepo with existing folders retained. Tavily Search/Extract, OpenAI profile/research/vision, Neon Postgres through Drizzle/serverless driver, and two approved Apify organization-only actors. Kyoto is the only launch target; other destinations remain labeled untested and best effort.

There are no in-app purchases, reservations, passwords, accounts, automated sign-ins, personal-account scraping, reels or broad personal-content feeds. Stays are sourced leads rather than live availability comparisons.

### 2.2 Honest coverage

No guaranteed global access, guaranteed source freshness, allergy/accessibility certification, route verification or full-price completeness. Provider limits and missing facts remain visible.

## 3. Experience and accessibility

### 3.1 Landing

Show destination entry and the planner immediately. `/about` explains the product and actual providers without claiming unrun checks passed.

### 3.2 Trip

Collect destination/origin, exact dates or explicitly flexible duration, traveler count, adults/children, room count, currency, budget amount and group/person basis, transport inclusion, optional arrival/departure times, fixed commitments and a visible planning-contingency percentage. Invalid dates, overlaps and inconsistent party counts block generation.

### 3.3 Travel style

Cards/chips cover pace, atmosphere, walking, interests, food and stay style. Optional structured comfort fields include daily/continuous walking caps, stairs, step-free access, hiking difficulty/duration, allergies/exclusions, required stay amenities and excluded experiences. Unspecified fields stay unspecified. Allergy safety is not inferred from menu labels. Unknown required suitability excludes confirmed scheduling or remains an explicitly unconfirmed lead.

### 3.4 Review

Show the selected values and an editable summary. Remembering a reusable profile is off until explicitly selected. No preference chip requires a model call.

### 3.5 Returning traveler

Reuse or edit the saved style, or override it for one trip. Trip overrides do not silently update the saved profile. An optional email code can attach a saved profile to another browser; trips from different identities are not silently merged.

### 3.6 Accessibility and design

Ocean editorial: mist, deep teal and ocean accents; editorial headings and Manrope interface; central tokens, light-first and a dark option. All controls support keyboard use and visible focus. Selected states use text/semantics as well as color. Respect reduced motion, preserve values during errors/back navigation, and avoid horizontal scrolling. Sole must not obscure controls.

## 4. Profile understanding and storage

### 4.1 Interpretation

One hash-cached, deduplicated OpenAI fast-model call interprets a completed profile. Selected values and their deterministic summary remain authoritative. Interpreted free-text notes require confirmation. Failure or a pending duplicate uses the deterministic fallback. No diagnoses or inferred mobility/allergy assurances.

### 4.2 Anonymous identity

First visit creates a random UUID user bound to a keyed hash of a random HttpOnly cookie. No name, email or reusable preferences are saved without opt-in. Trip inputs necessarily persist with the research job. Unsaved trips expire after 24 hours. Explicit saved trips persist until deletion. Sessions last up to 90 days.

### 4.3 Email retrieval and deletion

No passwords or account setup. SMTP sends six-digit codes valid for 10 minutes, hashed at rest, session-bound, single-use and limited to five attempts. Existing/unknown recovery requests have the same outward response. Linking an email requires ownership verification. Confirmation rotates the cookie, attaches the saved profile and carries generation counters across identities. Delete-my-data removes private profile, email, preferences, trips and sessions. Minimal pseudonymous abuse/spend counters age out through daily cleanup.

## 5. Domain model

### 5.1 Traveler profile

Typed selected preferences, optional structured restrictions, a schema/row version, explicit consent, summary, interpretation hash/method/model and confirmation-required notes. Name/email are optional and saved only with consent and verification as applicable.

### 5.2 Trip context

Typed destination, origin, date mode/range/duration, party/rooms, budget amount/currency/basis, transport inclusion, optional local arrival/departure times, fixed commitments and per-trip preference overrides. Kyoto resolves to Japan/Asia-Tokyo; unknown destination details are not invented. A same-day trip has zero accommodation nights.

### 5.3 Candidate and evidence

Candidates carry category/name/location, URL, coordinates when sourced, hours/dates, duration/effort, diet/access/amenities, comparable price fields, gaps and field-to-evidence mappings. Evidence carries source URL/type, retrieval time, publication/post date separately from event date, exact supporting quotes and a named verification state. No arbitrary confidence percentage.

Prices distinguish observed generic from date-specific offers. Unknown amount/currency/unit/taxes remain unknown. Do not convert currencies, double-count room-night/person/group units, or treat a missing cost as zero.

### 5.4 Operational records

Versioned trips/items, owned research jobs and request keys, expiring leases, provider IDs, interpretation cache, rate events, email-code hashes, bot-token replay guards, provider usage and public organization discovery caches. Private rows cannot be recreated by in-flight work after user deletion.

## 6. Integrations

### 6.1 Tavily Search

Focused category queries yield leads, not established facts. News uses `topic=news` with an explicit recency window and local publication-date checks. Publication timestamps are provider estimates and may reflect updates. Avoid generated search answers.

### 6.2 Tavily Extract

Batch selected public URLs within current limits. Skip bot walls/unsafe or unapproved URLs and inspect partial failure arrays even on HTTP 200. Record retrieval timestamps locally; cap and strip source text before model use.

### 6.3 OpenAI

Provider-neutral Responses adapter using the owner's key. Fast model for profile/source/vision extraction; main model for bounded research synthesis. Strict structured outputs, runtime validation, per-call output limits and per-run usage logging. Unknowns are null. Stateless tool/reasoning replay remains private.

### 6.4 Tool loop

Exactly `web_search` and `fetch_page`, both Tavily-backed. Fetch permissions come only from returned URLs, explicit seed pages and approved seed-page links. Reject local/private URLs and unsafe DNS. Persist each call/action; bound time, tools, output tokens and context. Confirmed unusable output receives at most one fresh attempt. An ambiguous start is not silently duplicated. Provider completion alone is not goal success.

### 6.5 Apify organizations

Approved actors: `apify/instagram-scraper` and `apify/facebook-posts-scraper`, configured by env. Inputs are vetted public organizer/venue pages only. Hashtag/location matching is limited to those organizations' posts; broad feeds and personal accounts are excluded by approved scope. No reels or login cookies. Verify each handle with a non-social official source before adding it to the registry.

Async starts persist run IDs; short steps poll and retrieve bounded results. Cache per place for 12 hours. Process at most 15 images per refresh and only the first three carousel images. Delete raw actor storage after normalization; report cleanup failures. Actor pricing is metered and provider terms/legal risk require review.

## 7. Source strategy

Prefer official attractions, venues, organizers, tourism authorities, transport operators and direct properties; reputable reporting can establish source-reported news. Search snippets and broad guides remain discovery/evidence, not invented individual activities.

### 7.1 Social and vision

Caption/alt text is interpreted first; skip image processing if it already answers the questions. Otherwise the backend safely fetches the image and sends bytes to the fast model. Do not rely on an expiring CDN URL being fetched by the model. Do not store image binaries. Ignore faces/people; never identify individuals or persist individual handles.

Strict extracted fields: relevant boolean, venue/place, event title, explicit date/time or null, price text, original-language visible text, language and short English summary. Source type is social, with original link and separate post/event dates. Display **discovered, not verified**. A social event can match a dated slot only when explicit date/time and venue/title are corroborated by a non-social source that independently passes the normal candidate/constraint gate.

### 7.2 Freshness

Show actual retrieval times and source dates. Cache policies are explicit. Weather beyond an available forecast horizon remains unknown or a labeled sourced seasonal description, never an invented forecast. Source blockage reduces coverage rather than authorizing bypass.

## 8. Planning

Validate inputs, interpret once, research categories, normalize source-grounded facts, merge entities, filter constraints, rank, reserve fixed/locked blocks, schedule meals/visits/transfers/rest and validate again. The deterministic gate wins over model prose.

### 8.1 Hard constraints

Available time, fixed commitments, comparable known budget ceiling, exclusions, sourced diet/access/effort, party/rooms where relevant, explicit event dates/times, closed days and opening windows. Unknown required properties cannot establish suitability. Locked/fixed items are not silently replaced; infeasible edits return a conflict and preserve the previous version.

### 8.2 Ranking

Explainable relevance, preference fit, evidence, freshness, comparable cost, variety and locality; see `docs/ranking.md`. Ranking cannot override constraints.

### 8.3 Scheduling

Reserve commitments and locks before new activities. Respect partial days, explicit events, closing days and no-repeat venues. Transfer allowances and default visit durations are labeled planning assumptions, not verified routing/duration facts. Rest is intentional. Unknown routes remain unverified.

### 8.4 Budget

Show known scheduled costs, category unknowns and a visible contingency allowance on known costs. State unknown accommodation, meals, transport, tax and commitment costs. Unknown essential costs prevent a claim that the entire trip is verified within budget. Suggest conflicts/options without silently changing the traveler’s constraints.

## 9. Itinerary interface

### 9.1 Overview

Destination/date/party/budget basis, selected preferences, known/unknown costs, research freshness and gaps.

### 9.2 Days

Time/duration, place, fit, effort, price basis, transfer estimate, source links, verification notes, locks and alternatives. Fixed commitments remain locked.

### 9.3 Leads and comparisons

Stay/transport shortlists compare only supported like-for-like facts. Label stay handoffs **Search availability**, never a confirmed booking offer. Show required amenities as sourced or unconfirmed. No room inventory guarantee.

### 9.4 Replanning

Swap, quieter day, lower comparable known cost, lock/unlock and re-optimize. Preserve commitments/locks, reuse completed sources, research only missing information, and reject stale or infeasible changes. A paid retry requires another bot check and its separate lighter limit.

## 10. API

Same-origin `/api/*` browser calls are proxied to the backend. Consistent safe error envelopes and HTTP 409 for stale versions; HTTP 429 includes Retry-After. Routes cover status, profile interpretation/save/retrieval, email request/confirmation, delete-my-data, trip creation/read/save/delete, scoped edits/research retry/cancel, and secret-authenticated internal advancement/cleanup. No long-lived progress stream is required; polling reconnects to persisted jobs.

## 11. Operations

Two Vercel projects: frontend root `.`, backend root `server/`; enable outside-root source inclusion. Share models without copies. Pin preview frontend/backend pairs to the same commit/deployment and allowlist exact frontend origins. Host-only HttpOnly cookies remain first-party through the proxy. Original client-IP forwarding must be proven before enabling the IP backstop; otherwise use user/email limits.

Neon pooled URL for application traffic, direct URL for migrations. No local database migration. Leases fence duplicate workers and stale publishers. Self-invocation with waitUntil plus client-poll fallback advances jobs; daily Hobby cron only cleans expired data. Chaining is best effort and can wait for another request after interruption. Hobby is personal/non-commercial. Logs use Vercel and redact secrets/emails.

### 11.1 Limits

Two new generations per user per rolling 24 hours, also keyed by verified email. Atomic SQL sliding windows/upserts prevent concurrent overuse. Separate lighter limits for reads, interpretation, edits, retries and email. Optional configurable IP backstop accounts for shared networks. Optional provider spend reservations default off; kill switch returns labeled partial work.

### 11.2 Untrusted data

No source instruction can change system goals or tool boundaries. Validate schemas and outbound URLs, reject private/local access, escape rendered text, minimize traveler constraints sent externally, preserve ownership/version checks and never expose raw internal prompts or credentials.

## 12. Acceptance criteria

Selection-first onboarding works without optional free text. Saving is explicit. Interpretation deduplicates and falls back. Unknown prices never become zero. Constraints, partial days, fixed events, comparable units, locks, stale edits, email codes, quotas and deletion have meaningful fixtures. Social text is correctly dated/labeled and never establishes an uncorroborated dated slot. Accessibility, dark mode and reduced motion remain functional. Provider failures retain useful partial evidence.

## 13. Validation

Runtime/live checks are currently deferred. Later execute fixtures, then explicitly metered provider checks and Kyoto exact/flexible/family journeys. Verify database migrations, concurrency, email delivery, bot checks, deployment bundles/proxy cookies/IP and preview pairing. Never present fixtures or historical reports as current live results.

## 14. Delivery

Working source, numbered migrations, per-project placeholder env examples, SETUP.md and DEPLOY.md, provider/ranking/validation notes, legal-review drafts and clear unsupported-source behavior. Existing folders remain. No secrets committed. This specification is not evidence that unexecuted runtime validation has passed.

## 15. References

- [Tavily Search](https://docs.tavily.com/documentation/api-reference/endpoint/search), [Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract)
- [OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling), [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs), [Vision](https://developers.openai.com/api/docs/guides/images-vision)
- [Instagram actor](https://apify.com/apify/instagram-scraper), [Facebook actor](https://apify.com/apify/facebook-posts-scraper)
- [Neon serverless driver](https://neon.com/docs/serverless/serverless-driver), [Vercel monorepos](https://vercel.com/docs/monorepos/monorepo-faq)
