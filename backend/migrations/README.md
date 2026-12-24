# PostgreSQL migrations

## Supabase upgrade

1. Use a direct connection or the session pooler on port 5432. The transaction pooler on port 6543 cannot preserve the session-level advisory lock used by the migration runner.
2. Append `?sslmode=no-verify` to match the app's SSL settings. This encrypts traffic without checking the server certificate. With `sslmode=require`, pg 8 can reject the certificate.
3. From `backend/`, run the following command and paste the URL at the hidden prompt to keep the password out of shell history. The exported variable overrides `backend/.env`. Without it the command uses that file.

   ```sh
   read -rs DATABASE_URL && export DATABASE_URL
   ```

4. Back up the database and keep the dump outside Git. Use the same URL with `sslmode=require` because libpq does not recognize `no-verify`.

   ```sh
   pg_dump "${DATABASE_URL%no-verify}require" -Fc -f "$HOME/backup-before-014.dump"
   ```

5. Before applying 0002 to an existing database, preview the affected row counts in the SQL editor.

   ```sql
   -- Extra open sessions
   SELECT count(*) FROM (
       SELECT row_number() OVER (PARTITION BY room_id ORDER BY started_at, id) AS pos
       FROM room_sessions WHERE ended_at IS NULL
   ) s WHERE pos > 1;

   -- Open attendance rows that will close, including those in extra sessions
   WITH kept AS (
       SELECT DISTINCT ON (room_id) id FROM room_sessions
       WHERE ended_at IS NULL ORDER BY room_id, started_at, id
   ), attendance AS (
       SELECT session_id,
              row_number() OVER (PARTITION BY session_id, user_id ORDER BY joined_at, id) AS pos
       FROM session_participants WHERE left_at IS NULL
   )
   SELECT count(*) FROM attendance a LEFT JOIN kept k ON k.id = a.session_id
   WHERE k.id IS NULL OR a.pos > 1;

   -- Messages that will get a room
   SELECT count(*) FROM room_messages m JOIN room_sessions s ON s.id = m.session_id
   WHERE m.room_id IS NULL;

   -- Messages that will be permanently deleted
   SELECT count(*) FROM room_messages m LEFT JOIN room_sessions s ON s.id = m.session_id
   WHERE m.room_id IS NULL AND s.room_id IS NULL;
   ```

   Before applying 0006, count the AI chat messages. They are deleted for good and only the backup has them.

   ```sql
   SELECT count(*) FROM room_messages WHERE message_type = 'ai';
   ```

6. Stop the backend, run `npm run db:migrate` from `backend/`, then start the new version after success. This command handles empty databases, first adoption of the old `schema.sql` and every later upgrade. A failure rolls back the entire run.
   After `0008_domain-events.sql`, also run `npm run progress:rebuild` once, with the same `DATABASE_URL`. Until then older study days show 0.
7. Check the applied migrations in the SQL editor.

   ```sql
   SELECT name, run_on FROM pgmigrations ORDER BY id;
   ```

   Then run `unset DATABASE_URL` in the shell.

## Adding migrations

Use the next number and the filename pattern `NNNN_<slug>.sql`. Omit `BEGIN` and `COMMIT` because the runner manages the transaction. Never edit a merged migration. Migrations are forward only. To undo a change, add a corrective migration or restore the backup.
