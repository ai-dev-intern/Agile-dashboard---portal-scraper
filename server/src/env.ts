/**
 * Loads environment variables before anything else imports them.
 *
 * ESM hoists all `import` statements above executable code, so calling
 * dotenv.config() inside index.ts ran *after* db.ts had already instantiated
 * PrismaClient. Importing this module first guarantees process.env is populated
 * before any consumer reads it.
 */

import dotenv from 'dotenv';

dotenv.config();

export const PORT = Number(process.env.PORT) || 3001;

/**
 * Comma-separated list of origins allowed to call the API.
 * Defaults to the local Vite dev server when unset.
 */
export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

/**
 * Optional shared secret. When set, every mutating request (POST/PATCH/PUT/DELETE)
 * must send it as `x-api-key`. Left unset the API stays open, which is only
 * acceptable for local development — see README.
 */
export const API_KEY = process.env.API_KEY?.trim() || '';

export const IS_PRODUCTION = process.env.NODE_ENV === 'production';
