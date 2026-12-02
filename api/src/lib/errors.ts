import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';

export type FieldErrors = Record<string, string>;

/**
 * Every API error has the same JSON shape:
 *   { error: { code, message, fields?, details? } }
 * `fields` maps a form field name to the message shown under it.
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code = 'ERROR',
    public readonly fields?: FieldErrors,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export function zodFields(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '_');
    out[key] ??= issue.message;
  }
  return out;
}

export const validationError = (fields: FieldErrors) =>
  new HttpError(400, 'Please fix the highlighted fields', 'VALIDATION', fields);

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, `No route for ${req.method} ${req.originalUrl}`, 'NOT_FOUND'));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const send = (status: number, code: string, message: string, extra: object = {}) =>
    res.status(status).json({ error: { code, message, ...extra } });

  if (err instanceof HttpError) {
    return void send(err.status, err.code, err.message, { fields: err.fields, details: err.details });
  }
  if (err instanceof ZodError) {
    return void send(400, 'VALIDATION', 'Please fix the highlighted fields', { fields: zodFields(err) });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return void send(409, 'DUPLICATE', 'A record with this code already exists');
    if (err.code === 'P2003') return void send(409, 'IN_USE', 'Other records still refer to this one');
    if (err.code === 'P2025') return void send(404, 'NOT_FOUND', 'Record not found');
  }
  if (err instanceof Prisma.PrismaClientInitializationError) {
    console.error(err.message);
    return void send(503, 'DB_UNAVAILABLE', 'The database is not reachable. Is MySQL (WAMP) running?');
  }
  if (err?.type === 'entity.parse.failed') return void send(400, 'BAD_JSON', 'The request body is not valid JSON');

  console.error(err);
  send(500, 'INTERNAL', 'Something went wrong on the server');
};
