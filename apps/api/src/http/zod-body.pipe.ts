import { type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { apiError } from './api-error.js';

/**
 * Validates a request body against a schema from @unmasqued/api-contracts and
 * returns the parsed value. Invalid bodies get a 400 listing each field, without
 * echoing what was sent.
 */
export class ZodBodyPipe<Schema extends z.ZodType> implements PipeTransform<unknown, z.output<Schema>> {
  constructor(private readonly schema: Schema) {}

  transform(value: unknown): z.output<Schema> {
    const result = this.schema.safeParse(value ?? {});
    if (result.success) return result.data;
    throw apiError(400, 'validation_failed', 'The request is not valid.', {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
}
