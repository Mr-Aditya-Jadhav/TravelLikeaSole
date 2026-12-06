import { createHash } from 'node:crypto';
import { safeUrl } from './security.ts';
import { referenceOnly, broadPage } from './sources.ts';
import type { ExtractedCandidate } from './research-schema.ts';
import type { WebPage } from './providers/contracts.ts';
import type { Candidate, Evidence } from '../src/lib/research.ts';
const normalize = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const contains = (text: string, value: string) => normalize(text).includes(normalize(value));
export const sourceId = (page: WebPage) =>
  createHash('sha256')
    .update(page.url + '|' + page.retrievedAt)
    .digest('hex')
    .slice(0, 32);
export function pageEvidence(page: WebPage): Evidence {
  return {
    id: sourceId(page),
    url: page.url,
    title: page.title,
    excerpt: page.text.slice(0, 650),
    retrievedAt: page.retrievedAt,
    publishedAt: page.publishedAt,
    publicationDateKind: page.publishedAt ? 'provider_estimate' : null,
    category: page.category,
    source: 'Fetch',
    sourceType: page.sourceType,
  };
}
function numberIn(text: string, value: number) {
  return [...text.replace(/,(?=\d{3}(?:\D|$))/g, '').matchAll(/-?\d+(?:\.\d+)?/g)].some(
    (m) => Number(m[0]) === value,
  );
}
function minutesIn(text: string, value: number) {
  return (
    new RegExp('\\b' + value + '\\s*(?:minutes?|mins?|分)\\b', 'i').test(text) ||
    (value % 60 === 0 &&
      new RegExp('\\b' + value / 60 + '\\s*(?:hours?|hrs?|時間)', 'i').test(text))
  );
}
export function timeIn(text: string, value: string) {
  return [...text.matchAll(/(?:^|[^\d])(\d{1,2}):(\d{2})\s*(am|pm)?/gi)].some((m) => {
    let hour = Number(m[1]);
    if (m[3]) hour = (hour % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
    return `${String(hour).padStart(2, '0')}:${m[2]}` === value;
  });
}
export function dateIn(text: string, date: string) {
  const [y, m, d] = date.split('-').map(Number);
  if (
    !Number.isFinite(Date.parse(date)) ||
    new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) !== date
  )
    return false;
  const month = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ][m - 1];
  return (
    contains(text, date) ||
    contains(text, `${y}/${m}/${d}`) ||
    contains(text, `${y}年${m}月${d}日`) ||
    new RegExp(
      `(?:${month}(?:\\s+|\\s*[,./-]\\s*)0?${d}(?:st|nd|rd|th)?(?:\\s*[,]?\\s*)${y}|0?${d}\\s+${month}\\s+${y})`,
      'i',
    ).test(text)
  );
}
const currencyPattern: Record<string, RegExp> = {
  JPY: /\bJPY\b|円/,
  INR: /\bINR\b|₹/,
  USD: /\bUSD\b|US\$/,
  EUR: /\bEUR\b|€/,
  GBP: /\bGBP\b|£/,
  IDR: /\bIDR\b|\bRp\b/,
};
// A model-supplied citation is insufficient: the quote must be present in a retrieved
// page, and the claimed value must occur with the corresponding units/labels.
export function groundCandidate(
  raw: ExtractedCandidate,
  pages: WebPage[],
  requestedCurrency: string,
): Candidate | null {
  const canonical = safeUrl(raw.url),
    own = pages.find((p) => p.url === canonical);
  if (!canonical || !own || referenceOnly(own.title, own.url) || broadPage(raw.name)) return null;
  const fieldEvidence: NonNullable<Candidate['fieldEvidence']> = {};
  const quote = (field: string, valueCheck: (text: string) => boolean) => {
    for (const fact of raw.facts.filter((f) => f.field === field)) {
      const page = pages.find((p) => p.url === safeUrl(fact.sourceUrl));
      if (
        !page ||
        (!contains(page.text, raw.name) && page !== own) ||
        !contains(page.text, fact.quote) ||
        !valueCheck(fact.quote)
      )
        continue;
      (fieldEvidence[field] ??= []).push({
        evidenceId: sourceId(page),
        quote: fact.quote,
        verification: 'reported',
      });
      return fact.quote;
    }
    return null;
  };
  const name = quote('name', (s) => contains(s, raw.name));
  if (!name) return null;
  const location =
    raw.location && quote('location', (s) => contains(s, raw.location!)) ? raw.location : null;
  const durationMinutes =
    raw.durationMinutes !== null &&
    quote('durationMinutes', (s) => minutesIn(s, raw.durationMinutes!))
      ? raw.durationMinutes
      : null;
  const walkingMinutes =
    raw.walkingMinutes !== null &&
    quote('walkingMinutes', (s) => /walk|徒歩|歩行/i.test(s) && minutesIn(s, raw.walkingMinutes!))
      ? raw.walkingMinutes
      : null;
  const stepFree =
    raw.stepFree !== null &&
    quote('stepFree', (s) =>
      raw.stepFree === true
        ? /step[- ]free|wheelchair accessible|barrier[- ]free|車椅子対応|バリアフリー/i.test(s) &&
          !/not |no |not fully|not accessible/i.test(s)
        : /not wheelchair accessible|no step[- ]free|stairs only|not step[- ]free/i.test(s),
    )
      ? raw.stepFree
      : null;
  const diets = raw.diets.filter(
    (d) =>
      ['vegetarian', 'vegan', 'jain'].includes(d.toLowerCase()) &&
      quote(
        'diets',
        (s) =>
          new RegExp(
            `(?:pure|100%|fully|entirely)\\s+${d}|${d}[- ]friendly|${d}\\s+(?:menu|options|restaurant|dishes|food)`,
            'i',
          ).test(s) && !/\bno\b|\bnot\b|unavailable|without/i.test(s),
      ),
  );
  const time = (field: 'opensAt' | 'closesAt') =>
    raw[field] && quote(field, (s) => timeIn(s, raw[field]!)) ? raw[field] : null;
  const date = raw.date && quote('date', (s) => dateIn(s, raw.date!)) ? raw.date : null;
  const currency =
    raw.currency &&
    currencyPattern[raw.currency] &&
    quote('currency', (s) => currencyPattern[raw.currency!].test(s))
      ? raw.currency
      : null;
  const amount =
    raw.amount !== null &&
    currency &&
    quote('amount', (s) => numberIn(s, raw.amount!) && currencyPattern[currency].test(s))
      ? raw.amount
      : null;
  const unit =
    raw.priceUnit &&
    quote('priceUnit', (s) =>
      raw.priceUnit === 'person'
        ? /per person|per adult|\/person|一人|大人/i.test(s)
        : raw.priceUnit === 'room_night'
          ? /room/i.test(s) && /per night|\/night|一泊/i.test(s)
          : /per group|group total|group price/i.test(s),
    )
      ? raw.priceUnit
      : 'unknown';
  const taxes =
    raw.taxesIncluded !== null &&
    quote('taxesIncluded', (s) =>
      raw.taxesIncluded
        ? /tax(?:es)? included|including tax|税込/i.test(s) && !/not included|excluding/i.test(s)
        : /tax(?:es)? (?:not included|excluded)|excluding tax|税別/i.test(s),
    )
      ? raw.taxesIncluded
      : null;
  const latitude =
    raw.latitude !== null &&
    quote('latitude', (s) => numberIn(s, raw.latitude!) && /latitude|lat\b|座標|緯度/i.test(s))
      ? raw.latitude
      : null;
  const longitude =
    raw.longitude !== null &&
    quote(
      'longitude',
      (s) => numberIn(s, raw.longitude!) && /longitude|lon\b|lng\b|座標|経度/i.test(s),
    )
      ? raw.longitude
      : null;
  const description = quote('description', () => true) || name;
  const hikingDifficulty =
    raw.hikingDifficulty &&
    quote('hikingDifficulty', (s) => new RegExp('\\b' + raw.hikingDifficulty + '\\b', 'i').test(s))
      ? raw.hikingDifficulty
      : null;
  const amenities = raw.amenities.filter((a) => quote('amenities', (s) => contains(s, a)));
  const opensAt = time('opensAt'),
    closesAt = time('closesAt');
  return {
    id: createHash('sha256')
      .update(canonical + '|' + normalize(raw.name))
      .digest('hex')
      .slice(0, 32),
    name: raw.name,
    hikingDifficulty,
    amenities,
    category: raw.category,
    description,
    url: canonical,
    evidenceIds: [
      ...new Set(
        Object.values(fieldEvidence)
          .flat()
          .map((f) => f.evidenceId),
      ),
    ],
    fieldEvidence,
    durationMinutes,
    walkingMinutes,
    stepFree,
    diets,
    location,
    opensAt,
    closesAt,
    date,
    coordinates: latitude !== null && longitude !== null ? { latitude, longitude } : null,
    price: {
      amount,
      currency: currency || requestedCurrency,
      unit: amount === null ? 'unknown' : unit,
      status: amount === null ? 'unknown' : 'observed_generic',
      taxesIncluded: taxes,
    },
    gaps: [
      ...raw.gaps,
      ...(!location ? ['Location is unverified.'] : []),
      ...(amount === null ? ['Price is unknown.'] : []),
      'Facts are source-reported; confirm consequential details directly.',
    ],
    source: 'Agent',
  };
}
