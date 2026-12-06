import type { SignupRole } from '@brightminds/shared';
import { BaseApi } from '../core/BaseApi';

/** src/modules/access/access.routes.ts */
export class AccessApi extends BaseApi {
  list() {
    return this.get('access');
  }

  approve(id: string, signupAs?: SignupRole) {
    return this.post(`access/${id}/approve`, signupAs ? { signupAs } : {});
  }

  reject(id: string) {
    return this.post(`access/${id}/reject`);
  }
}
