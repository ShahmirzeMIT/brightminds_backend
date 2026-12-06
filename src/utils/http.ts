import { NextFunction, Request, RequestHandler, Response } from 'express';
export const ok = <T>(res: Response, data: T, message = 'OK', status = 200) =>
  res.status(status).json({ success: true, data, message });
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };
