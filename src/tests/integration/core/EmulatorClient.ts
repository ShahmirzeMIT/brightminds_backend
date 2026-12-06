import admin from 'firebase-admin';

import {
  AUTH_EMULATOR_URL,
  FIRESTORE_EMULATOR_URL,
  FAKE_API_KEY,
  DEFAULT_PASSWORD,
  PROJECT_ID,
  COLLECTION_PREFIX,
  type Role,
  type UserStatus,
} from '../config/constants';


export class EmulatorClient {
  async createUser(email: string) {
    const response = await fetch(
      `${AUTH_EMULATOR_URL}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FAKE_API_KEY}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          password: DEFAULT_PASSWORD,
          returnSecureToken: true,
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to create user: ${error}`);
    }

    const data = await response.json();

    return {
      uid: data.localId,
      token: data.idToken,
    };
  }

  async setProfile(
    uid: string,
    email: string,
    role: Role,
    status: UserStatus,
    displayName = `Test ${role}`
  ) {
    // Without this, firebase-admin would silently write to the REAL Firestore project.
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      throw new Error('FIRESTORE_EMULATOR_HOST is not set: refusing to write outside the emulator');
    }

    if (admin.apps.length === 0) {
      admin.initializeApp({
        projectId: PROJECT_ID,
      });
    }

    await admin
      .firestore()
      .collection(`${COLLECTION_PREFIX}users`)
      .doc(uid)
      .set({
        email,
        displayName,
        role,
        status,
        locale: 'az',
      });
  }

  async clearAll() {
    const authResponse = await fetch(
      `${AUTH_EMULATOR_URL}/emulator/v1/projects/${PROJECT_ID}/accounts`,
      {
        method: 'DELETE',
      }
    );

    if (!authResponse.ok) {
      throw new Error(
        `Failed to clear Auth emulator: ${await authResponse.text()}`
      );
    }

    const firestoreResponse = await fetch(
      `${FIRESTORE_EMULATOR_URL}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
      {
        method: 'DELETE',
      }
    );

    if (!firestoreResponse.ok) {
      throw new Error(
        `Failed to clear Firestore emulator: ${await firestoreResponse.text()}`
      );
    }
  }
}
