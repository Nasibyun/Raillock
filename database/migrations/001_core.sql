BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE users(id serial PRIMARY KEY, token_hash bytea UNIQUE NOT NULL, created timestamptz NOT NULL DEFAULT now());
CREATE TABLE stations(id int PRIMARY KEY, code text UNIQUE NOT NULL, name text NOT NULL);
CREATE TABLE routes(id int PRIMARY KEY, name text NOT NULL);
CREATE TABLE route_stops(route int REFERENCES routes, idx int CHECK(idx>=0), station int REFERENCES stations NOT NULL,
 PRIMARY KEY(route,idx));
CREATE TABLE trains(id int PRIMARY KEY, name text NOT NULL, route int REFERENCES routes NOT NULL, departure time NOT NULL, public_number text UNIQUE NOT NULL, day_mask int NOT NULL CHECK(day_mask BETWEEN 1 AND 127));
CREATE TABLE coaches(id int PRIMARY KEY, code text UNIQUE NOT NULL);
CREATE TABLE seats(id int PRIMARY KEY, coach int REFERENCES coaches NOT NULL, num int NOT NULL CHECK(num>0),
 kind text NOT NULL CHECK(kind IN ('Window','Aisle','Lower','Upper')), UNIQUE(coach,num));
CREATE TABLE simulations(id serial PRIMARY KEY, owner int REFERENCES users NOT NULL, config jsonb NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','stopping','stopped','complete','error')),
 report jsonb NOT NULL DEFAULT '{}', created timestamptz DEFAULT now(), heartbeat timestamptz DEFAULT now());
CREATE UNIQUE INDEX one_active_sim ON simulations ((true)) WHERE status IN ('queued','running','stopping');
CREATE TABLE runs(id serial PRIMARY KEY, train int REFERENCES trains NOT NULL, service_date date NOT NULL,
 simulation int REFERENCES simulations, revision bigint NOT NULL DEFAULT 0,
 UNIQUE NULLS NOT DISTINCT (train, service_date, simulation));
CREATE TABLE run_seats(run int REFERENCES runs, seat int REFERENCES seats, PRIMARY KEY(run,seat));
CREATE TABLE bookings(id serial PRIMARY KEY, ref text UNIQUE NOT NULL DEFAULT 'RL-'||upper(encode(gen_random_bytes(6),'hex')),
 owner int REFERENCES users NOT NULL, run int REFERENCES runs NOT NULL, origin int NOT NULL, destination int NOT NULL,
 qty int NOT NULL CHECK(qty BETWEEN 1 AND 6), preferred int, preference text NOT NULL DEFAULT 'Any',
 algorithm text NOT NULL DEFAULT 'first', status text NOT NULL DEFAULT 'CREATED', created timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(0<=origin AND origin<destination), UNIQUE(id,run), FOREIGN KEY(run,preferred) REFERENCES run_seats);
CREATE INDEX owner_history ON bookings(owner,id DESC);
CREATE INDEX run_history ON bookings(run,id);
CREATE TABLE passengers(booking int REFERENCES bookings, ordinal int, alias text NOT NULL CHECK(length(alias) BETWEEN 1 AND 48), PRIMARY KEY(booking,ordinal));
CREATE TABLE allocations(booking int, run int NOT NULL, seat int NOT NULL, span int4range NOT NULL CHECK(NOT isempty(span) AND NOT upper_inf(span) AND NOT lower_inf(span) AND lower(span)>=0),
 active boolean NOT NULL DEFAULT true, PRIMARY KEY(booking,seat), FOREIGN KEY(booking,run) REFERENCES bookings(id,run), FOREIGN KEY(run,seat) REFERENCES run_seats,
 EXCLUDE USING gist(run WITH =, seat WITH =, span WITH &&) WHERE (active));
CREATE INDEX active_run ON allocations(run,seat) WHERE active;
CREATE TABLE holds(booking int PRIMARY KEY REFERENCES bookings, expires timestamptz NOT NULL, open boolean NOT NULL DEFAULT true);
CREATE INDEX due_holds ON holds(expires) WHERE open;
CREATE TABLE waitlist(booking int PRIMARY KEY REFERENCES bookings, entered timestamptz NOT NULL DEFAULT clock_timestamp(), promoted timestamptz, reason text);
CREATE TABLE payments(id serial PRIMARY KEY, booking int REFERENCES bookings NOT NULL, outcome text NOT NULL CHECK(outcome IN ('PENDING','SUCCESS','FAILED','LATE','REFUND')),
 due timestamptz, created timestamptz DEFAULT clock_timestamp());
CREATE UNIQUE INDEX one_success ON payments(booking) WHERE outcome='SUCCESS';
CREATE UNIQUE INDEX one_pending ON payments(booking) WHERE outcome='PENDING';
CREATE UNIQUE INDEX one_refund ON payments(booking) WHERE outcome='REFUND';
CREATE INDEX settle_due ON payments(due) WHERE outcome='PENDING';
CREATE TABLE idempotency(owner int REFERENCES users, key text, payload jsonb NOT NULL, response jsonb, PRIMARY KEY(owner,key));
CREATE TABLE transitions(src text, dst text, PRIMARY KEY(src,dst));
INSERT INTO transitions VALUES ('CREATED','HELD'),('CREATED','WAITLISTED'),('WAITLISTED','HELD'),('WAITLISTED','CANCELLED'),
 ('HELD','PAYMENT_PENDING'),('HELD','EXPIRED'),('HELD','CANCELLED'),('PAYMENT_PENDING','CONFIRMED'),
 ('PAYMENT_PENDING','FAILED'),('PAYMENT_PENDING','EXPIRED'),('PAYMENT_PENDING','CANCELLED'),
 ('CONFIRMED','REFUND_PENDING'),('REFUND_PENDING','REFUNDED');
CREATE TABLE audit(id bigserial PRIMARY KEY, booking int REFERENCES bookings NOT NULL, previous text, status text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX audit_by_booking ON audit(booking,id);
CREATE TABLE outbox(event bigint PRIMARY KEY REFERENCES audit, delivered timestamptz);
CREATE INDEX undelivered ON outbox(event) WHERE delivered IS NULL;
CREATE TABLE feed(event bigint PRIMARY KEY REFERENCES audit, published timestamptz DEFAULT clock_timestamp());
CREATE FUNCTION log_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE eid bigint;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'CREATED' OR NOT EXISTS(SELECT 1 FROM runs r JOIN trains t ON r.train=t.id JOIN route_stops s ON t.route=s.route
    WHERE r.id=NEW.run AND s.idx=NEW.destination) THEN RAISE EXCEPTION 'invalid new booking'; END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM transitions WHERE src=OLD.status AND dst=NEW.status) THEN
  RAISE EXCEPTION 'illegal transition % to %',OLD.status,NEW.status;
 END IF;
 INSERT INTO audit(booking,previous,status) VALUES(NEW.id,OLD.status,NEW.status) RETURNING id INTO eid;
 INSERT INTO outbox(event) VALUES(eid);
 RETURN NEW;
END $$;
CREATE TRIGGER state_guard AFTER INSERT OR UPDATE OF status ON bookings FOR EACH ROW EXECUTE FUNCTION log_transition();
CREATE FUNCTION immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable audit log'; END $$;
CREATE TRIGGER no_edits BEFORE UPDATE OR DELETE ON audit FOR EACH ROW EXECUTE FUNCTION immutable();
CREATE FUNCTION check_run(rid int) RETURNS jsonb LANGUAGE sql STABLE AS $$
WITH b AS (SELECT * FROM bookings WHERE run=rid), a AS (SELECT * FROM allocations WHERE run=rid AND active),
 counts AS (SELECT b.*, (SELECT count(*) FROM a WHERE booking=b.id) n FROM b)
SELECT jsonb_build_object(
 'overlaps',(SELECT count(*) FROM a x JOIN a y ON x.seat=y.seat AND x.booking<y.booking AND x.span && y.span),
 'missing',(SELECT count(*) FROM counts WHERE status IN ('HELD','PAYMENT_PENDING','CONFIRMED') AND n<>qty),
 'wrongSpan',(SELECT count(*) FROM a JOIN b ON b.id=a.booking WHERE span<>int4range(origin,destination)),
 'unreleased',(SELECT count(*) FROM counts WHERE status NOT IN ('HELD','PAYMENT_PENDING','CONFIRMED') AND n>0),
 'holds',(SELECT count(*) FROM b LEFT JOIN holds h ON h.booking=b.id WHERE (b.status IN ('HELD','PAYMENT_PENDING'))<>coalesce(h.open,false)),
 'payments',(SELECT count(*) FROM b WHERE (SELECT count(*) FROM payments WHERE booking=b.id AND outcome='SUCCESS')<>
 (b.status IN ('CONFIRMED','REFUND_PENDING','REFUNDED'))::int),
 'transitions',(SELECT count(*) FROM audit e JOIN b ON b.id=e.booking WHERE previous IS NOT NULL AND NOT EXISTS(SELECT FROM transitions WHERE src=previous AND dst=e.status)),
 'waitlist',(SELECT count(*) FROM b LEFT JOIN waitlist w ON w.booking=b.id WHERE
 (b.status='WAITLISTED' AND (w.booking IS NULL OR promoted IS NOT NULL)) OR (promoted IS NOT NULL AND NOT EXISTS(SELECT 1 FROM audit WHERE booking=b.id AND previous='WAITLISTED' AND status='HELD'))),
 'orphans',(SELECT count(*) FROM a LEFT JOIN b ON b.id=a.booking WHERE b.id IS NULL),
 'unfinished',(SELECT count(*) FROM b WHERE status='CREATED'))
$$;
COMMIT;
