import { test as base, expect } from '@playwright/test';
import { Api } from '../api';
import { UserFactory } from './UserFactory';
import type { Role, UserStatus } from '../config/constants';
import type { TestUser } from '../data/users';

type Fixtures = {
  users: UserFactory;
  /** Fresh user with any role/status + its Api: const { user, api } = await loginAs('TEACHER') */
  loginAs: (role: Role, status?: UserStatus) => Promise<{ user: TestUser; api: Api }>;
  anonApi: Api; // no token
  superAdminApi: Api;
  adminApi: Api;
  teacherApi: Api;
  parentApi: Api;
  studentApi: Api; // note: no studentId bound yet
};

/** Fixtures are lazy: a user is created only if the test actually asks for it. */
export const test = base.extend<Fixtures>({
  users: async ({}, use) => use(new UserFactory()),

  loginAs: async ({ request, users }, use) => {
    await use(async (role, status = 'active') => {
      const user = await users.create(role, status);
      return { user, api: new Api(request, user.token) };
    });
  },

  anonApi: async ({ request }, use) => use(new Api(request)),
  superAdminApi: async ({ loginAs }, use) => use((await loginAs('SUPER_ADMIN')).api),
  adminApi: async ({ loginAs }, use) => use((await loginAs('ADMIN')).api),
  teacherApi: async ({ loginAs }, use) => use((await loginAs('TEACHER')).api),
  parentApi: async ({ loginAs }, use) => use((await loginAs('PARENT')).api),
  studentApi: async ({ loginAs }, use) => use((await loginAs('STUDENT')).api),
});

export { expect };
