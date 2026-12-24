import { errorHandler } from '../platform/http.ts';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import type { Router, RequestHandler } from 'express';
export function createApp({
  allowedOrigin,
  probe,
  authRoutes,
  authenticate,
  inviteRoutes,
  reportRoutes,
  roomRoutes,
  sessionRoutes,
  userRoutes,
  topicRoutes,
}: {
  allowedOrigin: string;
  probe: () => Promise<{ database: string; time: Date }>;
  authRoutes: Router;
  authenticate: RequestHandler;
  inviteRoutes: Router;
  reportRoutes: Router;
  roomRoutes: Router[];
  sessionRoutes: Router;
  userRoutes: Router[];
  topicRoutes: Router;
}) {
  const app = express();
  app.use(
    cors({
      origin: allowedOrigin,
      credentials: true,
    }),
  );
  app.use(cookieParser());
  const json = express.json();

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

  app.use('/api/auth', json, authRoutes);
  app.use('/api/reports', authenticate, json, reportRoutes);
  app.use('/api/invites', authenticate, json, inviteRoutes);
  app.use('/api/rooms', authenticate, json, ...roomRoutes);
  app.use('/api/sessions', authenticate, json, sessionRoutes);
  app.use('/api/users', authenticate, json, ...userRoutes);
  app.use('/api/topics', authenticate, json, topicRoutes);

  app.use(errorHandler);
  return app;
}
