const localDatabase =
  /^postgres(?:ql)?:\/\/[^\s:/@?#\\]+(?::[^\s/@?#\\]*)?@(?:127\.0\.0\.1|localhost)(?::\d+)?\/education_online_test(?:_[a-z0-9_]+)?$/;
const localRedis = /^redis:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/(?:[1-9]|1[0-5])$/;

export function testStores(databaseUrl: string | undefined, redisUrl: string | undefined) {
  if (!databaseUrl || !localDatabase.test(databaseUrl) || !redisUrl || !localRedis.test(redisUrl)) {
    throw Error('Set TEST_DATABASE_URL and TEST_REDIS_URL to the dedicated local test stores');
  }
  return { databaseUrl: databaseUrl + '?sslmode=disable', redisUrl };
}

export const { databaseUrl, redisUrl } = testStores(
  process.env.TEST_DATABASE_URL,
  process.env.TEST_REDIS_URL,
);
