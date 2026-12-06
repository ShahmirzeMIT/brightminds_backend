import type { RequestHandler } from 'express';
import type { ZodSchema } from 'zod';
import { ApiError } from '../utils/api-error';

export const validate = (schema: ZodSchema, source: 'body' | 'query' = 'body'): RequestHandler => (req, _res, next) => {
  const r = schema.safeParse(req[source]);
  if (!r.success) {
    return next(new ApiError(422, 'VALIDATION_ERROR', 'Invalid request', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))));
  }
  if (source === 'body') req.body = r.data; // unknown/forged keys (role, parentId…) are stripped by zod
  else req.validatedQuery = r.data;
  next();
};
