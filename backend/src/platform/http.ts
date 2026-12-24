import type { RequestHandler, Request, Response, ErrorRequestHandler } from 'express';
import type { ZodType } from 'zod';
import jwt from 'jsonwebtoken';
import { AppError } from './appError.ts';

export function route(handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

function parse<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError('INVALID_INPUT', result.error.issues[0].message);
  return result.data;
}

export function validate(body: ZodType, params?: ZodType<Request['params']>): RequestHandler {
  return (req, _res, next) => {
    if (params) req.params = parse(params, req.params);
    req.body = parse(body, req.body === undefined ? {} : req.body);
    next();
  };
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  let failure: AppError;
  if (error instanceof AppError) failure = error;
  else if (error instanceof jwt.JsonWebTokenError)
    failure = new AppError('UNAUTHENTICATED', error.message);
  else if (error instanceof URIError && 'status' in error && error.status === 400)
    failure = new AppError('INVALID_INPUT', 'Invalid roomId.');
  else if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large')
    failure = new AppError('INVALID_INPUT', 'Invalid request body.', error.status);
  else {
    console.error(error);
    failure = new AppError('INTERNAL');
  }
  res.status(failure.status).json({ ok: false, code: failure.code, message: failure.message });
};
