import { isLaunchKyoto } from '../src/lib/planner.ts';
import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { store } from './store.ts';
import { apifySocial, type SocialChannel } from './providers/apify.ts';
import { socialSources, type SocialSource } from './social-sources.ts';
import { socialInterpret, stripMentions, type SocialFact } from './social-media.ts';
import { safeUrl } from './security.ts';
import { reserveApifyBudget } from './budgets.ts';
import { recordUsage } from './providers/usage.ts';
import type { KnowItem } from '../src/lib/research.ts';
type Post = {
  id: string;
  url: string;
  postDate: string | null;
  caption: string;
  alt: string;
  images: string[];
  captionFact?: SocialFact | null;
  captionAttempted?: boolean;
  imageIndex: number;
  imageAttempted?: number;
};
type Run = {
  channel: SocialChannel;
  attempted?: boolean;
  id?: string;
  dataset?: string;
  kv?: string;
  queue?: string;
  status?: string;
  read?: boolean;
  purged?: boolean;
};
type State = {
  runs: Run[];
  posts: Post[];
  items: KnowItem[];
  images: number;
  postIndex: number;
  done: boolean;
  gaps: string[];
  startedAt: number;
};
const text = (o: Record<string, unknown>, key: string) =>
  typeof o[key] === 'string' ? (o[key] as string) : '';
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
const validDate = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : typeof value === 'number' && value > 0
      ? new Date(value * 1000).toISOString()
      : null;
export function normalizePosts(
  items: unknown[],
  source: SocialSource,
  channel: SocialChannel,
): Post[] {
  const result: Post[] = [];
  for (const raw of items.slice(0, 15)) {
    const o = object(raw),
      url = safeUrl(text(o, 'url'));
    if (url) {
      const host = new URL(url).hostname,
        base = channel === 'instagram' ? 'instagram.com' : 'facebook.com';
      if (host !== base && !host.endsWith('.' + base)) continue;
    }
    if (
      !url ||
      /\/reels?\//i.test(url) ||
      /video|reel|clips/i.test(
        text(o, 'type') + ' ' + text(o, 'productType') + ' ' + text(o, 'postType'),
      )
    )
      continue;
    if (
      channel === 'instagram' &&
      text(o, 'ownerUsername').toLowerCase() !== source.instagram?.toLowerCase()
    )
      continue;
    if (
      channel === 'facebook' &&
      (!new URL(url).hostname.endsWith('facebook.com') ||
        /\/people\/|profile\.php|\/groups\//i.test(url) ||
        !(
          text(o, 'pageName').toLowerCase() === source.facebook?.toLowerCase() ||
          new URL(url).pathname.toLowerCase().startsWith('/' + source.facebook?.toLowerCase() + '/')
        ))
    )
      continue;
    const candidates =
      channel === 'instagram'
        ? Array.isArray(o.childPosts) && o.childPosts.length
          ? o.childPosts
              .slice(0, 3)
              .filter((c) => !/video/i.test(text(object(c), 'type')))
              .map((c) => text(object(c), 'displayUrl'))
          : [
              text(o, 'displayUrl'),
              ...(Array.isArray(o.images)
                ? (o.images.filter((v) => typeof v === 'string') as string[])
                : []),
            ].slice(0, 3)
        : Array.isArray(o.media)
          ? o.media
              .slice(0, 3)
              .filter((m) => !/video/i.test(text(object(m), '__typename')))
              .map((m) => text(object(object(m).photo_image), 'uri'))
          : [];
    const images = [...new Set(candidates.filter((v) => safeUrl(v)))].slice(0, 3);
    if (!images.length) continue;
    const postDate = validDate(o.timestamp ?? o.time);
    if (
      !postDate ||
      Date.parse(postDate) < Date.now() - 30 * 86400000 ||
      Date.parse(postDate) > Date.now() + 300000
    )
      continue;
    result.push({
      id: text(o, 'id') || text(o, 'postId') || createHash('sha256').update(url).digest('hex'),
      url,
      postDate,
      caption: stripMentions(text(o, 'caption') || text(o, 'text') || text(o, 'message')),
      alt: stripMentions(text(o, 'alt')),
      images,
      imageIndex: 0,
    });
  }
  return result.sort((a, b) => Date.parse(b.postDate!) - Date.parse(a.postDate!));
}
function item(fact: SocialFact, post: Post, source: SocialSource): KnowItem {
  return {
    id: createHash('sha256')
      .update(post.url + '|' + (fact.eventTitle || fact.englishSummary))
      .digest('hex')
      .slice(0, 24),
    kind: fact.eventTitle ? 'event' : 'news',
    title: fact.eventTitle || fact.venuePlace || source.place,
    summary: fact.englishSummary,
    sourceType: 'social',
    sourceUrl: post.url,
    postDate: post.postDate,
    eventDate: fact.explicitDate,
    eventTime: fact.explicitTime,
    priceText: fact.priceText,
    originalText: fact.visibleText,
    language: fact.originalLanguage,
    venue: fact.venuePlace,
    organization: source.organization,
    retrievedAt: new Date().toISOString(),
    verification: 'discovered_not_verified',
    corroboratingUrls: [],
  };
}
export async function socialStep(
  destination: string,
  owner: string,
  jobId: string,
): Promise<{ done: boolean; items: KnowItem[]; gaps: string[]; delay: number }> {
  const source = isLaunchKyoto(destination)
    ? socialSources.find((s) => s.destination === 'Kyoto')
    : undefined;
  if (!source)
    return {
      done: true,
      items: [],
      gaps: [
        'No vetted organization-only social sources are configured for this untested destination.',
      ],
      delay: 0,
    };
  const key =
    source.id +
    ':' +
    createHash('sha256')
      .update(
        [
          process.env.APIFY_INSTAGRAM_ACTOR,
          process.env.APIFY_FACEBOOK_ACTOR,
          !!process.env.APIFY_TOKEN,
          process.env.SOCIAL_CACHE_REV || '1',
        ].join('|'),
      )
      .digest('hex')
      .slice(0, 12);
  const old = (
    await store.query<{ payload: State; fresh: boolean }>(
      sql`SELECT payload,expires_at>now() AS fresh FROM social_refreshes WHERE place_key=${key}`,
    )
  )[0];
  if (old && !old.fresh && !(await cleanupSocial(key)))
    return {
      done: true,
      items: [],
      gaps: ['Expired social storage cleanup needs attention before another paid refresh.'],
      delay: 0,
    };
  if (old?.fresh && old.payload.done)
    return { done: true, items: old.payload.items, gaps: old.payload.gaps, delay: 0 };
  if (!process.env.APIFY_TOKEN)
    return {
      done: true,
      items: [],
      gaps: ['Social discovery is not configured. News and other research remain available.'],
      delay: 0,
    };
  const token = randomUUID(),
    initial: State = {
      runs: [
        ...(source.instagram ? [{ channel: 'instagram' as const }] : []),
        ...(source.facebook ? [{ channel: 'facebook' as const }] : []),
      ],
      posts: [],
      items: [],
      images: 0,
      postIndex: 0,
      done: false,
      gaps: [],
      startedAt: Date.now(),
    };
  const claimed = await store.query<{
    payload: State;
  }>(sql`INSERT INTO social_refreshes(place_key,payload,lease_token,lease_until,expires_at)
  VALUES(${key},${JSON.stringify(initial)}::jsonb,${token}::uuid,now()+interval '100 seconds',now()+interval '12 hours')
  ON CONFLICT(place_key) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until,
   payload=CASE WHEN social_refreshes.expires_at<=now() THEN excluded.payload ELSE social_refreshes.payload END,
   expires_at=CASE WHEN social_refreshes.expires_at<=now() THEN excluded.expires_at ELSE social_refreshes.expires_at END
  WHERE social_refreshes.lease_until<=now() AND social_refreshes.available_at<=now() RETURNING payload`);
  if (!claimed.length) return { done: false, items: old?.payload.items || [], gaps: [], delay: 5 };
  const state = claimed[0].payload;
  let delay = 0;
  const persist = async () => {
    const rows = await store.query(
      sql`UPDATE social_refreshes SET payload=${JSON.stringify(state)}::jsonb WHERE place_key=${key} AND lease_token=${token}::uuid AND lease_until>now() RETURNING place_key`,
    );
    if (!rows.length) throw new Error('Social lease expired.');
  };
  try {
    if (process.env.PROVIDER_KILL_SWITCH === 'true' || Date.now() - state.startedAt > 10 * 60000) {
      state.done = true;
      state.gaps.push(
        'Social refresh stopped at its time or provider limit. Available discoveries are retained.',
      );
    }
    if (!state.done) {
      const run = state.runs.find((r) => !r.purged);
      if (run) {
        if (!run.id) {
          if (run.attempted) {
            run.purged = true;
            state.gaps.push(
              'An ambiguous actor start was not repeated. Check Apify runs before retrying.',
            );
          } else if (!(await reserveApifyBudget(owner, jobId, 'social:' + run.channel, token))) {
            run.purged = true;
            state.gaps.push(
              'Social discovery stopped before a paid actor run because its configured budget or cost bound was unavailable.',
            );
          } else {
            run.attempted = true;
            await persist();
            const remote = await apifySocial.start(run.channel, source);
            run.id = remote.id;
            run.status = remote.status;
            run.dataset = remote.defaultDatasetId;
            run.kv = remote.defaultKeyValueStoreId;
            run.queue = remote.defaultRequestQueueId;
            await recordUsage(jobId, owner, 'apify', 'social_start', remote.id, {
              inputTokens: null,
              outputTokens: null,
              credits: null,
            });
          }
        } else if (!run.read) {
          const remote = await apifySocial.get(run.id);
          run.status = remote?.status;
          if (remote?.status === 'SUCCEEDED') {
            state.posts.push(
              ...normalizePosts(await apifySocial.items(run.dataset!), source, run.channel),
            );
            state.posts = state.posts
              .sort((a, b) => Date.parse(b.postDate!) - Date.parse(a.postDate!))
              .slice(0, 30);
            run.read = true;
          } else if (!remote || ['FAILED', 'ABORTED', 'TIMED-OUT'].includes(remote.status)) {
            run.read = true;
            state.gaps.push('An organization social source did not complete.');
          } else delay = 5;
        } else {
          await apifySocial.purge(run.dataset!, run.kv, run.queue);
          run.purged = true;
        }
      } else {
        const post = state.posts[state.postIndex];
        if (!post || state.images >= 15) {
          state.done = true;
          for (const p of state.posts) p.images = [];
        } else if (!post.captionAttempted) {
          post.captionAttempted = true;
          await persist();
          post.captionFact = await socialInterpret(
            { caption: post.caption, alt: post.alt, place: source.place },
            owner,
            jobId,
            post.id + ':caption',
          );
          if (
            post.captionFact?.relevant &&
            post.captionFact.venuePlace &&
            post.captionFact.eventTitle &&
            post.captionFact.explicitDate &&
            post.captionFact.explicitTime &&
            post.captionFact.priceText
          ) {
            state.items.push(item(post.captionFact, post, source));
            post.images = [];
            state.postIndex++;
          }
        } else if (post.imageIndex < post.images.length) {
          const index = post.imageIndex;
          if (post.imageAttempted === index) {
            post.imageIndex++;
            state.gaps.push('An interrupted image interpretation was not repeated.');
          } else {
            post.imageAttempted = index;
            state.images++;
            await persist();
            const fact = await socialInterpret(
              {
                caption: post.caption,
                alt: post.alt,
                image: post.images[index],
                place: source.place,
              },
              owner,
              jobId,
              post.id + ':image:' + index,
            );
            if (fact?.relevant) state.items.push(item(fact, post, source));
            post.imageIndex++;
          }
        } else {
          if (post.captionFact?.relevant && !state.items.some((i) => i.sourceUrl === post.url))
            state.items.push(item(post.captionFact, post, source));
          post.images = [];
          state.postIndex++;
        }
      }
    }
  } catch {
    state.gaps.push(
      'A social source or image could not be processed. Available news remains usable.',
    );
    const run = state.runs.find((r) => !r.purged);
    if (run) {
      if (run.attempted && !run.id) run.purged = true;
      else if (run.read) {
        run.purged = true;
        state.gaps.push('Raw Apify storage cleanup needs attention in the Console.');
      } else {
        run.read = true;
      }
    } else if (
      state.posts[state.postIndex]?.imageAttempted === state.posts[state.postIndex]?.imageIndex
    )
      state.posts[state.postIndex].imageIndex++;
  } finally {
    state.items = [...new Map(state.items.map((i) => [i.id, i])).values()];
    state.gaps = [...new Set(state.gaps)];
    if (state.done) state.posts = [];
    await persist();
    await store.query(
      sql`UPDATE social_refreshes SET lease_until=now(),available_at=now()+${delay}*interval '1 second' WHERE place_key=${key} AND lease_token=${token}::uuid`,
    );
  }
  return { done: state.done, items: state.items, gaps: state.gaps, delay };
}
export async function cleanupSocial(key?: string) {
  const rows = await store.query<{ place_key: string; payload: State }>(
    sql`SELECT place_key,payload FROM social_refreshes WHERE expires_at<=now() ${key ? sql`AND place_key=${key}` : sql``} LIMIT 1`,
  );
  for (const row of rows) {
    try {
      for (const run of row.payload.runs.filter((r) => r.id && !r.purged)) {
        if (!process.env.APIFY_TOKEN) return false;
        const remote = await apifySocial.get(run.id!);
        if (remote && ['READY', 'RUNNING'].includes(remote.status))
          await apifySocial.abort(run.id!);
        if (run.dataset) await apifySocial.purge(run.dataset, run.kv, run.queue);
      }
      await store.query(
        sql`DELETE FROM social_refreshes WHERE place_key=${row.place_key} AND expires_at<=now()`,
      );
    } catch {
      return false;
    }
  }
  return true;
}
