import { BaseApi } from '../core/BaseApi';

/** src/modules/auth/auth.routes.ts */
export class AuthApi extends BaseApi {
  registerParent(body: unknown) {
    return this.post('auth/register-parent', body);
  }

  me() {
    return this.get('auth/me');
  }

  logOut() {
    return this.post('auth/log-out');
  }
}
