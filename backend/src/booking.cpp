#include "engine.hpp"
namespace rl {
std::vector<Seat> inventory(Tx &t, int run) {
    std::vector<Seat> seats;
    auto rows = t.exec(R"(SELECT s.id,s.coach,s.num,s.kind,lower(a.span),upper(a.span),
 (SELECT max(rs2.idx) FROM route_stops rs2 JOIN trains t ON rs2.route=t.route JOIN runs r ON r.train=t.id WHERE r.id=$1)
 FROM run_seats rs JOIN seats s ON rs.seat=s.id LEFT JOIN allocations a ON a.run=rs.run AND a.seat=s.id AND a.active
 WHERE rs.run=$1 ORDER BY s.id)",
                       pqxx::params{run});
    for (auto r : rows) {
        int id = r[0].as<int>();
        if (seats.empty() || seats.back().id != id)
            seats.push_back({id, r[1].as<int>(), r[2].as<int>(), r[3].c_str(), Mask(r[6].as<int>())});
        if (!r[4].is_null())
            seats.back().used.mark(r[4].as<int>(), r[5].as<int>());
    }
    return seats;
}
void lockRun(Tx &t, int run) {
    auto begin = Clock::now();
    if (t.exec("SELECT id FROM runs WHERE id=$1 FOR UPDATE", pqxx::params{run}).empty())
        throw Error{404, "Unknown service"};
    stats.locking += ms(begin);
}
void transition(Tx &t, int id, std::string status) {
    t.exec("UPDATE bookings SET status=$2 WHERE id=$1", pqxx::params{id, status});
}
static void assign(Tx &t, int id, const Request &q, const std::vector<int> &plan) {
    // Speculative insertion lets concurrent exclusion checks back out without
    // waiting in a cycle. Replan the whole group if any one seat lost the race.
    for (int s : plan) {
        auto inserted = t.exec("INSERT INTO allocations VALUES($1,$2,$3,int4range($4,$5),true) "
                               "ON CONFLICT DO NOTHING RETURNING seat",
                               pqxx::params{id, q.run, s, q.a, q.b});
        if (inserted.empty())
            throw Conflict{};
    }
    t.exec("INSERT INTO holds VALUES($1,clock_timestamp()+$2*interval '1 second',true)",
           pqxx::params{id, q.ttl});
    transition(t, id, "HELD");
}
int reserve(Tx &t, int user, const Request &q) {
    if (q.a < 0 || q.a >= q.b)
        throw Error{400, "Choose a later destination"};
    if (q.lock == "pessimistic") {
        lockRun(t, q.run);
        maintain(t, q.run);
    }
    int revision = 0;
    if (q.lock == "optimistic")
        revision =
            t.exec("SELECT revision FROM runs WHERE id=$1", pqxx::params{q.run}).one_row()[0].as<int>();
    auto seats = inventory(t, q.run);
    if (seats.empty() || q.b > seats.front().used.size())
        throw Error{400, "Journey exceeds the selected route"};
    auto plan = choose(seats, q);
    if (q.seat && std::none_of(seats.begin(), seats.end(), [&](auto &s) { return s.id == q.seat; }))
        throw Error{400, "Invalid seat"};
    if (plan.empty() && !q.wait)
        return 0;

    if (q.lock == "optimistic" &&
        t.exec("UPDATE runs SET revision=revision+1 WHERE id=$1 AND revision=$2 RETURNING id",
               pqxx::params{q.run, revision})
            .empty())
        throw Conflict{};
    int id =
        t.exec(R"(INSERT INTO bookings(owner,run,origin,destination,qty,preferred,preference,algorithm)
 VALUES($1,$2,$3,$4,$5,nullif($6,0),$7,$8) RETURNING id)",
               pqxx::params{user, q.run, q.a, q.b, q.qty, q.seat, q.pref, q.algo})
            .one_row()[0]
            .as<int>();
    t.exec("INSERT INTO passengers SELECT $1,i,$2::text||CASE WHEN i=1 THEN '' ELSE ' '||i END FROM "
           "generate_series(1,$3)i",
           pqxx::params{id, q.alias, q.qty});
    if (plan.empty()) {
        transition(t, id, "WAITLISTED");
        t.exec("INSERT INTO waitlist(booking,reason) VALUES($1,'No compatible group of free seats')",
               pqxx::params{id});
    } else
        assign(t, id, q, plan);
    return id;
}
void promote(Tx &t, int run) {
    auto waiting = t.exec(
        R"(SELECT b.* FROM bookings b JOIN waitlist w ON w.booking=b.id WHERE run=$1 AND status='WAITLISTED'
 ORDER BY w.entered,b.id FOR UPDATE OF b SKIP LOCKED)",
        pqxx::params{run});
    if (waiting.empty())
        return;
    auto seats = inventory(t, run);
    for (auto r : waiting) {
        Request q;
        q.run = run;
        q.a = r["origin"].as<int>();
        q.b = r["destination"].as<int>();
        q.qty = r["qty"].as<int>();
        q.seat = r["preferred"].as<int>(0);
        q.pref = r["preference"].c_str();
        q.algo = r["algorithm"].c_str();
        int id = r["id"].as<int>();
        auto plan = choose(seats, q);
        if (plan.empty())
            continue;
        assign(t, id, q, plan);
        t.exec("UPDATE waitlist SET promoted=clock_timestamp(),reason=NULL WHERE booking=$1",
               pqxx::params{id});
        for (auto &s : seats)
            if (std::find(plan.begin(), plan.end(), s.id) != plan.end())
                s.used.mark(q.a, q.b);
    }
}
J booking(Tx &t, int id) {
    if (!id) {
        J j;
        j["status"] = "REJECTED";
        return j;
    }
    return parse(
        t.exec(
             R"(SELECT jsonb_build_object('id',b.id,'run',b.run,'ref',ref,'status',status,'a',origin,'b',destination,'qty',qty,
 'passenger',(SELECT alias FROM passengers WHERE booking=b.id AND ordinal=1),
 'seats',coalesce((SELECT jsonb_agg(seat ORDER BY seat) FROM allocations WHERE booking=b.id),'[]'),
 'remaining',CASE WHEN h.open THEN greatest(0,ceil(extract(epoch FROM h.expires-clock_timestamp()))) END,
 'position',CASE WHEN status='WAITLISTED' THEN (SELECT count(*) FROM waitlist x JOIN bookings y ON y.id=x.booking WHERE y.run=b.run AND y.status='WAITLISTED' AND (x.entered,x.booking)<=(w.entered,w.booking)) END,
 'compatible',(SELECT count(*) FROM run_seats rs WHERE rs.run=b.run AND (preferred IS NULL OR preferred=rs.seat)
 AND NOT EXISTS(SELECT 1 FROM allocations x WHERE x.run=rs.run AND x.seat=rs.seat AND x.active AND x.span && int4range(b.origin,b.destination))),
 'waitSeconds',extract(epoch FROM coalesce(w.promoted,clock_timestamp())-w.entered)::int,'promoted',promoted,'reason',reason,
 'history',(SELECT jsonb_agg(jsonb_build_object('at',at,'state',e.status) ORDER BY e.id) FROM audit e WHERE e.booking=b.id))
 FROM bookings b LEFT JOIN holds h ON h.booking=b.id LEFT JOIN waitlist w ON w.booking=b.id WHERE b.id=$1)",
             pqxx::params{id})
            .one_row()[0]
            .c_str());
}
} // namespace rl
