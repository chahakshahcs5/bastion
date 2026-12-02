import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';

export function validateBody<T>(schema: ZodType<T>, errorStatus = 400): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      res.status(errorStatus).json({
        ok: false,
        error: issue?.message || 'Invalid request payload.',
      });
      return;
    }
    res.locals.validatedBody = parsed.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodType<T>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.query ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      res.status(400).json({
        ok: false,
        error: issue?.message || 'Invalid query parameters.',
      });
      return;
    }
    res.locals.validatedQuery = parsed.data;
    next();
  };
}
