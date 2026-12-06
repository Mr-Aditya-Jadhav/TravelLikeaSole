# Validation status

Runtime validation is deliberately deferred until full development and service configuration are complete. No fixture, static design sample or old report is presented as live research.

## Completed checks

- Frontend/backend TypeScript compilation and Vite builds were run during implementation.
- Fixture code was typechecked without executing it.
- Official provider/platform documentation was reviewed for request contracts, limits, pricing and known discrepancies.

These checks do not validate database SQL at runtime, provider responses, social extraction quality, email delivery, client-IP forwarding or deployed cookie behavior.

## Pending runtime validation

1. Fresh Neon migrations, ownership isolation, leases, restart recovery, stale-version rejection and expiry.
2. Two-generation rolling caps, email identity attachment without quota reset, code hashing/expiry/attempt limits and delete-my-data.
3. Server-side bot checks, token replay, origin checks and 429 Retry-After behavior.
4. Deterministic provider fixtures, strict schemas, unsupported-fact rejection and all failure paths.
5. Opt-in metered Tavily and both OpenAI model checks; approved Apify one-place runs; caption and image extraction including non-English posters.
6. Kyoto exact dates, flexible dates, family/rooms/children/arrival times, fixed commitments, locks and scoped replanning.
7. Mobile and keyboard layouts, selected-state labels, dark mode and reduced motion.
8. Vercel bundle inclusion, proxy cookies, no-store headers, preview pairing, original client-IP proof, self-invocation and daily cleanup.

## Commands for the later validation stage

```sh
npm test
npm run test:live -- --metered --provider=tavily
npm run test:live -- --metered --provider=openai
```

The end-to-end script runs three Kyoto-only journeys and requires --metered, a future TEST_START_DATE and three fresh TEST_TURNSTILE_TOKENS from the configured frontend. It uses separate browser identities and no bot bypass. Do not run it against an unconfigured or production deployment. Social actor runs are also metered; inspect actor pricing and limits first.

Kyoto is the launch target, **not yet migration-live-verified**. Other destinations are untested best-effort paths. Source blockage, missing dates, unsafe URLs, uncertain prices and unsupported suitability must remain visible rather than replaced with invented facts.
