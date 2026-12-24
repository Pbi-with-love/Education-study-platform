import { runJob } from './boot.ts';
import { db } from './fixtures.ts';

// Other test files leave events waiting, and one run takes at most 100.
export async function drain() {
  for (let run = 0; run < 100; run++) {
    await runJob('events');
    const left = await db.query('SELECT 1 FROM domain_events WHERE processed_at IS NULL AND attempts < 5 LIMIT 1');
    if (!left.rowCount) return;
  }
  throw Error('Events are still waiting');
}
