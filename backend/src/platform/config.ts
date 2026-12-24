import dotenv from 'dotenv';
if (!process.env.DATABASE_URL) dotenv.config({ quiet: true });
const env = process.env;
if (!env.DATABASE_URL) throw Error('DATABASE_URL is required');
function required(name: 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET') {
  const value = env[name];
  if (!value) throw Error(name + ' is required');
  return value;
}
export const config = Object.freeze({
  logLevel: env.LOG_LEVEL || 'info',
  databaseUrl: env.DATABASE_URL,
  redisUrl: env.REDIS_URL,
  get jwtAccessSecret() {
    return required('JWT_ACCESS_SECRET');
  },
  get jwtRefreshSecret() {
    return required('JWT_REFRESH_SECRET');
  },
  port: Number(env.PORT || 4000),
  host: env.HOST || '127.0.0.1',
  corsOrigin: env.CORS_ORIGIN || 'http://localhost:3000',
  nodeEnv: env.NODE_ENV,
});
