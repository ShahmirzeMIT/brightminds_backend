import type { APIRequestContext } from '@playwright/test';
import { BaseApi } from '../core/BaseApi';
import { AuthApi } from './AuthApi';
import { AccessApi } from './AccessApi';

/**
 * Every module's API for one logged-in user: api.auth.me(), api.access.list() ...
 * To add a module: create XxxApi.ts (extends BaseApi), then add one line below.
 */
export class Api {
  readonly raw: BaseApi; // for endpoints that have no class yet: api.raw.get('courses')
  readonly auth: AuthApi;
  readonly access: AccessApi;
  // readonly students: StudentsApi;
  // readonly payments: PaymentsApi;
  // readonly dashboard: DashboardApi;

  constructor(request: APIRequestContext, token?: string) {
    this.raw = new BaseApi(request, token);
    this.auth = new AuthApi(request, token);
    this.access = new AccessApi(request, token);
  }
}

export { BaseApi, AuthApi, AccessApi };
