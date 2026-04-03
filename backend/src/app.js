import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { query } from './db.js';
import authRoutes from './routes/auth.js';
import roomRoutes from './routes/rooms.js';
import userRoutes from './routes/users.js';
import topicRoutes from './routes/topics.js';

const app = express();
const allowedOrigin = process.env.CORS_ORIGIN || 'http://localhost:3000';

app.use(cors({
  origin: allowedOrigin,
  credentials: true,
}));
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
    const result = await query('select current_database() as database, now() as time');
    res.json({
      ok: true,
      database: result.rows[0].database,
      time: result.rows[0].time,
    });
  } catch (error) {
    next(error);
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/users', userRoutes);
app.use('/api/topics', topicRoutes);

app.use((error, req, res, next) => {
  const statusCode = error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError'
    ? 401
    : 500;

  res.status(statusCode).json({
    ok: false,
    message: error.message || 'Something went wrong.',
  });
});

export default app;
