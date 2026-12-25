import { GoogleGenAI } from '@google/genai';
import type { ZodType } from 'zod';

export interface LlmClient {
  isEnabled(): boolean;
  generateText(args: {
    system: string;
    prompt: string;
    timeoutMs: number;
    priority?: 'interactive' | 'background';
  }): Promise<string>;
  generateJson<T>(args: {
    system: string;
    prompt: string;
    timeoutMs: number;
    schema: ZodType<T>;
    jsonSchema: Record<string, unknown>;
    priority?: 'interactive' | 'background';
  }): Promise<T>;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`LLM timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

const MINIMAL_THINKING_MODELS = new Set(['gemini-3.5-flash-lite', 'gemini-helium']);

function extractStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number') return status;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (/\b429\b|rate limit|resource_exhausted/i.test(msg)) return 429;
  return undefined;
}

function extractRetryDelayMs(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err);
  const m = msg.match(/retry in\s+(\d+(?:\.\d+)?)\s*s/i);
  if (m?.[1]) {
    const ms = Math.ceil(Number(m[1]) * 1000);
    return Math.min(60_000, Math.max(2_000, ms));
  }
  return 15_000;
}

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  return (
    msg.startsWith('LLM timeout') ||
    /timeout|timed out|aborted/i.test(msg) ||
    name === 'AbortError' ||
    name === 'TimeoutError'
  );
}

function logLlmError(
  model: string,
  kind: 'text' | 'json',
  priority: 'interactive' | 'background',
  err: unknown
): void {
  const status = extractStatus(err);
  const msg = err instanceof Error ? err.message : String(err);
  const isTimeout = isTimeoutError(err);
  const payload = JSON.stringify({
    event: priority === 'background' && (isTimeout || status === 429) ? 'llm_background_fallback' : 'llm_error',
    model,
    kind,
    priority,
    status,
    reason: isTimeout ? 'timeout' : status === 429 ? 'rate_limited' : 'upstream_error',
    message: msg.slice(0, 180),
  });
  if (priority === 'background' && (isTimeout || status === 429)) {
    console.info(payload);
  } else {
    console.warn(payload);
  }
}

export class GeminiLlmClient implements LlmClient {
  private readonly ai: GoogleGenAI | null;
  private readonly model: string;
  private backgroundCooldownUntil = 0;

  constructor(apiKey: string | null, model: string = DEFAULT_GEMINI_MODEL) {
    this.model = model.trim() || DEFAULT_GEMINI_MODEL;
    this.ai = apiKey
      ? new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: { 'User-Agent': 'aistudio-build' },
            // Disable SDK default 5x retries so 429s fail fast instead of amplifying quota burn and stalling requests.
            retryOptions: { attempts: 1 },
          },
        })
      : null;
  }

  isEnabled(): boolean {
    return this.ai !== null;
  }

  getModel(): string {
    return this.model;
  }

  isBackgroundCoolingDown(): boolean {
    return Date.now() < this.backgroundCooldownUntil;
  }

  private recordError(priority: 'interactive' | 'background', err: unknown): void {
    if (extractStatus(err) === 429) {
      const delayMs = extractRetryDelayMs(err);
      this.backgroundCooldownUntil = Math.max(this.backgroundCooldownUntil, Date.now() + delayMs);
    }
    void priority;
  }

  private generationConfig(): { thinking_level: 'minimal' } | undefined {
    return MINIMAL_THINKING_MODELS.has(this.model) ? { thinking_level: 'minimal' } : undefined;
  }

  async generateText(args: {
    system: string;
    prompt: string;
    timeoutMs: number;
    priority?: 'interactive' | 'background';
  }): Promise<string> {
    if (!this.ai) {
      throw new Error('GEMINI_API_KEY not configured');
    }
    const priority = args.priority ?? 'interactive';
    if (priority === 'background' && this.isBackgroundCoolingDown()) {
      throw new Error('Background LLM cooling down after rate limit');
    }

    const generationConfig = this.generationConfig();
    const call = this.ai.interactions.create(
      {
        model: this.model,
        input: args.prompt,
        system_instruction: args.system,
        ...(generationConfig ? { generation_config: generationConfig } : {}),
        store: false,
      },
      { timeout_ms: args.timeoutMs }
    );

    try {
      const interaction = await withTimeout(call, args.timeoutMs + 250);
      const text = interaction.output_text?.trim();
      if (!text) {
        throw new Error('Empty LLM text output');
      }
      return text;
    } catch (err) {
      this.recordError(priority, err);
      logLlmError(this.model, 'text', priority, err);
      throw err;
    }
  }

  async generateJson<T>(args: {
    system: string;
    prompt: string;
    timeoutMs: number;
    schema: ZodType<T>;
    jsonSchema: Record<string, unknown>;
    priority?: 'interactive' | 'background';
  }): Promise<T> {
    if (!this.ai) {
      throw new Error('GEMINI_API_KEY not configured');
    }
    const priority = args.priority ?? 'interactive';
    if (priority === 'background' && this.isBackgroundCoolingDown()) {
      throw new Error('Background LLM cooling down after rate limit');
    }

    const generationConfig = this.generationConfig();
    const call = this.ai.interactions.create(
      {
        model: this.model,
        input: args.prompt,
        system_instruction: args.system,
        ...(generationConfig ? { generation_config: generationConfig } : {}),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: args.jsonSchema,
        },
        store: false,
      },
      { timeout_ms: args.timeoutMs }
    );

    try {
      const interaction = await withTimeout(call, args.timeoutMs + 250);
      const raw = interaction.output_text?.trim();
      if (!raw) {
        throw new Error('Empty LLM JSON output');
      }
      const parsed: unknown = JSON.parse(raw);
      return args.schema.parse(parsed);
    } catch (err) {
      this.recordError(priority, err);
      logLlmError(this.model, 'json', priority, err);
      throw err;
    }
  }
}
