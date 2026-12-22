import type { ErrorCode } from '../src/shared/types';

export class AppError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;
  public readonly details?: Array<{ path: string; issue: string }>;
  public readonly retryAfterSec?: number;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    opts?: {
      details?: Array<{ path: string; issue: string }>;
      retryAfterSec?: number;
    }
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = opts?.details;
    this.retryAfterSec = opts?.retryAfterSec;
  }
}
