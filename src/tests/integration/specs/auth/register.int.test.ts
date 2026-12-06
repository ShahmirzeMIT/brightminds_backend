import { test, expect } from '../../fixtures/test';
import { Api } from '../../api';
import { expectOk, expectError } from '../../assertions/expectApi';
import { RegisterBuilder } from '../../data/builders/RegisterBuilder';

test.describe('POST auth/register-parent', () => {
  test('new account is created as PENDING, role comes from the server', async ({ request, users }) => {
    const { uid, email, token } = await users.createAuthOnly('parent');
    const api = new Api(request, token);

    const created = await expectOk(await api.auth.registerParent(new RegisterBuilder().build()), 201);

    expect(created.id).toBe(uid);
    expect(created.email).toBe(email);
    expect(created.role).toBe('PARENT');
    expect(created.status).toBe('pending');
  });

  test('client cannot choose its own role or status', async ({ request, users }) => {
    const { token } = await users.createAuthOnly('hacker');
    const api = new Api(request, token);

    const body = new RegisterBuilder().with('role', 'SUPER_ADMIN').with('status', 'active').build();
    const created = await expectOk(await api.auth.registerParent(body), 201);

    expect(created.role).toBe('PARENT');
    expect(created.status).toBe('pending');
  });

  test('without token → 401', async ({ anonApi }) => {
    await expectError(await anonApi.auth.registerParent(new RegisterBuilder().build()), 401, 'UNAUTHORIZED');
  });

  test('terms not accepted → 422', async ({ request, users }) => {
    const { token } = await users.createAuthOnly();
    const api = new Api(request, token);

    await expectError(await api.auth.registerParent(new RegisterBuilder().without('acceptedTerms').build()), 422, 'VALIDATION_ERROR');
  });

  test('student without age → 422', async ({ request, users }) => {
    const { token } = await users.createAuthOnly('student');
    const api = new Api(request, token);

    await expectError(await api.auth.registerParent(new RegisterBuilder().as('student').build()), 422, 'VALIDATION_ERROR');
  });

  test('pending user can read own profile via auth/me', async ({ request, users }) => {
    const { token } = await users.createAuthOnly();
    const api = new Api(request, token);
    await expectOk(await api.auth.registerParent(new RegisterBuilder().build()), 201);

    const me = await expectOk(await api.auth.me());
    expect(me.status).toBe('pending');
  });
});

test.describe('auth/me with fixtures', () => {
  test('admin fixture is an active ADMIN', async ({ adminApi }) => {
    const me = await expectOk(await adminApi.auth.me());
    expect(me.role).toBe('ADMIN');
    expect(me.status).toBe('active');
  });

  test('pending user is blocked from other routes', async ({ loginAs }) => {
    const { api } = await loginAs('PARENT', 'pending');
    const response = await api.raw.get('students');
    expect(response.status()).toBe(403);
  });
});
