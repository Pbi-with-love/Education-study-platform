import { traceRequests, errorHandler } from '../platform/http.ts';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import type { Router, RequestHandler } from 'express';
export function createApp({
  logger, allowedOrigin,
  probe,
  authRoutes, adminRoutes,
  authenticate,
  groupRoutes,
  inviteRoutes,
  reportRoutes,
  roomRoutes,
  sessionRoutes,
  userRoutes,
  hallRoutes,
  entryRoutes,
  topicRoutes,
  publicShareRoutes,
  notificationRoutes,
  boardRoutes,
  noteRoutes,
  postRoutes,
  socialRoutes, roomHallRoutes, friendRoutes,
  mediaRoutes,
}: {
  logger: import('../platform/logger.ts').Logger;
  allowedOrigin: string;
  probe: () => Promise<{ database: string; time: Date }>;
  authRoutes: Router;
  adminRoutes: Router;
  authenticate: RequestHandler;
  groupRoutes: Router[];
  inviteRoutes: Router;
  reportRoutes: Router;
  roomRoutes: Router[];
  sessionRoutes: Router;
  userRoutes: Router[];
  hallRoutes?: Router;
  entryRoutes: Router;
  topicRoutes: Router;
  publicShareRoutes: Router;
  notificationRoutes: Router;
  boardRoutes: Router;
  noteRoutes: Router;
  postRoutes: Router;
  socialRoutes: Router;
  roomHallRoutes: Router;
  friendRoutes: Router;
  mediaRoutes?: Router;
}) {
  const app = express();
  app.use(traceRequests(logger, ['/api/board']));
  app.use(
    cors({
      origin: allowedOrigin,
      credentials: true, exposedHeaders: ['X-Request-Id'],
    }),
  );
  app.use(cookieParser());
  const json = express.json();
  // Express restores baseUrl before forwarding route errors to the app handler.
  const mount: RequestHandler = (req, res, next) => {
    res.locals.mount = req.baseUrl;
    next();
  };

  app.get('/health', async (req, res) => {
    res.json({
      ok: true,
      service: 'education-online-backend',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/health/db', async (req, res, next) => {
    try {
      const result = await probe();
      res.json({
        ok: true,
        database: result.database,
        time: result.time,
      });
    } catch (error) {
      next(error);
    }
  });

  app.use('/api/admin', mount, authenticate, adminRoutes);
  app.use('/api/auth', mount, json, authRoutes);
  app.use('/api/groups', mount, authenticate, json, ...groupRoutes);
  // Without an account: no authenticate, and nothing else may be mounted here.
  app.use('/api/shares', mount, publicShareRoutes);
  // Called by the SFU: no account, its signature is checked on the raw body.
  if (mediaRoutes) app.use('/api/media', mount, mediaRoutes);
  app.use('/api/reports', mount, authenticate, json, reportRoutes);
  app.use('/api/invites', mount, authenticate, json, inviteRoutes);
  app.use('/api/rooms', mount, roomHallRoutes);
  app.use('/api/rooms', mount, authenticate, json, ...roomRoutes);
  app.use('/api/library/entries', mount, (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  }, authenticate, json, entryRoutes);
  app.use('/api/sessions', mount, authenticate, json, sessionRoutes);
  if (hallRoutes) app.use('/api/users', mount, hallRoutes);
  app.use('/api/users', mount, authenticate, json, ...userRoutes);
  app.use('/api/topics', mount, authenticate, json, topicRoutes);

  app.use('/api/notifications', mount, authenticate, json, notificationRoutes);
  app.use('/api/board', mount, authenticate, json, boardRoutes);
  app.use('/api/notes', mount, authenticate, json, noteRoutes);
  app.use('/api/posts', mount, authenticate, json, postRoutes);
  app.use('/api/social', mount, friendRoutes);
  app.use('/api/social', mount, authenticate, json, socialRoutes);

  app.use(errorHandler(logger));
  return app;
}
