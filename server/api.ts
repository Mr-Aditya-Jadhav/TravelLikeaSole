import { finalConflicts } from './constraints.ts';
import { createHash } from 'node:crypto';
import {
  profile,
  saveProfile,
  saveProfileSchema,
  requestEmail,
  confirmEmail,
  emailRequestSchema,
  emailConfirmSchema,
  deleteMyData,
} from './users.ts';
import { lighterLimit, generationLimit } from './rate-limits.ts';
import { verifyTurnstile } from './turnstile.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { authenticateInternal, dispatchJob, type Defer } from './dispatch.ts';
import { z } from 'zod';
import { body, checkOrigin, session, AppError } from './security.ts';
import { config } from './config.ts';
import { store } from './store.ts';
import { createTrip, cancelJob, interpret, type ResearchJob, type TripRecord } from './jobs.ts';
import { createTripSchema, editSchema, styleSchema } from './schemas.ts';
import { validateInput } from '../src/lib/planner.ts';
import { replaceItem, schedule } from './planning.ts';
import { rankCandidates, BEAM_WIDTH, RANKING_VERSION } from './ranking.ts';
export function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}
const getTrip = async (id: string, owner: string) => {
  const record = await store.get<TripRecord>('trips', id, owner);
  if (!record || (!record.saved && record.expiresAt <= Date.now()))
    throw new AppError(404, 'This trip was not found in your session.');
  return record;
};
export async function api(
  req: IncomingMessage,
  res: ServerResponse,
  defer: Defer = (promise) => {
    void promise.catch(() => console.error('Background job needs reconnection.'));
  },
) {
  try {
    const path = new URL(req.url || '/', `http://${req.headers.host}`).pathname;
    if (path === '/api/internal/advance' && req.method === 'POST') {
      authenticateInternal(req);
      const input = z
        .object({ jobId: z.string().uuid(), owner: z.string().min(1).max(128) })
        .parse(await body(req));
      defer(dispatchJob(input.jobId, input.owner));
      return json(res, 202, { accepted: true });
    }
    if (path === '/api/internal/cleanup' && req.method === 'GET') {
      authenticateInternal(req);
      return json(res, 200, { expiredTrips: await store.cleanup() });
    }
    checkOrigin(req);
    const identity = await session(req, res);
    const owner = identity.userId;
    if (['GET', 'HEAD'].includes(req.method || '')) await lighterLimit(owner, 'reads', 180);
    if (path === '/api/profile' && req.method === 'GET')
      return json(res, 200, { profile: await profile(owner) });
    if (path === '/api/profile' && req.method === 'PUT') {
      await lighterLimit(owner, 'profile-save', 10);
      return json(res, 200, {
        profile: await saveProfile(owner, saveProfileSchema.parse(await body(req))),
      });
    }
    if (path === '/api/profile/email/request' && req.method === 'POST') {
      return json(
        res,
        202,
        await requestEmail(identity, emailRequestSchema.parse(await body(req)), defer),
      );
    }
    if (path === '/api/profile/email/confirm' && req.method === 'POST') {
      await lighterLimit(owner, 'email-confirm', 10, 600);
      return json(res, 200, {
        profile: await confirmEmail(identity, emailConfirmSchema.parse(await body(req)), res),
      });
    }
    if (path === '/api/my-data' && req.method === 'DELETE') {
      await lighterLimit(owner, 'delete-data', 3, 3600);
      const confirmation = z.object({ confirm: z.literal(true) }).parse(await body(req));
      await deleteMyData(identity, res, defer);
      return json(res, 200, { deleted: confirmation.confirm });
    }
    if (path === '/api/status' && req.method === 'GET')
      return json(res, 200, {
        configured: config.researchConfigured,
        mode: config.production ? 'production' : 'development',
        databaseConfigured: !!process.env.DATABASE_URL,
        capabilities: ['Search', 'Fetch', 'Agent'],
      });
    if (path === '/api/profiles/interpret' && req.method === 'POST') {
      await lighterLimit(owner, 'profile-interpret', 10, 3600);
      const style = styleSchema.parse(await body(req));
      return json(res, 200, await interpret(style, owner));
    }
    if (path === '/api/trips' && req.method === 'GET')
      return json(res, 200, {
        trips: (await store.list<TripRecord>('trips', owner))
          .filter((r) => r.saved)
          .map((r) => ({ ...r.trip, saved: true })),
      });
    if (path === '/api/trips' && req.method === 'POST') {
      if (!config.researchConfigured)
        throw new AppError(
          503,
          'Set Tavily and OpenAI credentials and model names on the backend before planning a trip.',
          'NOT_CONFIGURED',
        );
      const parsed = createTripSchema.parse(await body(req));
      const issue = validateInput(parsed.input);
      if (issue) throw new AppError(400, issue);
      if (!(await store.request(owner, parsed.requestId))) {
        const hash = createHash('sha256')
          .update(JSON.stringify({ input: parsed.input, style: parsed.style }))
          .digest('hex');
        await lighterLimit(owner, 'bot-attempts', 10, 600);
        await verifyTurnstile(
          owner,
          parsed.requestId,
          hash,
          parsed.turnstileToken || '',
          req.headers.origin || 'http://' + req.headers.host,
        );
        const user = await profile(owner);
        await generationLimit(owner, user.email, parsed.requestId, req);
      }
      const trip = await createTrip(parsed.input, parsed.style, owner, parsed.requestId);
      defer(dispatchJob(trip.research!.jobId, owner));
      return json(res, 202, { trip });
    }
    const match = path.match(/^\/api\/trips\/([a-f0-9-]{36})(?:\/(research|cancel))?$/);
    if (match) {
      const record = await getTrip(match[1], owner);
      const trip = record.trip;
      trip.saved = record.saved;
      if (!match[2] && req.method === 'GET') {
        if (['queued', 'researching', 'validating'].includes(trip.research?.status || ''))
          defer(dispatchJob(trip.research!.jobId, owner));
        return json(res, 200, { trip });
      }
      if (!match[2] && req.method === 'DELETE') {
        const job = trip.research?.jobId
          ? await store.get<ResearchJob>('jobs', trip.research.jobId, owner)
          : null;
        if (job && ['running', 'queued'].includes(job.status)) await cancelJob(job);
        await store.deleteTrip(trip.id, owner);
        return json(res, 200, { deleted: true });
      }
      if (!match[2] && req.method === 'PATCH') {
        await lighterLimit(owner, 'replan', 20, 3600);
        const edit = editSchema.parse(await body(req));
        if (edit.version !== trip.version)
          throw new AppError(
            409,
            'This trip has a newer version. Refresh it before editing.',
            'STALE_VERSION',
          );
        if (edit.action === 'save') {
          record.saved = true;
          trip.saved = true;
          trip.version++;
          if (!(await store.compareAndSet('trips', trip.id, owner, edit.version, record)))
            throw new AppError(409, 'A newer edit was saved first.', 'STALE_VERSION');
          return json(res, 200, { trip });
        }
        if (['queued', 'researching', 'validating'].includes(trip.research?.status || ''))
          throw new AppError(409, 'Wait for research to finish before editing activities.');
        if (edit.action !== 'optimize' && !trip.days[edit.day])
          throw new AppError(404, 'That day was not found.');
        let next = structuredClone(trip);
        if (edit.action === 'optimize') {
          if (!trip.research?.candidates.length)
            throw new AppError(409, 'Research this trip before improving its recommendations.');
          const candidates = rankCandidates(trip.research.candidates, trip, trip.research.evidence);
          next = schedule(trip, candidates, trip.research.evidence);
          next.version = trip.version + 1;
          const referenced = new Set(next.days.flat().map((item) => item.candidateId));
          const retained = trip.research.candidates.filter(
            (candidate) =>
              referenced.has(candidate.id) &&
              !candidates.some((ranked) => ranked.id === candidate.id),
          );
          next.research = {
            ...trip.research,
            candidates: [...candidates, ...retained],
            ranking: {
              version: RANKING_VERSION,
              method: 'BM25 relevance, weighted fit, MMR diversity, bounded beam search',
              beamWidth: BEAM_WIDTH,
              rankedAt: new Date().toISOString(),
            },
          };
        }
        if (edit.action === 'lock') {
          const item = next.days[edit.day].find((x) => x.id === edit.itemId);
          if (!item) throw new AppError(404, 'That activity was not found.');
          if (item.fixed && !edit.locked)
            throw new AppError(409, 'Fixed commitments stay locked.', 'FIXED_COMMITMENT');
          item.locked = edit.locked;
          next.version++;
        }
        if (edit.action === 'quiet') {
          next.days[edit.day] = next.days[edit.day].filter(
            (x) => x.locked || x.type === 'rest' || x.time < '15:00',
          );
          next.version++;
        }
        if (edit.action === 'swap') {
          const replacement = replaceItem(trip, edit.day, edit.itemId);
          if (!replacement)
            throw new AppError(
              409,
              'No unused researched alternative fits this time and your requirements. Your current plan is unchanged.',
              'NO_ALTERNATIVE',
            );
          next = replacement;
        }
        if (edit.action === 'reduce_cost') {
          let changed = false;
          for (const item of trip.days[edit.day]) {
            if (item.locked) continue;
            const replacement = replaceItem(trip, edit.day, item.id, true);
            if (replacement) {
              next = replacement;
              changed = true;
              break;
            }
          }
          if (!changed)
            throw new AppError(
              409,
              'There is no confirmed lower-cost alternative with comparable price units. Your current plan is unchanged.',
              'NO_ALTERNATIVE',
            );
        }
        const conflicts = finalConflicts(next);
        if (conflicts.length) throw new AppError(409, conflicts.join(' '), 'CONSTRAINT_CONFLICT');
        if (
          !(await store.compareAndSet('trips', trip.id, owner, edit.version, {
            ...record,
            trip: next,
          }))
        )
          throw new AppError(
            409,
            'A newer edit was saved first. Refresh your trip.',
            'STALE_VERSION',
          );
        return json(res, 200, { trip: next });
      }
      if (match[2] === 'cancel' && req.method === 'POST') {
        const job = await store.get<ResearchJob>('jobs', trip.research!.jobId, owner);
        if (job) {
          await cancelJob(job);
          defer(dispatchJob(job.id, owner));
        }
        return json(res, 200, { trip: (await getTrip(trip.id, owner)).trip });
      }
      if (match[2] === 'research' && req.method === 'POST') {
        const job = await store.get<ResearchJob>('jobs', trip.research!.jobId, owner);
        if (!job) throw new AppError(404, 'Research job not found.');
        if (['running', 'queued'].includes(job.status)) return json(res, 202, { trip });
        const retry = z
          .object({ turnstileToken: z.string().min(1).max(2048), retryId: z.uuid() })
          .parse(await body(req));
        if (job.retryRequestId === retry.retryId) return json(res, 200, { trip });
        await verifyTurnstile(
          owner,
          retry.retryId,
          trip.id + ':' + trip.version,
          retry.turnstileToken,
          req.headers.origin || 'http://' + req.headers.host,
        );
        await lighterLimit(owner, 'research-retry', 4, 3600);
        job.retryRequestId = retry.retryId;
        job.status = 'queued';
        job.socialDone = false;
        // Completed stages are reusable. A known provider run is polled again, never duplicated.
        if (!job.agent?.candidates.length) {
          job.agentDone = false;
          job.agent = undefined;
        }
        if (!job.documents?.length) {
          job.documents = [];
          job.fetchIndex = 0;
        }
        job.gaps = [];
        if (!job.leads?.length) {
          job.leads = [];
          job.searchIndex = 0;
        }
        trip.research!.status = 'queued';
        trip.research!.phase = 'Retrying missing research';
        trip.version++;
        if (!(await store.requeueJob(job.id, owner, job, record, trip.version - 1)))
          throw new AppError(409, 'A newer edit was saved first.', 'STALE_VERSION');
        defer(dispatchJob(job.id, owner));
        return json(res, 202, { trip });
      }
    }
    throw new AppError(404, 'This API route was not found.');
  } catch (error) {
    if (error instanceof z.ZodError)
      return json(res, 400, {
        error: error.issues.map((i) => `${i.path.join('.') || 'request'}: ${i.message}`).join('; '),
        code: 'VALIDATION',
      });
    if (error instanceof AppError) {
      if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
      return json(res, error.status, {
        error: error.message,
        code: error.code,
        ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}),
      });
    }
    console.error('API request failed:', error instanceof Error ? error.name : 'UnknownError');
    return json(res, 500, {
      error: 'The server could not complete this request. Please try again.',
      code: 'INTERNAL',
    });
  }
}
