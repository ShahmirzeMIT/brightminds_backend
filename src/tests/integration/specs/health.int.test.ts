import { test, expect } from '@playwright/test';

test('GET health returns 200 and status ok', async ({ request }) => {
  // No leading slash: keeps the /api/v1/ part of baseURL.
  const response = await request.get('health');

  expect(response.status()).toBe(200);

  const body = await response.json();
  expect(body.success).toBe(true);
  expect(body.data.status).toBe('ok');
});
