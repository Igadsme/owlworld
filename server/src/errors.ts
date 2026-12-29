/** An expected failure with a message that is safe to show to players. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, fields?: Record<string, string>): AppError =>
  new AppError(400, 'bad-request', message, fields);
export const unauthorized = (message = 'Please sign in.'): AppError =>
  new AppError(401, 'unauthorized', message);
export const forbidden = (message = 'You cannot do that.'): AppError =>
  new AppError(403, 'forbidden', message);
export const notFound = (message = 'Not found.'): AppError =>
  new AppError(404, 'not-found', message);
export const conflict = (message: string, fields?: Record<string, string>): AppError =>
  new AppError(409, 'conflict', message, fields);
export const tooMany = (message = 'Too many attempts. Wait a little and try again.'): AppError =>
  new AppError(429, 'rate-limited', message);

/** Postgres unique_violation, wrapped or not. */
export function isUniqueViolation(error: unknown): boolean {
  for (let current = error; current instanceof Error; current = current.cause)
    if ('code' in current && current.code === '23505') return true;
  return false;
}
