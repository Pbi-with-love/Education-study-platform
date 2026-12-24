import { describeError, type Logger } from './logger.ts';
import { transactional, type Database, type Pool } from './db.ts';

export type NewEvent = {
  type: string; roomId?: string | null; sessionId?: string | null; userId?: string | null; payload?: object;
};
export type DomainEvent = {
  type: string; roomId: string | null; sessionId: string | null; userId: string | null;
  payload: Record<string, unknown>;
};
// Method syntax on purpose: a handler may narrow the payload it expects.
export type EventHandlers = Record<string, { handle(event: DomainEvent, tx: Database): Promise<void> }['handle']>;

const MAX_ATTEMPTS = 5;
const PER_RUN = 100;

export async function recordEvents(tx: Database, events: NewEvent[]) {
  if (!events.length) return;
  await tx.query(
    `INSERT INTO domain_events(type,room_id,session_id,user_id,payload)
     SELECT e->>'type',(e->>'roomId')::uuid,(e->>'sessionId')::uuid,(e->>'userId')::uuid,COALESCE(e->'payload','{}')
     FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS list(e,n) ORDER BY n`,
    [JSON.stringify(events)],
  );
}

export function forgetUser(tx: Database, userId: string) {
  return tx.query('DELETE FROM domain_events WHERE user_id=$1', [userId]);
}

export async function processEvents(pool: Pool, logger: Logger, handlers: EventHandlers) {
  const { transaction } = transactional(pool, () => ({}));
  let after = '0';
  for (let handled = 0; handled < PER_RUN; handled++) {
    const done = await transaction(async (_, tx) => {
      const event = (await tx.query<DomainEvent & { id: string; attempts: number }>(
        `SELECT id,type,room_id AS "roomId",session_id AS "sessionId",user_id AS "userId",payload,attempts
         FROM domain_events WHERE processed_at IS NULL AND attempts<$1 AND id>$2
         ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`, [MAX_ATTEMPTS, after],
      )).rows[0];
      if (!event) return;
      await tx.query('SAVEPOINT handler');
      try {
        await handlers[event.type]?.(event, tx);
      } catch (error) {
        // The row stays locked, so no other runner takes it before the failure is stored.
        await tx.query('ROLLBACK TO SAVEPOINT handler');
        await tx.query('UPDATE domain_events SET attempts=attempts+1,last_error=$2 WHERE id=$1',
          [event.id, String(error)]);
        return { event, failure: { error } };
      }
      await tx.query('UPDATE domain_events SET processed_at=clock_timestamp() WHERE id=$1', [event.id]);
      return { event, failure: undefined };
    });
    if (!done) return;
    const { event, failure } = done;
    after = event.id;
    if (failure) logger.error({ err: describeError(failure.error) }, '[event ' + event.type + ' ' + event.id + ']'
      + (event.attempts + 1 >= MAX_ATTEMPTS ? ' giving up' : ''));
  }
}
