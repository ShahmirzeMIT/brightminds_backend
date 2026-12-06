import type { ErrorRequestHandler, RequestHandler } from 'express';
import { logger } from '../config/logger';
import { ApiError } from '../utils/api-error';

export const notFound: RequestHandler = (_req, _res, next) => next(ApiError.notFound('Route not found'));
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message, details: err.details ?? [] } });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ success: false, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request too large' } });
  }
  logger.error({ err }, 'Unhandled error'); // details are logged, never returned
  res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
};
