import type { UserProfile } from '@brightminds/shared';
import { ApiError } from '../utils/api-error';

/**
 * Why an account that is not active may not use the API (null = it may).
 * pending: self-registered, waiting for an admin; rejected: an admin said no; inactive: switched off by staff.
 */
export function statusError(user: Pick<UserProfile, 'status'>): ApiError | null {
  if (user.status === 'pending') return new ApiError(403, 'ACCOUNT_PENDING', 'Account is waiting for admin approval');
  if (user.status === 'rejected') return new ApiError(403, 'ACCOUNT_REJECTED', 'Account request was rejected');
  if (user.status !== 'active') return new ApiError(403, 'ACCOUNT_INACTIVE', 'Account is deactivated');
  return null;
}
