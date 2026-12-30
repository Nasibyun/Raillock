#include "engine.hpp"
namespace rl {
J failLab(Tx &t, int user, const J &body) {
    auto mode =
        option(body, "mode", "rollback", {"rollback", "duplicate", "timeout", "delayed", "outbox"});
    int sid =
        t.exec("INSERT INTO simulations(owner,config,status) VALUES($1,$2,'complete') RETURNING id",
               pqxx::params{user, dump(body)})
            .one_row()[0]
            .as<int>();
    Request q;
    q.run =
        t.exec(
             "INSERT INTO runs(train,service_date,simulation) VALUES(101,current_date,$1) RETURNING id",
             pqxx::params{sid})
            .one_row()[0]
            .as<int>();
    t.exec("INSERT INTO run_seats VALUES($1,1)", pqxx::params{q.run});
    J out;
    auto snapshot = [&]() {
        J s;
        s["checks"] = parse(t.exec("SELECT check_run($1)", pqxx::params{q.run}).one_row()[0].c_str());
        s["active"] =
            t.exec("SELECT count(*) FROM allocations WHERE run=$1 AND active", pqxx::params{q.run})
                .one_row()[0]
                .as<int>();
        s["payments"] = t.exec("SELECT count(*) FROM payments p JOIN bookings b ON p.booking=b.id WHERE "
                               "b.run=$1 AND outcome='SUCCESS'",
                               pqxx::params{q.run})
                            .one_row()[0]
                            .as<int>();
        s["pendingEvents"] =
            t.exec("SELECT count(*) FROM outbox o JOIN audit e ON e.id=o.event JOIN bookings b ON "
                   "b.id=e.booking WHERE b.run=$1 AND o.delivered IS NULL",
                   pqxx::params{q.run})
                .one_row()[0]
                .as<int>();
        return s;
    };
    out["before"] = snapshot();
    t.exec("SAVEPOINT injection");
    int id = reserve(t, user, q);
    if (mode == "timeout")
        payment(t, id, "timeout");
    if (mode == "delayed")
        t.exec("UPDATE holds SET expires=clock_timestamp() WHERE booking=$1", pqxx::params{id});
    if (mode == "duplicate" || mode == "outbox")
        payment(t, id, "success");
    out["during"] = snapshot();
    out["first"] = booking(t, id)["status"];
    if (mode == "rollback") {
        t.exec("ROLLBACK TO SAVEPOINT injection");
        id = reserve(t, user, q);
    }
    if (mode == "timeout")
        t.exec("UPDATE payments SET due=clock_timestamp() WHERE booking=$1", pqxx::params{id});
    if (mode == "duplicate")
        payment(t, id, "success");
    if (mode == "delayed" || mode == "timeout")
        maintain(t, q.run);
    if (mode == "outbox") {
        t.exec("SAVEPOINT delivery");
        auto deliver = [&]() {
            t.exec("INSERT INTO feed(event) SELECT event FROM outbox o JOIN audit a ON a.id=o.event "
                   "WHERE a.booking=$1 ON CONFLICT DO NOTHING",
                   pqxx::params{id});
            t.exec("UPDATE outbox SET delivered=now() WHERE event IN (SELECT id FROM audit WHERE "
                   "booking=$1)",
                   pqxx::params{id});
        };
        deliver();
        t.exec("ROLLBACK TO SAVEPOINT delivery");
        out["during"] = snapshot();
        deliver();
        deliver();
    }
    out["after"] = snapshot();
    out["booking"] = booking(t, id);
    return out;
}
} // namespace rl
