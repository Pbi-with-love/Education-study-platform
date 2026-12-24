import type { RequestHandler, Request, Response, ErrorRequestHandler } from 'express';
import { HttpError } from './httpError.ts';
export function route(handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const statusCode =
    error instanceof HttpError
      ? error.status
      : error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError'
        ? 401
        : 500;

  res.status(statusCode).json({
    ok: false,
    message: error.message || 'Something went wrong.',
  });
};
