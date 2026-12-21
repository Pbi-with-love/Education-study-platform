const { TEST_DATABASE_URL, TEST_REDIS_URL } = process.env;
if (
  TEST_DATABASE_URL !== 'postgres://camlynh@127.0.0.1:5432/education_online_test' ||
  TEST_REDIS_URL !== 'redis://127.0.0.1:6379/15'
)
  throw Error('Set TEST_DATABASE_URL and TEST_REDIS_URL to the dedicated local test stores');
export const databaseUrl = TEST_DATABASE_URL + '?sslmode=disable';
export const redisUrl = TEST_REDIS_URL;
