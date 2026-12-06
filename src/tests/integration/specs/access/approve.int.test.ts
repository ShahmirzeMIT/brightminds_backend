import { test, expect } from '../../fixtures/test';

import { expectOk, expectError } from '../../assertions/expectApi';

test('admin approves pending parent', async ({ adminApi, loginAs }) => {
  const pending = await loginAs('PARENT', 'pending');      // hazırlıq
  await expectOk(await adminApi.access.approve(pending.user.uid));  // hərəkət
  const me = await expectOk(await pending.api.auth.me());   // yoxlama
  expect(me.status).toBe('active');
});

test('without token get error', async ({ request }) => {
  const response = await request.get('access')
  expect(response.status()).toBe(401);
})

test("admin sees access list", async ({ adminApi }) => {
  const response = await adminApi.access.list()
  expect(response.status()).toBe(200)
})

test('gözləmədə olan valideyn admin siyahısında görünürmü?', async ({ request, loginAs }) => {
  const admin = await loginAs('ADMIN');
  const pending = await loginAs('PARENT', 'pending');
  const response = await request.get('access', {
    headers: {
      Authorization: `Bearer ${admin.user.token}`
    }
  })

  expect(response.status()).toBe(200)

  const body = await response.json()

  expect(body.data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: pending.user.uid,
        email: pending.user.email,
        status: 'pending'
      })
    ])
  )

}
)

const forbiddenRoles = ['TEACHER', 'PARENT', 'STUDENT'] as const;

for (const role of forbiddenRoles) {

  test(`should deny access for ${role}`, async ({ request, loginAs }) => {

    const user = await loginAs(role);

    const response = await request.get('access', {
      headers: {
        Authorization: `Bearer ${user.user.token}`
      }
    });

    expect(response.status()).toBe(403);

  });

  
}

const blockedStatuses = [
  { status: 'pending', code: 'ACCOUNT_PENDING' },
  { status: 'rejected', code: 'ACCOUNT_REJECTED' },
  { status: 'inactive', code: 'ACCOUNT_INACTIVE' },
] as const;

for (const item of blockedStatuses) {
  test(`Should deny ${item.status} admin with ${item.code}`, async ({ request, loginAs }) => {
    const user = await loginAs('ADMIN', item.status)

    const response = await request.get('access', {
      headers: {
        Authorization: `Bearer ${user.user.token}`
      }
    })

    expect(response.status()).toBe(403)

    const body = await response.json()
    expect(body.error.code).toBe(item.code)
  })
}
