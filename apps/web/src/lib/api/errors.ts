export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(errorMessage(body) ?? `Request failed (${status})`);
  }

  get code(): string | undefined {
    const body = this.body as { errorCode?: unknown } | null;
    return typeof body?.errorCode === 'string' ? body.errorCode : undefined;
  }

  field<T>(key: string): T | undefined {
    return (this.body as Record<string, T> | null)?.[key];
  }
}

/** Pulls a human-readable message out of a Nest error body. */
function errorMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const { message } = body as { message?: unknown };
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) {
    const first: unknown = message[0];
    if (typeof first === 'string') return first;
    if (first && typeof first === 'object' && 'message' in first) return String(first.message);
  }
  return undefined;
}

export function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Check your connection and try again.';
}
