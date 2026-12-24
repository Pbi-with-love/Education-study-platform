import { expect, it } from 'vitest';
import { testStores } from '../helpers/env.ts';

const database = 'postgres://camlynh@127.0.0.1:5432/education_online_test';
const redis = 'redis://127.0.0.1:6379/15';
const error = new Error('Set TEST_DATABASE_URL and TEST_REDIS_URL to the dedicated local test stores');

it.each([
  [database, redis],
  ['postgresql://runner@localhost/education_online_test_012', 'redis://localhost/1'],
  ['postgres://runner:local@127.0.0.1/education_online_test_a_2', 'redis://127.0.0.1:6380/10'],
])('returns dedicated local stores (case %#)', (databaseUrl, redisUrl) => {
  expect(testStores(databaseUrl, redisUrl)).toEqual({
    databaseUrl: databaseUrl + '?sslmode=disable',
    redisUrl,
  });
});

it.each([
  undefined,
  'postgres://user@evil.test/education_online_test',
  'postgres://user@127.0.0.1.evil.test/education_online_test',
  'postgres://user:local' + '@127.0.0.1@evil.test/education_online_test',
  database + '?host=evil.test',
  database + '#fragment',
  'postgres://user@localhost/education_online',
  database + 'ing',
  database + '_',
  database + '_UPPER',
  database + '_a-b',
  'mysql://user@localhost/education_online_test',
])('rejects invalid database without disclosing the URL (case %#)', (url) => {
  expect(() => testStores(url, redis)).toThrow(error);
});

it.each([
  undefined,
  'redis://evil.test/1',
  'redis://localhost/0',
  'redis://localhost/16',
  'redis://localhost',
  'redis://user@localhost/1',
  'rediss://localhost/1',
  redis + '?option=1',
  redis + '#fragment',
])('rejects invalid Redis without disclosing the URL (case %#)', (url) => {
  expect(() => testStores(database, url)).toThrow(error);
});
