-- Run on the seeded database. IDs refer to its first service.
SELECT min(id) AS demo_run FROM runs WHERE train=101 AND simulation IS NULL \gset
ANALYZE;
EXPLAIN (ANALYZE, BUFFERS)
 SELECT seat FROM allocations WHERE run=:demo_run AND active AND span && int4range(1,4);
EXPLAIN (ANALYZE, BUFFERS)
 SELECT 1 FROM allocations WHERE run=:demo_run AND seat=2 AND active AND span && int4range(2,5);
EXPLAIN (ANALYZE, BUFFERS)
 SELECT booking FROM holds WHERE open AND expires<=clock_timestamp() ORDER BY expires LIMIT 32;
EXPLAIN (ANALYZE, BUFFERS)
 SELECT event FROM outbox WHERE delivered IS NULL ORDER BY event LIMIT 500;
