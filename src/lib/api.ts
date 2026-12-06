import type { Trip, TripInput, TravelStyle } from './planner';
import type { SavedProfile, ServerStatus } from './research';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 0, code = 'CONNECTION') {
    super(message);
    this.status = status;
    this.code = code;
  }
}
let bootstrap: Promise<ServerStatus> | null = null;
let sessionRevision = 0;
async function request<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  if (path !== '/status') await getStatus();
  const revision = sessionRevision;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new ApiError(
      'Could not reach the app server. Check your connection and try again. Your selections are still here.',
    );
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError(
      'The server returned an unreadable response. Please refresh the page.',
      response.status,
    );
  }
  if (revision !== sessionRevision)
    throw new ApiError('Your browser profile changed. Please retry.', 409, 'SESSION_CHANGED');
  if (!response.ok) {
    const error = payload as { error?: string; code?: string };
    throw new ApiError(
      error.error || 'The request could not be completed.',
      response.status,
      error.code,
    );
  }
  return payload as T;
}
function getStatus() {
  if (!bootstrap)
    bootstrap = request<ServerStatus>('/status').catch((error) => {
      bootstrap = null;
      throw error;
    });
  return bootstrap;
}
export const api = {
  status: getStatus,
  profile: async () => (await request<{ profile: SavedProfile }>('/profile')).profile,
  saveProfile: async (data: {
    name: string | null;
    preferences: TravelStyle;
    consent: true;
    version: number;
  }) => (await request<{ profile: SavedProfile }>('/profile', 'PUT', data)).profile,
  requestEmail: (email: string, purpose: 'recover' | 'link') =>
    request<{ challengeId: string; message: string }>('/profile/email/request', 'POST', {
      email,
      purpose,
    }),
  confirmEmail: async (email: string, challengeId: string, code: string) => {
    const result = await request<{ profile: SavedProfile }>('/profile/email/confirm', 'POST', {
      email,
      challengeId,
      code,
    });
    sessionRevision++;
    bootstrap = null;
    return result.profile;
  },
  deleteMyData: async () => {
    await request('/my-data', 'DELETE', { confirm: true });
    sessionRevision++;
    bootstrap = null;
  },

  createTrip: async (
    input: TripInput,
    style: TravelStyle,
    requestId: string,
    turnstileToken?: string,
  ) =>
    (await request<{ trip: Trip }>('/trips', 'POST', { input, style, requestId, turnstileToken }))
      .trip,
  listTrips: async () => (await request<{ trips: Trip[] }>('/trips')).trips,
  getTrip: async (id: string) => (await request<{ trip: Trip }>(`/trips/${id}`)).trip,
  editTrip: async (id: string, data: Record<string, unknown>) =>
    (await request<{ trip: Trip }>(`/trips/${id}`, 'PATCH', data)).trip,
  deleteTrip: (id: string) => request(`/trips/${id}`, 'DELETE', {}),
  cancel: async (id: string) =>
    (await request<{ trip: Trip }>(`/trips/${id}/cancel`, 'POST', {})).trip,
  retry: async (id: string, turnstileToken?: string, retryId?: string) =>
    (await request<{ trip: Trip }>(`/trips/${id}/research`, 'POST', { turnstileToken, retryId }))
      .trip,
};
