import type { QueryResult, QueryResultRow } from 'pg';
export function rows<T extends QueryResultRow>(...rows: T[]): Promise<QueryResult<T>> {
  return Promise.resolve({ rows, rowCount: rows.length, command: 'SELECT', oid: 0, fields: [] });
}
// Supply only the methods exercised by a test. Unexpected calls fail immediately.
export function fake<T>(methods: Partial<NoInfer<T>>): T {
  return methods as T;
}
