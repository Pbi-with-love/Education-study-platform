import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import type { Router, ErrorRequestHandler } from 'express';
export function createApp({
  allowedOrigin,
  probe,
  authRoutes,
  roomRoutes,
  userRoutes,
  topicRoutes,
}: {
  allowedOrigin: string;
  probe: () => Promise<{ database: string; time: Date }>;
  authRoutes: Router;
  roomRoutes: Router;
  userRoutes: Router;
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
  app.use(express.json());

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

  app.use('/api/auth', authRoutes);
  app.use('/api/rooms', roomRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/topics', topicRoutes);

  const onError: ErrorRequestHandler = (error, req, res, next) => {
    const statusCode = error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError' ? 401 : 500;

    res.status(statusCode).json({
      ok: false,
      message: error.message || 'Something went wrong.',
    });
  };
  app.use(onError);
  return app;
}
