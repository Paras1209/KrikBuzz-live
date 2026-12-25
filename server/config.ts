import crypto from 'node:crypto';
import {
  ASK_TIMEOUT_MS,
  COMMENTARY_TIMEOUT_MS,
  MAX_OVERS_PER_INNINGS,
  MODERATION_TIMEOUT_MS,
  SIM_DEFAULT_INTERVAL_MS,
  SIM_DEFAULT_OVERS,
  SIM_ENABLED_DEFAULT,
  SIM_MAX_INTERVAL_MS,
  SIM_MIN_INTERVAL_MS,
} from '../src/shared/constants';

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  adminEmail: string | null;
  adminPassword: string | null;
  corsOrigins: string[];
  geminiApiKey: string | null;
  geminiModel: string;
  nvidiaApiKey: string | null;
  nvidiaCommentaryModel: string;
  nvidiaCommentaryFallbackModel: string;
  nvidiaSummaryModel: string;
  nvidiaSafetyModel: string;
  nvidiaDecisionModel: string;
  commentaryTimeoutMs: number;
  moderationTimeoutMs: number;
  askTimeoutMs: number;
  simEnabled: boolean;
  simBallIntervalMs: number;
  simOversPerInnings: number;
  simSeed: string | null;
  dbPath: string;
}

function parseIntInRange(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    console.warn(
      JSON.stringify({
        event: 'config_warning',
        var: name,
        value: raw,
        expected: `${min}..${max}`,
        fallback,
      })
    );
    return fallback;
  }
  return parsed;
}

// Ephemeral fallback avoids committing or hardcoding a JWT signing secret.
const ephemeralJwtSecret = crypto.randomBytes(32).toString('hex');

export function loadConfig(): ServerConfig {
  const port = parseIntInRange('PORT', process.env.PORT, 3000, 1, 65535);
  const simBallIntervalMs = parseIntInRange(
    'SIM_BALL_INTERVAL_MS',
    process.env.SIM_BALL_INTERVAL_MS,
    SIM_DEFAULT_INTERVAL_MS,
    SIM_MIN_INTERVAL_MS,
    SIM_MAX_INTERVAL_MS
  );
  const simOversPerInnings = parseIntInRange(
    'SIM_OVERS_PER_INNINGS',
    process.env.SIM_OVERS_PER_INNINGS,
    SIM_DEFAULT_OVERS,
    1,
    MAX_OVERS_PER_INNINGS
  );

  const corsRaw = process.env.CORS_ORIGINS ?? '';
  const corsOrigins = corsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const jwtSecretEnv = process.env.JWT_SECRET?.trim();
  const jwtSecret = jwtSecretEnv && jwtSecretEnv.length >= 16 ? jwtSecretEnv : ephemeralJwtSecret;

  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || null;
  const adminPassword = process.env.ADMIN_PASSWORD || null;
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || null;
  const geminiModel = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
  const nvidiaApiKey = process.env.NVIDIA_API_KEY?.trim() || null;
  const nvidiaCommentaryModel =
    process.env.NVIDIA_COMMENTARY_MODEL?.trim() || 'nvidia/nemotron-3.5-lightning-30b-a3b';
  const nvidiaCommentaryFallbackModel =
    process.env.NVIDIA_COMMENTARY_FALLBACK_MODEL?.trim() || 'nvidia/nemotron-3.5-bolt-e4b';
  const nvidiaSummaryModel =
    process.env.NVIDIA_SUMMARY_MODEL?.trim() || 'nvidia/nemotron-3.5-super-vl-120b-a12b';
  const nvidiaSafetyModel =
    process.env.NVIDIA_SAFETY_MODEL?.trim() || 'nvidia/llama-3.1-nemotron-safety-guard-8b-v3';
  const nvidiaDecisionModel =
    process.env.NVIDIA_DECISION_MODEL?.trim() || 'nvidia/nemotron-3.5-decision-8b';

  return {
    port,
    nodeEnv: process.env.NODE_ENV ?? 'development',
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || '24h',
    adminEmail,
    adminPassword,
    corsOrigins,
    geminiApiKey,
    geminiModel,
    nvidiaApiKey,
    nvidiaCommentaryModel,
    nvidiaCommentaryFallbackModel,
    nvidiaSummaryModel,
    nvidiaSafetyModel,
    nvidiaDecisionModel,
    commentaryTimeoutMs: parseIntInRange(
      'COMMENTARY_TIMEOUT_MS',
      process.env.COMMENTARY_TIMEOUT_MS,
      COMMENTARY_TIMEOUT_MS,
      500,
      15_000
    ),
    moderationTimeoutMs: parseIntInRange(
      'MODERATION_TIMEOUT_MS',
      process.env.MODERATION_TIMEOUT_MS,
      MODERATION_TIMEOUT_MS,
      500,
      10_000
    ),
    askTimeoutMs: parseIntInRange(
      'ASK_TIMEOUT_MS',
      process.env.ASK_TIMEOUT_MS,
      ASK_TIMEOUT_MS,
      1000,
      20_000
    ),
    simEnabled:
      process.env.SIM_ENABLED === undefined || process.env.SIM_ENABLED.trim() === ''
        ? SIM_ENABLED_DEFAULT
        : process.env.SIM_ENABLED.toLowerCase() !== 'false',
    simBallIntervalMs,
    simOversPerInnings,
    simSeed: process.env.SIM_SEED?.trim() || null,
    dbPath: process.env.SQLITE_PATH?.trim() || 'krikbuzz.sqlite',
  };
}
