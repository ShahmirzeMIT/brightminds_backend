import { randomUUID } from 'node:crypto';
import type { MediaFile, UploadRef, UserProfile } from '@brightminds/shared';
import admin from 'firebase-admin';
import { ApiError } from '../utils/api-error';
import { env } from './env';
import './firebase'; // initializes the Admin SDK

export const bucket = () => admin.storage().bucket(env.FIREBASE_STORAGE_BUCKET || `${env.FIREBASE_PROJECT_ID}.firebasestorage.app`);

const safeName = (name: string) => name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(-80) || 'file';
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
  const [url] = await bucket().file(f.path).getSignedUrl({ action: 'read', expires: Date.now() + URL_TTL_MS, version: 'v4' });
  return { name: f.name, contentType: f.contentType, size: f.size, url };
}
export const toMediaList = (files: StoredFile[] | undefined) => Promise.all((files ?? []).map(toMedia));
