export type ApiKind = 'Search' | 'Fetch' | 'Agent';
export type KnowItem = {
  id: string;
  kind: 'event' | 'advisory' | 'news';
  title: string;
  summary: string;
  sourceType: 'social' | 'news' | 'web';
  sourceUrl: string;
  postDate: string | null;
  eventDate: string | null;
  eventTime: string | null;
  priceText: string | null;
  originalText: string;
  language: string | null;
  venue: string | null;
  organization?: string;
  retrievedAt: string;
  verification: 'discovered_not_verified' | 'reported' | 'corroborated';
  corroboratingUrls: string[];
};
export type SavedProfile = {
  id: string;
  name: string | null;
  email: string | null;
  preferences: import('./planner').TravelStyle | null;
  version: number;
};
export type Evidence = {
  id: string;
  url: string;
  title: string;
  excerpt: string;
  retrievedAt: string;
  category: string;
  source: ApiKind;
  publishedAt?: string | null;
  sourceType?: 'web' | 'news' | 'social';
  publicationDateKind?: 'provider_estimate' | 'source_stated' | null;
};
export type Candidate = {
  hikingDifficulty?: 'easy' | 'moderate' | 'hard' | null;
  amenities?: string[];
  id: string;
  name: string;
  category: 'attraction' | 'food' | 'stay' | 'transport' | 'event';
  description: string;
  url: string;
  evidenceIds: string[];
  fieldEvidence?: Record<
    string,
    {
      evidenceId: string;
      quote: string;
      verification: 'reported' | 'corroborated' | 'verified_primary';
    }[]
  >;
  durationMinutes: number | null;
  walkingMinutes: number | null;
  stepFree: boolean | null;
  diets: string[];
  location: string | null;
  opensAt: string | null;
  closesAt: string | null;
  date: string | null;
  price: {
    amount: number | null;
    currency: string;
    unit: 'person' | 'room_night' | 'group' | 'unknown';
    status: 'observed_generic' | 'observed_for_dates' | 'unknown';
    taxesIncluded: boolean | null;
  };
  gaps: string[];
  source: ApiKind;
  coordinates?: { latitude: number; longitude: number } | null;
  ranking?: RecommendationRanking;
};
export type RecommendationRanking = {
  version: 'hybrid-v1';
  score: number;
  components: {
    interests: number;
    atmosphere: number;
    pace: number;
    evidence: number;
    freshness: number;
    budget: number;
  };
  matchedInterests: string[];
  reasons: string[];
  caveats: string[];
  diversityPenalty?: number;
  proximityBonus?: number;
};
export type ResearchEvent = {
  id: string;
  api: ApiKind | 'Planner';
  status: 'running' | 'complete' | 'partial' | 'failed';
  message: string;
  at: string;
  providerId?: string;
};
export type ResearchState = {
  knowBefore?: KnowItem[];
  jobId: string;
  status: 'queued' | 'researching' | 'validating' | 'ready' | 'partial' | 'failed' | 'cancelled';
  phase: string;
  events: ResearchEvent[];
  evidence: Evidence[];
  candidates: Candidate[];
  gaps: string[];
  updatedAt: string;
  destination?: { name: string; timezone: string | null };
  ranking?: { version: 'hybrid-v1'; method: string; beamWidth: number; rankedAt: string };
};
export type ServerStatus = {
  configured: boolean;
  mode: string;
  databaseConfigured: boolean;
  capabilities: string[];
};
