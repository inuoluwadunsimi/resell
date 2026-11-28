export class UpstreamError extends Error {
  constructor(
    readonly service: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`${service} responded with ${status}`);
  }
}

/** JSON fetch with a timeout; non-2xx responses throw UpstreamError (status 0 = network/timeout). */
export async function fetchJson<T>(
  service: string,
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 10_000, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...rest.headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new UpstreamError(service, 0, error instanceof Error ? error.message : String(error));
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new UpstreamError(service, res.status, body);
  return body as T;
}
