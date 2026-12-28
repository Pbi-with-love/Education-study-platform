-- Only public application tables. The migration runner's bookkeeping is external.
SELECT json_object_agg(t.relname, json_build_object(
  'columns', (
    SELECT json_agg(json_build_object(
      'name', a.attname, 'type', format_type(a.atttypid, a.atttypmod),
      'required', a.attnotnull, 'identity', a.attidentity,
      'default', pg_get_expr(d.adbin, d.adrelid)
    ) ORDER BY a.attnum)
    FROM pg_attribute a LEFT JOIN pg_attrdef d
      ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
  ),
  'constraints', (
    SELECT json_agg(json_build_object(
      'name', c.conname, 'kind', c.contype, 'sql', pg_get_constraintdef(c.oid),
      'keys', ARRAY(SELECT attname FROM unnest(c.conkey) k JOIN pg_attribute a
        ON a.attrelid = t.oid AND a.attnum = k ORDER BY array_position(c.conkey,k)),
      'parent', (SELECT relname FROM pg_class WHERE oid = c.confrelid),
      'refs', ARRAY(SELECT attname FROM unnest(c.confkey) k JOIN pg_attribute a
        ON a.attrelid = c.confrelid AND a.attnum = k ORDER BY array_position(c.confkey,k)),
      'delete', c.confdeltype, 'update', c.confupdtype
    ) ORDER BY c.conname)
    FROM pg_constraint c WHERE c.conrelid = t.oid
  ),
  'indexes', (
    SELECT json_agg(pg_get_indexdef(i.indexrelid) ORDER BY i.indexrelid::regclass::text)
    FROM pg_index i WHERE i.indrelid = t.oid AND NOT EXISTS
      (SELECT FROM pg_constraint c WHERE c.conrelid = t.oid AND c.conindid = i.indexrelid)
  ),
  'triggers', (
    SELECT json_agg(pg_get_triggerdef(g.oid) ORDER BY g.tgname)
    FROM pg_trigger g WHERE g.tgrelid = t.oid AND NOT g.tgisinternal
  )
) ORDER BY t.relname)
FROM pg_class t WHERE t.relnamespace = 'public'::regnamespace AND t.relkind IN ('r','p');
