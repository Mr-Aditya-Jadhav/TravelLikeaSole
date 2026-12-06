import { z } from 'zod';

const short = z.string().trim().max(200);
export const styleSchema = z.object({
  mobility: z
    .object({
      maxWalkingMinutesPerDay: z.number().int().min(1).max(720).nullable(),
      maxContinuousWalkingMinutes: z.number().int().min(1).max(720).nullable(),
      stairs: z.enum(['avoid', 'okay', 'unknown']),
      stepFreeRequired: z.boolean(),
      hikingDifficulty: z.enum(['easy', 'moderate', 'hard']).nullable(),
      maxHikingMinutes: z.number().int().min(1).max(720).nullable(),
    })
    .optional(),
  foodSafety: z
    .object({
      allergies: z.array(z.string().trim().min(1).max(100)).max(15),
      exclusions: z.array(z.string().trim().min(1).max(100)).max(15),
    })
    .optional(),
  stayRequirements: z.array(z.string().trim().max(100)).max(15).optional(),
  excludedExperiences: z.array(z.string().trim().max(100)).max(15).optional(),
  pace: z.enum(['', 'Peaceful', 'Balanced', 'Packed']),
  atmosphere: z.enum(['', 'Quiet spaces', 'A mix', 'Meet people']),
  walking: z.enum(['', 'Minimal walking', 'Easy walks', 'Long walks', 'Hikes']),
  interests: z
    .array(
      z.enum([
        'Nature',
        'Culture',
        'Food',
        'Beaches',
        'Photography',
        'Wellness',
        'Temples',
        'Nightlife',
        'Shopping',
      ]),
    )
    .max(9),
  food: z.enum(['', 'No preference', 'Vegetarian', 'Vegan', 'Jain', 'Nonvegetarian', 'Flexible']),
  stay: z.enum(['', 'Hostel', 'Simple private room', 'Boutique', 'Luxury']),
  restrictions: z.string().max(2000),
  notes: z.string().max(2000),
});
export const inputSchema = z.object({
  adults: z.number().int().min(1).max(20).optional(),
  children: z.number().int().min(0).max(19).optional(),
  contingencyPercent: z.number().min(0).max(30).optional(),
  fixedCommitments: z
    .array(
      z.object({
        id: z.uuid(),
        title: z.string().trim().min(1).max(150),
        day: z.number().int().min(1).max(30),
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      }),
    )
    .max(30)
    .optional(),
  destination: short.min(2),
  origin: short,
  dateMode: z.enum(['exact', 'flexible']),
  startDate: z.string().max(10),
  endDate: z.string().max(10),
  duration: z.number().int().min(1).max(30),
  party: z.enum(['Solo', 'Couple', 'Friends', 'Family']),
  travelers: z.number().int().min(1).max(20),
  budget: z
    .string()
    .max(20)
    .refine(
      (x) => Number.isFinite(Number(x)) && Number(x) > 0 && Number(x) <= 1e10,
      'Enter a valid budget',
    ),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP', 'IDR', 'JPY']),
  basis: z.enum(['per person', 'whole group']),
  transportIncluded: z.boolean(),
  rooms: z.number().int().min(1).max(20).default(1),
  arrivalTime: z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).optional(),
  departureTime: z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).optional(),
});
export const createTripSchema = z.object({
  turnstileToken: z.string().max(2048).optional(),
  input: inputSchema,
  style: styleSchema,
  requestId: z.string().uuid(),
});
export const editSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('optimize'), version: z.number().int() }),
  z.object({
    action: z.literal('lock'),
    version: z.number().int(),
    day: z.number().int().min(0).max(29),
    itemId: short,
    locked: z.boolean(),
  }),
  z.object({
    action: z.literal('swap'),
    version: z.number().int(),
    day: z.number().int().min(0).max(29),
    itemId: short,
  }),
  z.object({
    action: z.literal('quiet'),
    version: z.number().int(),
    day: z.number().int().min(0).max(29),
  }),
  z.object({ action: z.literal('save'), version: z.number().int() }),
  z.object({
    action: z.literal('reduce_cost'),
    version: z.number().int(),
    day: z.number().int().min(0).max(29),
  }),
]);
