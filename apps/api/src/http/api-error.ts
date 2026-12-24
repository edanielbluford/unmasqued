import { HttpException } from '@nestjs/common';
import type { ApiError, ApiErrorCode } from '@unmasqued/api-contracts';

/** Throws an error whose body is an {@link ApiError} with a machine-readable code. */
export function apiError(
  statusCode: number,
  code: ApiErrorCode,
  message: string,
  extra: Pick<ApiError, 'issues'> = {},
): HttpException {
  const body: ApiError = { statusCode, code, message, ...extra };
  return new HttpException(body, statusCode);
}
