import admin from 'firebase-admin';
import { env } from './env';

// Admin SDK lives ONLY here (backend). Credentials come from env / managed secrets.
if (!admin.apps.length) {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON)) });
  } else {
    admin.initializeApp({ projectId: env.FIREBASE_PROJECT_ID }); // emulators / ADC
  }
}
export const auth = admin.auth();
export const db = admin.firestore();
// Optional form fields arrive as `undefined` after validation; store them as absent instead of failing the write.
db.settings({ ignoreUndefinedProperties: true });
export const FieldValue = admin.firestore.FieldValue;
export const Timestamp = admin.firestore.Timestamp;

/** The ONLY way to reach a Firestore collection: applies FIRESTORE_COLLECTION_PREFIX. */
export const collectionOf = (name: string) => db.collection(`${env.FIRESTORE_COLLECTION_PREFIX}${name}`);
