import type { ErrorRequestHandler, RequestHandler } from 'express';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const notFoundApiHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ ok: false, error: 'API route not found' });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ ok: false, error: err.message });
    return;
  }

  const syntaxErr = err as { type?: string; status?: number };
  if (syntaxErr?.type === 'entity.parse.failed' || syntaxErr?.status === 400) {
    res.status(400).json({ ok: false, error: 'Malformed JSON body.' });
    return;
  }

  console.error('Unhandled API error:', err);
  res.status(500).json({ ok: false, error: 'Internal server error' });
};
