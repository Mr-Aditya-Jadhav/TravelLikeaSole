import { ApifyClient } from 'apify-client';
import { AppError } from '../security.ts';
import type { SocialSource } from '../social-sources.ts';
export type SocialChannel = 'instagram' | 'facebook';
export class ApifySocial {
  constructor(private makeClient?: () => ApifyClient) {}
  private client() {
    if (this.makeClient) return this.makeClient();
    const token = process.env.APIFY_TOKEN;
    if (!token)
      throw new AppError(503, 'Social discovery is not configured.', 'SOCIAL_UNAVAILABLE');
    return new ApifyClient({
      token,
      maxRetries: 0,
      timeoutShortSecs: 10,
      timeoutMediumSecs: 15,
      timeoutLongSecs: 15,
      timeoutMaxSecs: 15,
    });
  }
  async start(channel: SocialChannel, source: SocialSource) {
    const actor =
      channel === 'instagram'
        ? process.env.APIFY_INSTAGRAM_ACTOR
        : process.env.APIFY_FACEBOOK_ACTOR;
    if (!actor)
      throw new AppError(503, 'An approved social actor is not configured.', 'SOCIAL_UNAVAILABLE');
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const input =
      channel === 'instagram'
        ? {
            directUrls: ['https://www.instagram.com/' + source.instagram + '/'],
            resultsType: 'posts',
            resultsLimit: 15,
            onlyPostsNewerThan: since,
            addParentData: false,
          }
        : {
            startUrls: [{ url: 'https://www.facebook.com/' + source.facebook + '/' }],
            resultsLimit: 15,
            onlyPostsNewerThan: since,
            captionText: false,
          };
    const configured = Number(process.env.APIFY_MAX_RUN_USD || '0.25');
    return this.client()
      .actor(actor)
      .start(input, {
        waitForFinish: 0,
        runTimeoutSecs: 120,
        maxTotalChargeUsd: Number.isFinite(configured) && configured > 0 ? configured : 0.25,
        restartOnError: false,
        waitForResources: false,
        timeoutSecs: 15,
      });
  }
  get(id: string) {
    return this.client().run(id).get({ timeoutSecs: 10 });
  }
  async items(id: string) {
    const result = await this.client()
      .dataset(id)
      .listItems({ limit: 15, offset: 0, timeoutSecs: 15 });
    return result.items;
  }
  async purge(dataset: string, kv?: string, queue?: string) {
    await this.client().dataset(dataset).delete({ timeoutSecs: 10 });
    if (kv) await this.client().keyValueStore(kv).delete({ timeoutSecs: 10 });
    if (queue) await this.client().requestQueue(queue).delete({ timeoutSecs: 10 });
  }
  abort(id: string) {
    return this.client().run(id).abort({ timeoutSecs: 10 });
  }
}
export const apifySocial = new ApifySocial();
