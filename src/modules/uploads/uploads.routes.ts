import { Router } from 'express';
import { z } from 'zod';
import { UPLOAD_MAX_BYTES, UPLOAD_TYPES, type UploadResult } from '@brightminds/shared';
import { newUploadPath, streamToStorage } from '../../config/storage';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { ApiError } from '../../utils/api-error';
import { asyncHandler, ok } from '../../utils/http';

/**
 * POST /uploads?name=photo.jpg with the raw file as the body. The body is streamed straight to Storage
 * (never buffered whole), and the stream is cut as soon as it passes the size limit.
 */
export const uploadsRoutes = Router();
uploadsRoutes.use(authenticate);
uploadsRoutes.post('/', requirePermission('upload:create'), validate(z.object({ name: z.string().trim().min(1).max(200) }), 'query'),
  asyncHandler(async (req, res) => {
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!(UPLOAD_TYPES as readonly string[]).includes(type)) throw new ApiError(415, 'UNSUPPORTED_TYPE', 'Only photos (JPG, PNG, WEBP, GIF), videos (MP4, WEBM, MOV) and PDF files');
    const name: string = req.validatedQuery.name;
    const path = newUploadPath(req.user!.id, name);
    const size = await streamToStorage(req, path, type, UPLOAD_MAX_BYTES, req.user!.id);
    const result: UploadResult = { path, name, contentType: type, size };
    ok(res, result, 'Uploaded', 201);
  }));
