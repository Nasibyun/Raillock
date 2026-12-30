-- Adversarial writes using SQL alone. The outer transaction always rolls back.
BEGIN;
DO $$
DECLARE
  u int;
  rid int;
  bid int;
  failed boolean;
BEGIN
  INSERT INTO users(token_hash) VALUES(gen_random_bytes(32)) RETURNING id INTO u;
  INSERT INTO runs(train,service_date) VALUES(101,current_date+10000) RETURNING id INTO rid;
  INSERT INTO run_seats VALUES(rid,1);
  INSERT INTO bookings(owner,run,origin,destination,qty) VALUES(u,rid,0,3,1) RETURNING id INTO bid;
  INSERT INTO allocations VALUES(bid,rid,1,int4range(0,3),true);
  UPDATE bookings SET status='HELD' WHERE id=bid;
  INSERT INTO holds VALUES(bid,clock_timestamp()+interval '120 seconds',true);
  failed:=false;
  BEGIN
    UPDATE bookings SET status='CONFIRMED' WHERE id=bid;
  EXCEPTION WHEN raise_exception THEN failed:=true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'unpaid direct confirmation succeeded'; END IF;
  failed:=false;
  BEGIN
    DELETE FROM audit WHERE booking=bid;
  EXCEPTION WHEN raise_exception THEN failed:=true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'audit modification succeeded'; END IF;
  INSERT INTO bookings(owner,run,origin,destination,qty) VALUES(u,rid,3,6,1) RETURNING id INTO bid;
  INSERT INTO allocations VALUES(bid,rid,1,int4range(3,6),true);
  UPDATE bookings SET status='HELD' WHERE id=bid;
  INSERT INTO holds VALUES(bid,clock_timestamp()+interval '120 seconds',true);
  failed:=false;
  BEGIN
    INSERT INTO bookings(owner,run,origin,destination,qty) VALUES(u,rid,1,4,1) RETURNING id INTO bid;
    INSERT INTO allocations VALUES(bid,rid,1,int4range(1,4),true);
  EXCEPTION WHEN exclusion_violation THEN failed:=true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'overlap accepted'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each_text(check_run(rid)) WHERE value::integer<>0) THEN
    RAISE EXCEPTION 'guard check failed';
  END IF;
END $$;
ROLLBACK;
