import { expect, type APIResponse } from '@playwright/test';

/** Success: { success: true, data, message }. Checks the status and returns `data`. */
export async function expectOk<T = any>(response: APIResponse, status = 200): Promise<T> {
  const body = await response.json();
  expect(response.status(), `Expected ${status}, got ${response.status()}: ${JSON.stringify(body)}`).toBe(status);
  expect(body.success).toBe(true);
  return body.data as T;
}

/** Error: { success: false, error: { code, message } }. Checks status (and code, if given). */
export async function expectError(response: APIResponse, status: number, code?: string) {
  const body = await response.json();
  expect(response.status(), `Expected ${status}, got ${response.status()}: ${JSON.stringify(body)}`).toBe(status);
  expect(body.success).toBe(false);
  if (code) expect(body.error.code).toBe(code);
  return body.error as { code: string; message: string; details?: unknown[] };
}
