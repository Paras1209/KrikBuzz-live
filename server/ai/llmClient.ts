import { GoogleGenAI } from '@google/genai';
import type { ZodType } from 'zod';

export interface LlmClient {
  isEnabled(): boolean;
  generateText(args: {
    system: string;
    prompt: string;
    timeoutMs: number;
  }): Promise<string>;
  generateJson<T>(args: {
    system: string;
    prompt: string;
    timeoutMs: number;
    schema: ZodType<T>;
    jsonSchema: Record<string, unknown>;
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

export class GeminiLlmClient implements LlmClient {
  private readonly ai: GoogleGenAI | null;

  constructor(apiKey: string | null) {
    this.ai = apiKey
      ? new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        })
      : null;
  }

  isEnabled(): boolean {
    return this.ai !== null;
  }

  async generateText(args: {
    system: string;
    prompt: string;
    timeoutMs: number;
  }): Promise<string> {
    if (!this.ai) {
      throw new Error('GEMINI_API_KEY not configured');
    }

    const call = this.ai.interactions.create({
      model: 'gemini-helium',
      input: args.prompt,
      system_instruction: args.system,
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    const interaction = await withTimeout(call, args.timeoutMs);
    const text = interaction.output_text?.trim();
    if (!text) {
      throw new Error('Empty LLM text output');
    }
    return text;
  }

  async generateJson<T>(args: {
    system: string;
    prompt: string;
    timeoutMs: number;
    schema: ZodType<T>;
    jsonSchema: Record<string, unknown>;
  }): Promise<T> {
    if (!this.ai) {
      throw new Error('GEMINI_API_KEY not configured');
    }

    const call = this.ai.interactions.create({
      model: 'gemini-helium',
      input: args.prompt,
      system_instruction: args.system,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: args.jsonSchema,
      },
      store: false,
    });

    const interaction = await withTimeout(call, args.timeoutMs);
    const raw = interaction.output_text?.trim();
    if (!raw) {
      throw new Error('Empty LLM JSON output');
    }
    const parsed: unknown = JSON.parse(raw);
    return args.schema.parse(parsed);
  }
}
