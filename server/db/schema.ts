import {
  pgTable,
  text,
  jsonb,
  integer,
  timestamp,
  primaryKey,
  index,
  uuid,
  numeric,
  boolean,
} from 'drizzle-orm/pg-core';
export const users = pgTable('users', {
  id: uuid().primaryKey(),
  name: text(),
  email: text().unique(),
  preferences: jsonb(),
  version: integer().notNull().default(1),
  consentAt: timestamp('consent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const records = pgTable(
  'records',
  {
    collection: text().notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    id: text().notNull(),
    owner: text().notNull(),
    payload: jsonb().notNull(),
    version: integer().notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.collection, t.id] }),
    index('records_owner').on(t.collection, t.owner),
  ],
);
export const sessions = pgTable('sessions', {
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  hash: text().primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
export const researchRequests = pgTable(
  'research_requests',
  {
    owner: text().notNull(),
    requestId: text('request_id').notNull(),
    inputHash: text('input_hash').notNull(),
    tripId: text('trip_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.owner, t.requestId] })],
);
export const jobLeases = pgTable('job_leases', {
  jobId: text('job_id').primaryKey(),
  token: text().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull(),
});
export const rateLocks = pgTable('rate_locks', {
  scope: text().primaryKey(),
  touchedAt: timestamp('touched_at', { withTimezone: true }).notNull().defaultNow(),
});
export const rateEvents = pgTable(
  'rate_events',
  {
    scope: text().notNull(),
    requestId: text('request_id').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.requestId] }),
    index('rate_events_window').on(t.scope, t.occurredAt),
  ],
);
export const botTokens = pgTable('bot_tokens', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  requestId: uuid('request_id').notNull(),
  inputHash: text('input_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const emailCodes = pgTable('email_codes', {
  id: uuid().primaryKey(),
  sessionHash: text('session_hash')
    .notNull()
    .references(() => sessions.hash, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  emailKey: text('email_key').notNull(),
  purpose: text().notNull(),
  codeHash: text('code_hash').notNull(),
  attemptsRemaining: integer('attempts_remaining').notNull().default(5),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const providerSpend = pgTable(
  'provider_spend',
  {
    jobId: text('job_id').notNull(),
    operation: text().notNull(),
    owner: text().notNull(),
    amount: numeric({ precision: 14, scale: 6 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.operation] })],
);
export const interpretationCache = pgTable(
  'interpretation_cache',
  {
    owner: text().notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    inputHash: text('input_hash').notNull(),
    result: jsonb(),
    leaseToken: uuid('lease_token').notNull(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }).notNull(),
    attempted: boolean().notNull().default(false),
    saved: boolean().notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.owner, t.inputHash] })],
);
export const researchUsage = pgTable('research_usage', {
  id: uuid().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  runId: text('run_id').notNull(),
  owner: text().notNull(),
  provider: text().notNull(),
  operation: text().notNull(),
  model: text(),
  providerId: text('provider_id'),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  credits: numeric(),
  status: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const socialRefreshes = pgTable('social_refreshes', {
  placeKey: text('place_key').primaryKey(),
  payload: jsonb().notNull(),
  leaseToken: uuid('lease_token').notNull(),
  leaseUntil: timestamp('lease_until', { withTimezone: true }).notNull(),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
