import type { APIRequestContext, APIResponse } from '@playwright/test';

/**
 * Thin HTTP wrapper: adds the Bearer token to every request.
 * Returns the raw response on purpose: checking status is the test's job (some tests expect 403).
 * Paths have NO leading slash ('students', not '/students') so baseURL's /api/v1/ is kept.
 */
export class BaseApi {
  constructor(protected readonly request: APIRequestContext, protected readonly token?: string) {}

  private headers(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  get(path: string, params?: Record<string, string | number | boolean>): Promise<APIResponse> {
    return this.request.get(path, { headers: this.headers(), params });
  }

  post(path: string, data?: unknown): Promise<APIResponse> {
    return this.request.post(path, { headers: this.headers(), data });
  }

  put(path: string, data?: unknown): Promise<APIResponse> {
    return this.request.put(path, { headers: this.headers(), data });
  }

  patch(path: string, data?: unknown): Promise<APIResponse> {
    return this.request.patch(path, { headers: this.headers(), data });
  }

  delete(path: string): Promise<APIResponse> {
    return this.request.delete(path, { headers: this.headers() });
  }
}
