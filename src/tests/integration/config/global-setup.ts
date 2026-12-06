import { EmulatorClient } from '../core/EmulatorClient';
import { AUTH_EMULATOR_URL, FIRESTORE_EMULATOR_URL } from './constants';

/** Runs ONCE before all specs: make sure the emulators are up, then start from empty data. */
export default async function globalSetup() {
  for (const url of [AUTH_EMULATOR_URL, FIRESTORE_EMULATOR_URL]) {
    try {
      await fetch(url);
    } catch {
      throw new Error(`Emulator is not running at ${url}. Start it first: npm run emulators`);
    }
  }

  await new EmulatorClient().clearAll();
}
