import type { IncomingMessage, ServerResponse } from 'node:http';
import { waitUntil } from '@vercel/functions';
import { api } from '../api.ts';
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'https://backend.invalid');
  const path = url.searchParams.get('__route');
  if (path !== null) {
    url.searchParams.delete('__route');
    req.url = '/api/' + path + (url.search ? '?' + url.searchParams.toString() : '');
  }
  await api(req, res, (promise) => waitUntil(promise));
}
