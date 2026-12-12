import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { MediaFile, UploadRef, UserProfile } from '@brightminds/shared';
import admin from 'firebase-admin';
import { ApiError } from '../utils/api-error';
import { env } from './env';
import './firebase'; // initializes the Admin SDK

export const bucket = () => admin.storage().bucket(env.FIREBASE_STORAGE_BUCKET || `${env.FIREBASE_PROJECT_ID}.firebasestorage.app`);

export const safeName = (name: string) => name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(-80) || 'file';
/** Every upload lives under the uploader's own folder; attaching a file later is only allowed from that folder. */
export const uploadFolder = (userId: string) => `${env.STORAGE_PREFIX}/uploads/${userId}/`;
export const newUploadPath = (userId: string, name: string) => `${uploadFolder(userId)}${randomUUID()}-${safeName(name)}`;

/** Stored file info, kept on the report / material document (never a URL: those expire). */
export interface StoredFile { path: string; name: string; contentType: string; size: number }

/** Checks that the referenced upload exists and belongs to `user`; type and size come from Storage, not the client. */
export async function claimUpload(user: UserProfile, ref: UploadRef): Promise<StoredFile> {
  if (!ref.path.startsWith(uploadFolder(user.id)) || ref.path.includes('..')) throw new ApiError(422, 'INVALID_UPLOAD', 'Unknown file');
  const file = bucket().file(ref.path);
  const [exists] = await file.exists();
  if (!exists) throw new ApiError(422, 'INVALID_UPLOAD', 'Unknown file');
  const [meta] = await file.getMetadata();
  return { path: ref.path, name: ref.name, contentType: String(meta.contentType ?? 'application/octet-stream'), size: Number(meta.size ?? 0) };
}

const URL_TTL_MS = 6 * 3600_000;
/** Short-lived read link for a stored file (signed locally with the service account; no network call). */
export async function toMedia(f: StoredFile): Promise<MediaFile> {
  // The Storage emulator has no service account to sign with; it serves files directly instead (local runs and tests only).
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  if (emulator) {
    return { name: f.name, contentType: f.contentType, size: f.size, url: `http://${emulator}/v0/b/${bucket().name}/o/${encodeURIComponent(f.path)}?alt=media` };
  }
  const [url] = await bucket().file(f.path).getSignedUrl({ action: 'read', expires: Date.now() + URL_TTL_MS, version: 'v4' });
  return { name: f.name, contentType: f.contentType, size: f.size, url };
}
export const toMediaList = (files: StoredFile[] | undefined) => Promise.all((files ?? []).map(toMedia));

/**
 * Streams the raw request body straight to Storage (never buffered whole) and cuts the stream as soon as it
 * passes `maxBytes`. A failed or empty upload leaves no file behind. Returns the stored size in bytes.
 */
export async function streamToStorage(req: Request, path: string, contentType: string, maxBytes: number, uploadedBy: string): Promise<number> {
  const tooLarge = () => new ApiError(413, 'FILE_TOO_LARGE', `The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
  if (Number(req.headers['content-length'] ?? 0) > maxBytes) throw tooLarge();
  const file = bucket().file(path);
  let size = 0;
  await new Promise<void>((resolve, reject) => {
    const out = file.createWriteStream({ resumable: false, contentType, metadata: { metadata: { uploadedBy } } });
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) { req.unpipe(out); out.destroy(); reject(tooLarge()); }
    });
    req.on('aborted', () => reject(new ApiError(400, 'UPLOAD_ABORTED', 'Upload interrupted')));
    out.on('error', reject).on('finish', resolve);
    req.pipe(out);
  }).catch(async (e) => { await file.delete({ ignoreNotFound: true }).catch(() => undefined); throw e; });
  if (!size) { await file.delete({ ignoreNotFound: true }); throw ApiError.badRequest('Empty file'); }
  return size;
}
