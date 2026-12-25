import { CommandFailure, describeError, type Logger } from './logger.ts';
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

export function traceRequests(logger: Logger, privatePrefixes: string[] = []): RequestHandler {
  return (req, res, next) => {
    const reqId = crypto.randomUUID();
    res.setHeader('X-Request-Id', reqId);
    const privatePath = privatePrefixes.some(prefix => req.path.toLowerCase().startsWith(prefix));
    const start = performance.now();
    let logged = false;
    function finish() {
      if (logged) return;
      logged = true;
      const { code, err, label } = res.locals;
      const route = req.route ? (res.locals.mount ?? req.baseUrl) + req.route.path : 'unmatched';
      const fields = { reqId, method: req.method, route, status: res.statusCode,
        ms: performance.now() - start, userId: label || privatePath ? undefined : req.user?.id, code };
      if (err) logger.error({ ...fields, err }, label ?? '[http]');
      else logger.info(fields);
    }
    res.once('finish', finish);
    res.once('close', finish);
    next();
  };
}

export const errorHandler = (logger: Logger): ErrorRequestHandler => (error, _req, res, _next) => {
  let failure: AppError;
  if (error instanceof AppError) failure = error;
  else if (error instanceof jwt.JsonWebTokenError)
    failure = new AppError('UNAUTHENTICATED', error.message);
  else if (error instanceof URIError && 'status' in error && error.status === 400)
    failure = new AppError('INVALID_INPUT', 'Invalid roomId.');
  else if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large')
    failure = new AppError('INVALID_INPUT', 'Invalid request body.', error.status);
  else {
    const command = error instanceof CommandFailure;
    res.locals.err = describeError(command ? error.cause : error);
    if (command) res.locals.label = error.message;
    if (!res.hasHeader('X-Request-Id')) logger.error({ err: res.locals.err }, '[http]');
    failure = new AppError('INTERNAL');
  }
  res.locals.code = failure.code;
  res.status(failure.status).json({ ok: false, code: failure.code, message: failure.message, until: failure.until });
};
