import { Router } from 'express';
import { z } from 'zod';
import { UPLOAD_MAX_BYTES, UPLOAD_TYPES, type UploadResult } from '@brightminds/shared';
import { bucket, newUploadPath } from '../../config/storage';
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
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > UPLOAD_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE', 'The file is larger than 50 MB');

    const name: string = req.validatedQuery.name;
    const path = newUploadPath(req.user!.id, name);
    const file = bucket().file(path);
    let size = 0;
    await new Promise<void>((resolve, reject) => {
      const out = file.createWriteStream({ resumable: false, contentType: type, metadata: { metadata: { uploadedBy: req.user!.id } } });
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > UPLOAD_MAX_BYTES) { req.unpipe(out); out.destroy(); reject(new ApiError(413, 'FILE_TOO_LARGE', 'The file is larger than 50 MB')); }
      });
      req.on('aborted', () => reject(new ApiError(400, 'UPLOAD_ABORTED', 'Upload interrupted')));
      out.on('error', reject).on('finish', resolve);
      req.pipe(out);
    }).catch(async (e) => { await file.delete({ ignoreNotFound: true }).catch(() => undefined); throw e; });
    if (!size) { await file.delete({ ignoreNotFound: true }); throw ApiError.badRequest('Empty file'); }

    const result: UploadResult = { path, name, contentType: type, size };
    ok(res, result, 'Uploaded', 201);
  }));
