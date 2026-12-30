SET LOCAL TIME ZONE 'Asia/Kolkata';
INSERT INTO coaches SELECT n,'C'||n FROM generate_series(1,5)n ON CONFLICT DO NOTHING;
INSERT INTO seats SELECT (c.id-1)*40+n,c.id,n,(ARRAY['Window','Aisle','Aisle','Window','Lower','Upper','Upper','Lower'])[(n-1)%8+1] FROM coaches c,generate_series(1,40)n ON CONFLICT DO NOTHING;

-- Keep the departure window open across restarts without resetting existing runs.
CREATE OR REPLACE FUNCTION refresh_calendar() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM runs WHERE train=101 AND service_date=current_date+13 AND simulation IS NULL) THEN RETURN; END IF;
 PERFORM pg_advisory_xact_lock(774811);
 INSERT INTO runs(id,train,service_date)
 SELECT 100000000 + (current_date+i-date '2000-01-01')*20000+t.id,t.id,current_date+i
 FROM trains t,generate_series(0,13)i
 WHERE (t.day_mask & (1<<extract(dow FROM current_date+i)::int))<>0
 AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.train=101 AND r.service_date=current_date+i AND r.simulation IS NULL)
 ORDER BY i,t.id ON CONFLICT DO NOTHING;
 INSERT INTO run_seats SELECT r.id,s.id FROM runs r CROSS JOIN seats s
 WHERE r.simulation IS NULL AND r.train<=220 AND r.service_date BETWEEN current_date AND current_date+13
 AND s.coach<=3 AND s.num<=24 ON CONFLICT DO NOTHING;
END $$;
SELECT refresh_calendar();

-- Demonstration passengers on opening day and the original benchmark corridor.
DO $$
DECLARE uid int;
BEGIN
 INSERT INTO users(token_hash) VALUES(digest(gen_random_bytes(32),'sha256')) RETURNING id INTO uid;
 CREATE TEMP TABLE fixtures ON COMMIT DROP AS
 SELECT r.id AS rid, s.id AS seat, (s.id%3)%legs AS a, greatest(1+(s.id%3)%legs,legs-(s.id%3)) AS b
 FROM runs r JOIN trains t ON r.train=t.id JOIN (SELECT route,max(idx) AS legs FROM route_stops GROUP BY route) l ON l.route=t.route
 CROSS JOIN unnest(ARRAY[2,5,9,12,15,18,21,24,41,47,50,82,85,91,93,98,103,46,58,61]) WITH ORDINALITY s(id,k)
 WHERE r.train<=220 AND (r.service_date=current_date OR r.train=101) AND r.simulation IS NULL
 AND s.k<=CASE WHEN r.train=101 THEN 14 ELSE 5+(r.train*11)%16 END
 AND NOT EXISTS(SELECT 1 FROM bookings WHERE run=r.id);
 INSERT INTO bookings(owner,run,origin,destination,qty,preferred) SELECT uid,rid,a,b,1,seat FROM fixtures;
 INSERT INTO passengers SELECT id,1,'Sample traveller' FROM bookings WHERE owner=uid;
 INSERT INTO allocations SELECT id,run,preferred,int4range(origin,destination),true FROM bookings WHERE owner=uid;
 UPDATE bookings SET status='HELD' WHERE owner=uid;
 UPDATE bookings SET status='PAYMENT_PENDING' WHERE owner=uid;
 INSERT INTO payments(booking,outcome) SELECT id,'SUCCESS' FROM bookings WHERE owner=uid;
 UPDATE bookings SET status='CONFIRMED' WHERE owner=uid;
 INSERT INTO feed(event) SELECT e.id FROM audit e JOIN bookings b ON e.booking=b.id WHERE b.owner=uid;
 UPDATE outbox SET delivered=now() WHERE event IN (SELECT e.id FROM audit e JOIN bookings b ON e.booking=b.id WHERE b.owner=uid);
END $$;
COMMIT;
