import { isLaunchKyoto } from '../src/lib/planner.ts';
import { finalConflicts } from './constraints.ts';
import { socialStep } from './social.ts';
import { knowBefore } from './know-before.ts';
import { createHash } from 'node:crypto';
import { researchBudget, reserveModelBudget } from './budgets.ts';
import { store, id, now } from './store.ts';
import { AppError, safeUrl } from './security.ts';
import { interpret } from './profile.ts';
export { interpret } from './profile.ts';
import { webProvider } from './providers/tavily.ts';
import { recordUsage } from './providers/usage.ts';
import { extractPage } from './extract.ts';
import { agentStep, newAgent, type AgentState } from './agent.ts';
import { pageEvidence } from './grounding.ts';
import { schedule, preserveResearchedPlan } from './planning.ts';
import { rankCandidates, BEAM_WIDTH, RANKING_VERSION } from './ranking.ts';
import {
  buildDraft,
  styleSummary,
  type Trip,
  type TripInput,
  type TravelStyle,
} from '../src/lib/planner.ts';
import type { Candidate, Evidence, ResearchEvent } from '../src/lib/research.ts';
import type { WebPage, SearchLead } from './providers/contracts.ts';
export type TripRecord = { trip: Trip; owner: string; saved: boolean; expiresAt: number };
type Lead = SearchLead & { category: Candidate['category'] };
export type ResearchJob = {
  id: string;
  tripId: string;
  owner: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancel_requested' | 'cancelled';
  createdAt: string;
  phase: string;
  profileDone?: boolean;
  profileSummary?: string;
  searchIndex?: number;
  fetchIndex?: number;
  fastIndex?: number;
  fastAttemptedIndex?: number;
  leads?: Lead[];
  documents?: WebPage[];
  fastCandidates?: Candidate[];
  agent?: AgentState;
  agentDone?: boolean;
  socialDone?: boolean;
  socialItems?: import('../src/lib/research.ts').KnowItem[];
  retryRequestId?: string;
  providerIds?: { tavily: string[]; openai: string[] };
  events: ResearchEvent[];
  gaps: string[];
};
const event = (
  job: ResearchJob,
  api: ResearchEvent['api'],
  status: ResearchEvent['status'],
  message: string,
  providerId?: string,
) => {
  job.phase = message;
  job.events.push({
    id: id(),
    api,
    status,
    message,
    at: now(),
    ...(providerId ? { providerId } : {}),
  });
  job.events = job.events.slice(-80);
};
const socialSource = (url: string) =>
  /(?:^|\.)(?:facebook|instagram|tiktok|youtube|youtu|x|twitter|pinterest|reddit|quora|linkedin|threads)\.(?:com|be|net)$/i.test(
    new URL(url).hostname,
  );
export async function createTrip(
  input: TripInput,
  style: TravelStyle,
  owner: string,
  requestId: string,
): Promise<Trip> {
  const hash = createHash('sha256').update(JSON.stringify({ input, style })).digest('hex');
  const trip = buildDraft(input, style);
  trip.serverOwned = true;
  trip.saved = false;
  trip.summary = styleSummary(style);
  const job: ResearchJob = {
    id: id(),
    tripId: trip.id,
    owner,
    status: 'queued',
    createdAt: now(),
    phase: 'Waiting for research',
    events: [],
    gaps: [],
  };
  trip.research = {
    jobId: job.id,
    status: 'queued',
    phase: job.phase,
    events: [],
    evidence: [],
    candidates: [],
    gaps: [],
    updatedAt: now(),
  };
  const prior = await store.createResearch(
    owner,
    requestId,
    hash,
    trip.id,
    { trip, owner, saved: false, expiresAt: Date.now() + 86400000 } satisfies TripRecord,
    job.id,
    job,
  );
  if (prior.input_hash !== hash)
    throw new AppError(409, 'This request ID was already used with different trip details.');
  const persisted = await store.get<TripRecord>('trips', prior.trip_id, owner);
  if (!persisted || (!persisted.saved && persisted.expiresAt <= Date.now()))
    throw new AppError(410, 'This request has expired. Start a new trip.');
  return persisted.trip;
}
import { broadPage } from './sources.ts';
export { broadPage } from './sources.ts';
function searchQueries(trip: Trip): { category: Candidate['category']; query: string }[] {
  const destination = JSON.stringify(trip.input.destination),
    when = trip.input.dateMode === 'exact' ? trip.input.startDate + ' ' + trip.input.endDate : '';
  return [
    {
      category: 'attraction',
      query: destination + ' sightseeing places to visit timings ticket price',
    },
    {
      category: 'food',
      query: destination + ' ' + (trip.style.food || 'local') + ' restaurant official menu',
    },
    {
      category: 'stay',
      query: destination + ' ' + (trip.style.stay || 'hotel') + ' official accommodation rooms',
    },
    {
      category: 'transport',
      query: trip.input.origin + ' to ' + destination + ' official transport train bus fares',
    },
    { category: 'event', query: destination + ' festivals and cultural events ' + when },
    { category: 'event', query: destination + ' latest news travel advisories closures' },
  ];
}
function finalPlan(trip: Trip, job: ResearchJob): Trip {
  const pages = [
    ...new Map(
      [...(job.documents || []), ...(job.agent?.sources || [])].map((p) => [p.url, p]),
    ).values(),
  ];
  const evidence = pages.map(pageEvidence);
  const candidates = [
    ...new Map(
      [...(job.fastCandidates || []), ...(job.agent?.candidates || [])].map((c) => [c.id, c]),
    ).values(),
  ];
  const usable = rankCandidates(
    candidates.filter((c) => !broadPage(c.name)),
    trip,
    evidence,
  );
  const planned = preserveResearchedPlan(trip, schedule(trip, usable, evidence));
  planned.research = {
    jobId: job.id,
    status: 'partial',
    phase: usable.length
      ? 'Your sourced plan is ready to review'
      : 'No suitable sources; review the research gaps',
    events: job.events,
    evidence,
    candidates: usable,
    gaps: [
      ...new Set([
        ...job.gaps,
        'Suggested times and transfer buffers are estimates. Verify routes and source details.',
        'Stays are sourced leads. Search availability with the provider; no live inventory is confirmed.',
        ...(!isLaunchKyoto(trip.input.destination)
          ? ['This destination is untested; results are best effort.']
          : []),
        ...(trip.input.dateMode === 'flexible'
          ? ['Flexible dates: events and availability are provisional.']
          : []),
      ]),
    ],
    knowBefore: knowBefore(pages, candidates, job.socialItems || []),
    updatedAt: now(),
    destination: {
      name: trip.input.destination,
      timezone: isLaunchKyoto(trip.input.destination) ? 'Asia/Tokyo' : null,
    },
    ranking: {
      version: RANKING_VERSION,
      method: 'BM25 relevance, weighted fit, MMR diversity, bounded beam search',
      beamWidth: BEAM_WIDTH,
      rankedAt: now(),
    },
  };
  planned.constraintConflicts = finalConflicts(planned);
  if (planned.constraintConflicts.length)
    planned.research!.gaps.push(...planned.constraintConflicts);
  return planned;
}
async function publish(job: ResearchJob, token: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const record = await store.get<TripRecord>('trips', job.tripId, job.owner);
    if (!record || (!record.saved && record.expiresAt <= Date.now())) return;
    let trip = structuredClone(record.trip);
    if (job.status === 'done' || job.status === 'failed') trip = finalPlan(trip, job);
    else
      trip.research = {
        ...trip.research!,
        phase: job.phase,
        events: job.events,
        gaps: job.gaps,
        updatedAt: now(),
        status: job.status === 'cancelled' ? 'cancelled' : 'researching',
      };
    if (job.profileSummary) trip.summary = job.profileSummary;
    trip.version = record.trip.version + 1;
    trip.saved = record.saved;
    if (await store.publishJob(job.id, job.owner, token, record.trip.version, { ...record, trip }))
      return;
  }
  throw new AppError(
    409,
    'A newer trip version was saved; progress will reconnect.',
    'STALE_VERSION',
  );
}

export async function advanceJob(
  jobId: string,
  owner: string,
): Promise<{ pending: boolean; delay: number }> {
  const token = await store.claim(jobId, owner);
  if (!token) return { pending: false, delay: 0 };
  let delay = 0;
  try {
    const job = await store.get<ResearchJob>('jobs', jobId, owner);
    const record = job ? await store.get<TripRecord>('trips', job.tripId, owner) : null;
    if (!job || !record || (!record.saved && record.expiresAt <= Date.now()))
      return { pending: false, delay: 0 };
    const trip = record.trip;
    job.providerIds ??= { tavily: [], openai: [] };
    const persist = async () => {
      if (!(await store.checkpoint(job.id, owner, token, job)))
        throw new AppError(409, 'Worker lease expired.', 'LEASE_LOST');
    };
    try {
      const budget = ['cancel_requested', 'cancelled', 'done', 'failed'].includes(job.status)
        ? { allowed: true }
        : await researchBudget(job, token);
      if (job.status === 'cancel_requested') {
        job.status = 'cancelled';
        job.phase = 'Research cancelled';
      } else if (!budget.allowed) {
        job.status = 'done';
        job.gaps.push(budget.reason || 'Provider budget reached; available evidence is retained.');
      } else if (!['done', 'failed', 'cancelled'].includes(job.status)) {
        job.status = 'running';
        const queries = searchQueries(trip),
          index = job.searchIndex || 0;
        if (!job.profileDone) {
          const profile = await interpret(trip.style, owner, job.id);
          job.profileSummary = profile.summary;
          job.profileDone = true;
          event(
            job,
            'Agent',
            profile.method === 'llm' ? 'complete' : 'partial',
            profile.method === 'llm'
              ? 'Travel selections interpreted once.'
              : 'Using deterministic selections; profile interpretation is unavailable or pending.',
          );
        } else if (index < queries.length) {
          const item = queries[index];
          job.leads ??= [];
          try {
            const output = await webProvider.search({
              query: item.query,
              topic: index === queries.length - 1 ? 'news' : 'general',
              recencyDays: 30,
            });
            await recordUsage(
              job.id,
              owner,
              'tavily',
              index === queries.length - 1 ? 'news' : 'search',
              output.requestId,
              output.usage,
            );
            if (output.requestId) job.providerIds.tavily.push(output.requestId);
            job.leads.push(
              ...output.results
                .filter((r) => !socialSource(r.url))
                .slice(0, 2)
                .map((r) => ({ ...r, category: item.category })),
            );
          } catch {
            job.gaps.push('Source search for ' + item.category + ' was unavailable.');
            await recordUsage(
              job.id,
              owner,
              'tavily',
              'search',
              null,
              { inputTokens: null, outputTokens: null, credits: null },
              null,
              'unconfirmed',
            );
          }
          job.searchIndex = index + 1;
          event(
            job,
            'Search',
            job.searchIndex === queries.length ? 'complete' : 'running',
            'Source category ' + job.searchIndex + ' of ' + queries.length + ' checked.',
          );
        } else if ((job.fetchIndex || 0) < (job.leads?.length || 0)) {
          const start = job.fetchIndex || 0,
            selected = [
              ...new Map(job.leads!.slice(start, start + 2).map((l) => [l.url, l])).values(),
            ];
          job.documents ??= [];
          try {
            const result = await webProvider.extract(
              selected.map((l) => l.url),
              'Named venue, location, opening hours, explicit event date and time, ticket price and currency, units, diet, wheelchair access and stated walking duration.',
            );
            await recordUsage(job.id, owner, 'tavily', 'extract', result.requestId, result.usage);
            if (result.requestId) job.providerIds.tavily.push(result.requestId);
            for (const page of result.results) {
              const lead = selected.find((l) => l.url === page.url);
              const document = {
                ...page,
                title: lead?.title || page.title,
                category: lead?.category || page.category,
                sourceType: lead?.sourceType || page.sourceType,
                publishedAt: page.publishedAt || lead?.publishedAt || null,
              };
              job.documents = [...job.documents.filter((p) => p.url !== page.url), document];
            }
            job.gaps.push(...result.errors.map((e) => e.reason));
          } catch {
            job.gaps.push('A source extraction batch was unavailable.');
            await recordUsage(
              job.id,
              owner,
              'tavily',
              'extract',
              null,
              { inputTokens: null, outputTokens: null, credits: null },
              null,
              'unconfirmed',
            );
          }
          job.fetchIndex = start + 2;
          event(
            job,
            'Fetch',
            job.fetchIndex >= (job.leads?.length || 0) ? 'complete' : 'running',
            'Source extraction batch checkpointed.',
          );
        } else if ((job.fastIndex || 0) < Math.min(6, job.documents?.length || 0)) {
          const index = job.fastIndex || 0,
            page = job.documents![index];
          job.fastCandidates ??= [];
          if (job.fastAttemptedIndex === index) {
            job.gaps.push('An interrupted source interpretation was not duplicated.');
            job.fastIndex = index + 1;
          } else if (!(await reserveModelBudget(owner, job.id, 'source_extract', 'fast', token))) {
            job.gaps.push('A model cost bound is unknown or the budget was reached.');
            job.fastIndex = 6;
            job.agentDone = true;
          } else {
            job.fastAttemptedIndex = index;
            await persist();
            try {
              const result = await extractPage(page, trip, owner, job.id);
              job.providerIds.openai.push(result.id);
              job.fastCandidates.push(...result.candidates);
              job.gaps.push(...result.gaps);
            } catch {
              job.gaps.push('A source could not be interpreted; its evidence is retained.');
            }
            job.fastIndex = index + 1;
            event(job, 'Agent', 'running', 'Source facts checked against exact excerpts.');
          }
        } else if (!job.agentDone) {
          job.agent ??= newAgent(trip, job.documents || [], job.leads || []);
          job.agent = await agentStep(job.agent, trip, owner, job.id, async (state) => {
            job.agent = state;
            await persist();
          });
          job.agentDone = job.agent.done;
          job.providerIds.openai = [
            ...new Set([...job.providerIds.openai, ...job.agent.responseIds]),
          ];
          job.gaps.push(...job.agent.gaps);
          event(
            job,
            'Agent',
            job.agentDone ? 'partial' : 'running',
            job.agentDone
              ? 'Bounded research finished; source facts still require final validation.'
              : 'Research checkpoint saved.',
            job.agent.responseIds.at(-1),
          );
        } else if (!job.socialDone) {
          const social = await socialStep(trip.input.destination, owner, job.id);
          job.socialDone = social.done;
          job.socialItems = social.items;
          job.gaps.push(...social.gaps);
          event(
            job,
            'Agent',
            social.done ? 'partial' : 'running',
            social.done
              ? 'Organization discoveries processed.'
              : 'Refreshing organization discoveries.',
          );
          if (social.delay) delay = social.delay;
        } else {
          job.status = 'done';
          event(
            job,
            'Planner',
            'complete',
            'Available source facts checked against deterministic constraints.',
          );
        }
      }
    } catch (error) {
      if (error instanceof AppError && error.code === 'LEASE_LOST')
        return { pending: true, delay: 0 };
      job.status = 'failed';
      job.gaps.push('Research stopped. Available evidence and provider IDs are retained.');
    }
    job.gaps = [...new Set(job.gaps)];
    await persist();
    const current = await store.get<ResearchJob>('jobs', jobId, owner);
    if (current) await publish(current, token);
    return {
      pending: !!current && ['running', 'queued', 'cancel_requested'].includes(current.status),
      delay,
    };
  } finally {
    await store.release(jobId, token);
  }
}
export async function cancelJob(job: ResearchJob) {
  await store.cancel(job.id, job.owner);
}
