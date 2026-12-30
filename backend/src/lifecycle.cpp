#include "api.hpp"
#include "engine.hpp"
#include <iostream>
#include <thread>
namespace rl {
static void release(Tx &t, int id, std::string state) {
    t.exec("UPDATE allocations SET active=false WHERE booking=$1", pqxx::params{id});
    t.exec("UPDATE holds SET open=false WHERE booking=$1", pqxx::params{id});
    transition(t, id, state);
}
// All callers lock the run before the booking. A deadline equality belongs to expiry.
std::string payment(Tx &t, int id, std::string mode) {
    auto r =
        t.exec(
             R"(SELECT b.status,b.run,h.expires>clock_timestamp() AS valid FROM bookings b LEFT JOIN holds h ON b.id=h.booking WHERE b.id=$1 FOR UPDATE OF b)",
             pqxx::params{id})
            .one_row();
    std::string state = r[0].c_str();
    int run = r[1].as<int>();
    if (state == "CONFIRMED" || state == "REFUNDED" || state == "FAILED")
        return state;
    if (state == "WAITLISTED")
        throw Error{409, "Wait for promotion"};
    if (state == "CANCELLED" || state == "EXPIRED" || !r[2].as<bool>(false)) {
        if (state == "HELD" || state == "PAYMENT_PENDING") {
            release(t, id, "EXPIRED");
            promote(t, run);
            state = "EXPIRED";
        }
        if (t.exec("UPDATE payments SET outcome='LATE' WHERE booking=$1 AND outcome='PENDING' RETURNING "
                   "id",
                   pqxx::params{id})
                .empty() &&
            state == "EXPIRED")
            t.exec("INSERT INTO payments(booking,outcome) SELECT $1,'LATE' WHERE NOT EXISTS(SELECT 1 "
                   "FROM payments WHERE booking=$1 AND outcome='LATE')",
                   pqxx::params{id});
        return state;
    }
    if (state == "HELD") {
        transition(t, id, "PAYMENT_PENDING");
        int delay = mode == "late" ? 125 : mode == "delayed" ? 5 : mode == "timeout" ? 3 : 0;
        t.exec("INSERT INTO payments(booking,outcome,due) "
               "VALUES($1,'PENDING',clock_timestamp()+$2*interval '1 second')",
               pqxx::params{id, delay});
        if (delay)
            return "PAYMENT_PENDING";
    } else if (mode != "settle")
        return state;
    bool fail = mode == "fail";
    t.exec("UPDATE payments SET outcome=$2 WHERE booking=$1 AND outcome='PENDING'",
           pqxx::params{id, fail ? "FAILED" : "SUCCESS"});
    if (fail) {
        release(t, id, "FAILED");
        promote(t, run);
        return "FAILED";
    }
    t.exec("UPDATE holds SET open=false WHERE booking=$1", pqxx::params{id});
    transition(t, id, "CONFIRMED");
    return "CONFIRMED";
}
std::string cancel(Tx &t, int id) {
    auto r =
        t.exec("SELECT status,run FROM bookings WHERE id=$1 FOR UPDATE", pqxx::params{id}).one_row();
    std::string state = r[0].c_str();
    if (state == "CONFIRMED") {
        release(t, id, "REFUND_PENDING");
        t.exec("INSERT INTO payments(booking,outcome) VALUES($1,'REFUND')", pqxx::params{id});
        transition(t, id, "REFUNDED");
        state = "REFUNDED";
    } else if (state == "WAITLISTED" || state == "HELD" || state == "PAYMENT_PENDING") {
        release(t, id, "CANCELLED");
        state = "CANCELLED";
    } else
        return state;
    promote(t, r[1].as<int>());
    return state;
}
void maintain(Tx &t, int run) {
    auto due =
        t.exec("SELECT b.id FROM bookings b JOIN holds h ON b.id=h.booking WHERE b.run=$1 AND h.open "
               "AND h.expires<=clock_timestamp() ORDER BY b.id FOR UPDATE OF b SKIP LOCKED",
               pqxx::params{run});
    for (auto r : due)
        release(t, r[0].as<int>(), "EXPIRED");
    if (!due.empty())
        promote(t, run);
    for (auto r : t.exec("SELECT b.id FROM bookings b JOIN payments p ON b.id=p.booking WHERE b.run=$1 "
                         "AND p.outcome='PENDING' AND p.due<=clock_timestamp() ORDER BY b.id",
                         pqxx::params{run}))
        payment(t, r[0].as<int>(), "settle");
}
void workers(std::stop_token stop) {
    while (!stop.stop_requested()) {
        try {
            auto changed = transaction([](Tx &t) {
                auto runs = t.exec(R"(SELECT id FROM runs WHERE id IN (
 SELECT b.run FROM bookings b JOIN holds h ON b.id=h.booking WHERE h.open AND h.expires<=clock_timestamp()
 UNION SELECT b.run FROM bookings b JOIN payments p ON b.id=p.booking WHERE p.outcome='PENDING' AND p.due<=clock_timestamp())
 ORDER BY id LIMIT 8 FOR UPDATE SKIP LOCKED)");
                for (auto r : runs)
                    maintain(t, r[0].as<int>());
                auto sent = t.exec(
                    R"(WITH batch AS (SELECT event FROM outbox WHERE delivered IS NULL ORDER BY event LIMIT 500 FOR UPDATE SKIP LOCKED),
 sent AS (INSERT INTO feed SELECT event,clock_timestamp() FROM batch ON CONFLICT DO NOTHING)
 UPDATE outbox SET delivered=clock_timestamp() FROM batch WHERE outbox.event=batch.event)");
                return J(sent.affected_rows() > 0);
            });
            if (changed.asBool())
                publish();
        } catch (...) {
            std::cerr << R"({"worker":"lifecycle","state":"retry"})" << std::endl;
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(500));
    }
}
} // namespace rl
