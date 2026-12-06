export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown[]) {
    super(message);
  }
  static badRequest(m = 'Bad request', d?: unknown[]) { return new ApiError(400, 'BAD_REQUEST', m, d); }
  static unauthorized(m = 'Authentication required') { return new ApiError(401, 'UNAUTHORIZED', m); }
  static forbidden(m = 'You do not have access to this resource') { return new ApiError(403, 'FORBIDDEN', m); }
  static notFound(m = 'Resource not found') { return new ApiError(404, 'NOT_FOUND', m); }
  static conflict(m = 'Conflict') { return new ApiError(409, 'CONFLICT', m); }
}
