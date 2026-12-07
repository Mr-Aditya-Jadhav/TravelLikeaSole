import { z } from 'zod';
export const factField = z.enum([
  'name',
  'description',
  'location',
  'latitude',
  'longitude',
  'durationMinutes',
  'walkingMinutes',
  'stepFree',
  'diets',
  'opensAt',
  'closesAt',
  'date',
  'amount',
  'currency',
  'priceUnit',
  'taxesIncluded',
  'hikingDifficulty',
  'amenities',
]);
export const groundedCandidate = z.strictObject({
  hikingDifficulty: z.enum(['easy', 'moderate', 'hard']).nullable(),
  amenities: z.array(z.string().max(100)).max(12),
  name: z.string().min(2).max(200),
  category: z.enum(['attraction', 'food', 'stay', 'transport', 'event']),
  description: z.string().max(800),
  url: z.url(),
  location: z.string().max(200).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  durationMinutes: z.number().int().min(1).max(720).nullable(),
  walkingMinutes: z.number().int().min(0).max(720).nullable(),
  stepFree: z.boolean().nullable(),
  diets: z.array(z.string().max(30)).max(8),
  opensAt: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable(),
  closesAt: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  amount: z.number().nonnegative().nullable(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  priceUnit: z.enum(['person', 'room_night', 'group']).nullable(),
  taxesIncluded: z.boolean().nullable(),
  facts: z
    .array(
      z.strictObject({ field: factField, sourceUrl: z.url(), quote: z.string().min(2).max(600) }),
    )
    .max(35),
  gaps: z.array(z.string().max(250)).max(12),
});
export const researchResult = z.strictObject({
  candidates: z.array(groundedCandidate).max(8),
  gaps: z.array(z.string().max(250)).max(15),
});
export type ExtractedCandidate = z.infer<typeof groundedCandidate>;
export function strictSchema(schema: z.ZodType) {
  const { $schema, ...json } = z.toJSONSchema(schema, { target: 'draft-7' });
  // OpenAI documents a narrower format set than general JSON Schema. Keep the
  // full Zod validators at runtime; omit unsupported wire keywords, including URI.
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(
            ([key, item]) =>
              key !== 'minLength' && key !== 'maxLength' && !(key === 'format' && item === 'uri'),
          )
          .map(([key, item]) => [key, walk(item)]),
      );
    return value;
  };
  return walk(json) as Record<string, unknown>;
}
export const researchJsonSchema = strictSchema(researchResult);
