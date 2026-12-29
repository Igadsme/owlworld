import type { ApiError } from '../../shared/protocol/api';

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** JSON over fetch. The session lives in an HttpOnly cookie, so nothing here ever sees a token. */
export async function api<T>(
  method: string,
  path: string,
  body?: unknown,
  timeoutMs = 12_000,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      signal: AbortSignal.timeout(timeoutMs),
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new RequestError(
      0,
      'offline',
      'The campus server did not answer. Check your connection and try again.',
    );
  }
  const type = response.headers.get('content-type') ?? '';
  const data: unknown = type.includes('application/json') ? await response.json() : null;
  // The server always answers in JSON. Pages and proxy errors mean there is no server here.
  if (data === null && response.status !== 204)
    throw new RequestError(0, 'offline', 'There is no campus server at this address.');
  if (!response.ok) {
    const error = (data ?? {}) as Partial<ApiError>;
    throw new RequestError(
      response.status,
      error.error ?? 'error',
      error.message ?? 'Something went wrong. Please try again.',
      error.fields,
    );
  }
  return data as T;
}

export const get = <T>(path: string): Promise<T> => api<T>('GET', path);
export const post = <T = unknown>(path: string, body: unknown = {}): Promise<T> =>
  api<T>('POST', path, body);
export const put = <T = unknown>(path: string, body: unknown): Promise<T> =>
  api<T>('PUT', path, body);
export const del = <T = unknown>(path: string): Promise<T> => api<T>('DELETE', path);
