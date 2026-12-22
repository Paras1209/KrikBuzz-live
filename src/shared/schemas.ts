import { z } from 'zod';
import {
  ASK_MAX_LEN,
  BUCKETS,
  CHAT_MAX_LEN,
  NAME_MAX_LEN,
  NAME_MIN_LEN,
  PASSWORD_MAX_LEN,
  PASSWORD_MIN_LEN,
} from './constants';

export const signupSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(254),
  password: z
    .string()
    .min(PASSWORD_MIN_LEN, `Password must be at least ${PASSWORD_MIN_LEN} characters`)
    .max(PASSWORD_MAX_LEN, `Password must be at most ${PASSWORD_MAX_LEN} characters`),
  name: z
    .string()
    .trim()
    .min(NAME_MIN_LEN, 'Enter your name')
    .max(NAME_MAX_LEN, `Name must be at most ${NAME_MAX_LEN} characters`),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(254),
  password: z.string().min(1, 'Enter your password').max(PASSWORD_MAX_LEN),
});

export const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(0).max(50),
  bucket: z.enum(BUCKETS),
});

export const chatSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(CHAT_MAX_LEN, `Message must be ${CHAT_MAX_LEN} characters or fewer`),
});

export const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Enter a question')
    .max(ASK_MAX_LEN, `Question must be ${ASK_MAX_LEN} characters or fewer`),
});

export const simulateSchema = z.object({
  balls: z.number().int().min(1).max(60).optional().default(1),
});

export const ballsQuerySchema = z.object({
  since: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? '0' : v))
    .refine((v) => /^\d+$/.test(v), 'since must be a non-negative integer')
    .transform((v) => Number(v)),
  limit: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? '1000' : v))
    .refine((v) => /^\d+$/.test(v), 'limit must be a positive integer')
    .transform((v) => Number(v)),
});

export const moderationResultSchema = z.object({
  allowed: z.boolean(),
  category: z.string().nullable(),
});

export const askIntentResultSchema = z.object({
  intent: z.enum([
    'CURRENT_SCORE',
    'RUN_RATE',
    'TOP_SCORER',
    'TOP_WICKET_TAKER',
    'PLAYER_STATS',
    'BOUNDARIES',
    'EXTRAS',
    'LAST_WICKET',
    'OVER_RUNS',
    'LEADERBOARD_TOP',
    'UNSUPPORTED',
  ]),
  playerName: z.string().nullable().optional(),
  over: z.number().int().min(0).max(50).nullable().optional(),
  boundaryType: z.enum(['four', 'six', 'all']).nullable().optional(),
  extraType: z.enum(['wide', 'no_ball', 'bye', 'leg_bye', 'all']).nullable().optional(),
});
