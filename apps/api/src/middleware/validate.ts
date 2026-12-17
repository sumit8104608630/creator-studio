import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import { AppError } from './errorHandler.js';

export function validateBody<T>(schema: ZodType<T>): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          firstIssue
            ? `${firstIssue.path.join('.') || 'body'}: ${firstIssue.message}`
            : 'Invalid request payload',
        ),
      );
      return;
    }

    req.body = parsed.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodType<T>): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          firstIssue ? firstIssue.message : 'Invalid query parameters',
        ),
      );
      return;
    }

    req.query = parsed.data as unknown as Request['query'];
    next();
  };
}
