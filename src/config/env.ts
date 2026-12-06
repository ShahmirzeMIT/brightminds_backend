import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  FIREBASE_PROJECT_ID: z.string().default('brightminds-dev'),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  // Namespaces every Firestore collection (bm_users, bm_students…) so BrightMinds can share a Firebase
  // project with other apps without reading or overwriting their data. Set to empty in a dedicated project.
  // Firebase Storage bucket for lesson photos/videos and materials. Defaults to the project's standard bucket.
  FIREBASE_STORAGE_BUCKET: z.string().optional(),
  // Folder inside the bucket, so BrightMinds files stay apart from other apps in a shared project.
  STORAGE_PREFIX: z.string().regex(/^[a-zA-Z0-9_-]+$/).default('brightminds'),
  FIRESTORE_COLLECTION_PREFIX: z.string().regex(/^[a-zA-Z0-9_]*$/).default('bm_'),
  // Email over SMTP. Without SMTP_USER nothing is sent: emails are only logged.
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  // Public address of the web app, used for links in emails (e.g. "sign in" after account approval).
  // Defaults to the first CORS origin.
  APP_URL: z.string().url().optional(),
});
export const env = schema.parse(process.env);
export const corsOrigins = env.CORS_ORIGINS.split(',').map((s) => s.trim());
export const appUrl = (env.APP_URL ?? corsOrigins[0]).replace(/\/$/, '');
