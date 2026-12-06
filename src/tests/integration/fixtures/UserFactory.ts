import { EmulatorClient } from '../core/EmulatorClient';
import type { Role, UserStatus } from '../config/constants';
import { uniqueEmail, type TestUser } from '../data/users';

export class UserFactory {
  constructor(private readonly emulator = new EmulatorClient()) {}

  /** Auth account + profile with the given role/status. Use for "already existing" users (admin, teacher...). */
  async create(role: Role, status: UserStatus = 'active'): Promise<TestUser> {
    const email = uniqueEmail(role);
    const { uid, token } = await this.emulator.createUser(email);
    await this.emulator.setProfile(uid, email, role, status);
    return { uid, email, token, role, status };
  }

  /** Auth account only, NO profile. Use for self-registration tests (POST auth/register-parent). */
  async createAuthOnly(prefix = 'new') {
    const email = uniqueEmail(prefix);
    const { uid, token } = await this.emulator.createUser(email);
    return { uid, email, token };
  }
}
