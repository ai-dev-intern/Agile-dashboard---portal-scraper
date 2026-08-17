/**
 * Cross-cutting request handling: auth on mutations, request validation helpers,
 * 404, and the global error handler.
 */

import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { API_KEY, IS_PRODUCTION } from './env.js';

const MUTATING = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/** Thrown by route handlers to produce a specific status instead of a 500. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}

/**
 * Wraps an async route handler so a rejected promise reaches the error handler
 * instead of hanging the request. Express 4 does not await handlers itself.
 */
export function asyncRoute(
  handler: (req: Request, res: Response) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res).catch(next);
  };
}

/** Rejects mutating requests that lack the shared secret, when one is configured. */
export function requireApiKey(req: Request, res: Response, next: NextFunction) {
  if (!API_KEY || !MUTATING.has(req.method)) return next();

  const provided = req.get('x-api-key');
  if (provided !== API_KEY) {
    return res.status(401).json({ success: false, error: 'Missing or invalid API key.' });
  }
  return next();
}

// ------------------------------------------------------------- validation

type FieldRule = {
  type: 'string' | 'number' | 'array' | 'boolean';
  required?: boolean;
  /** Reject empty/whitespace-only strings. */
  nonEmpty?: boolean;
  oneOf?: readonly string[];
};

export type Schema = Record<string, FieldRule>;

/**
 * Validates req.body against a small field schema and returns only the keys the
 * caller actually supplied, so PATCH handlers can distinguish "absent" from
 * "set to null". Throws HttpError(400) listing every problem at once.
 */
export function validateBody(body: unknown, schema: Schema): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object.');
  }

  const input = body as Record<string, unknown>;
  const problems: string[] = [];
  const clean: Record<string, unknown> = {};

  for (const [field, rule] of Object.entries(schema)) {
    const value = input[field];

    if (value === undefined) {
      if (rule.required) problems.push(`"${field}" is required`);
      continue;
    }

    if (rule.type === 'array') {
      if (!Array.isArray(value)) { problems.push(`"${field}" must be an array`); continue; }
    } else if (rule.type === 'number') {
      if (typeof value !== 'number' || Number.isNaN(value)) { problems.push(`"${field}" must be a number`); continue; }
    } else if (rule.type === 'boolean') {
      if (typeof value !== 'boolean') { problems.push(`"${field}" must be a boolean`); continue; }
    } else {
      // string — null is allowed through for nullable columns (e.g. assigneeId)
      if (value !== null && typeof value !== 'string') { problems.push(`"${field}" must be a string`); continue; }
      if (rule.nonEmpty && (value === null || value.trim() === '')) { problems.push(`"${field}" must not be empty`); continue; }
      if (rule.oneOf && value !== null && !rule.oneOf.includes(value)) {
        problems.push(`"${field}" must be one of: ${rule.oneOf.join(', ')}`);
        continue;
      }
    }

    clean[field] = value;
  }

  if (problems.length) throw new HttpError(400, problems.join('; '));
  return clean;
}

// ------------------------------------------------------- 404 + error handler

export function notFound(req: Request, res: Response) {
  res.status(404).json({ success: false, error: `No route for ${req.method} ${req.originalUrl}` });
}

/**
 * Logs the full error server-side and returns a safe message. In production the
 * client gets a correlation id rather than the underlying error text.
 */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ success: false, error: err.message });
  }

  // Prisma surfaces a known set of codes worth translating.
  const code = (err as { code?: string }).code;
  if (code === 'P2025') {
    return res.status(404).json({ success: false, error: 'Record not found.' });
  }
  if (code === 'P2002') {
    return res.status(409).json({ success: false, error: 'A record with that unique value already exists.' });
  }
  if (code === 'P2003') {
    return res.status(400).json({ success: false, error: 'Referenced record does not exist.' });
  }

  const correlationId = randomUUID();
  console.error(`[error ${correlationId}]`, err);

  res.status(500).json({
    success: false,
    error: IS_PRODUCTION ? 'Internal server error.' : (err as Error)?.message ?? 'Internal server error.',
    correlationId
  });
}
