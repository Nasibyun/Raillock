#include "api.hpp"
#include "cache.hpp"
#include <regex>
namespace rl {
namespace {
int owner(Tx &t, const Call &q) {
    auto r =
        t.exec("SELECT id FROM users WHERE token_hash=digest($1::text,'sha256')", pqxx::params{q.token});
    if (r.empty())
        throw Error{401, "Session missing or no longer valid"};
    return r[0][0].as<int>();
}
int validRun(Tx &t, int id) {
    if (t.exec("SELECT id FROM runs WHERE id=$1 AND simulation IS NULL AND service_date>=current_date",
               pqxx::params{id})
            .empty())
        throw Error{404, "No such run"};
    return id;
}
void validate(Tx &t, int id, int user, bool lock) {
    auto r = t.exec("SELECT b.run FROM bookings b JOIN runs r ON r.id=b.run WHERE b.id=$1 AND "
                    "b.owner=$2 AND r.simulation IS NULL",
                    pqxx::params{id, user});
    if (r.empty())
        throw Error{404, "Booking not found"};
    if (lock) {
        int rid = r[0][0].as<int>();
        lockRun(t, rid);
        maintain(t, rid);
    }
}
J mutate(Tx &t, int user, const Call &q) {
    const auto &b = q.body;
    const auto &p = q.path;
    std::smatch m;
    if (p == "holds" || p == "bookings") {
        Request x;
        x.run = validRun(t, number(b, "run", 0, 1, INT_MAX));
        int legs = t.exec("SELECT max(s.idx) FROM runs r JOIN trains t ON r.train=t.id JOIN route_stops "
                          "s ON t.route=s.route WHERE r.id=$1",
                          pqxx::params{x.run})
                       .one_row()[0]
                       .as<int>();
        x.a = number(b, "a", 0, 0, legs - 1);
        x.b = number(b, "b", legs, 1, legs);
        x.qty = number(b, "qty", 1, 1, 6);
        x.seat = number(b, "seat", 0, 0, 200);
        if (b.isMember("wait") && !b["wait"].isBool())
            throw Error{400, "Expected a boolean wait flag"};
        x.wait = b["wait"] == true;
        x.pref = option(b, "pref", "Any", {"Any", "Window", "Aisle", "Lower", "Upper"});
        x.algo = option(b, "algo", "first", {"first", "best", "fragment"});
        if (b.isMember("alias")) {
            if (!b["alias"].isString() || b["alias"].asString().empty() ||
                b["alias"].asString().size() > 40)
                throw Error{400, "Enter a short fictional alias"};
            x.alias = b["alias"].asString();
        }
        t.exec(R"(INSERT INTO run_seats SELECT $1,id FROM seats WHERE coach<=3 AND num<=24
          AND NOT EXISTS(SELECT 1 FROM run_seats WHERE run=$1) ORDER BY id ON CONFLICT DO NOTHING)",
               pqxx::params{x.run});
        return booking(t, reserve(t, user, x));
    }
    if (p == "payments/simulate") {
        int id = number(b, "booking", 0, 1, INT_MAX);
        validate(t, id, user, true);
        auto mode = option(b, "mode", "success",
                           {"success", "fail", "timeout", "delayed", "duplicate", "late", "lost"});
        payment(t, id, mode);
        if (mode == "duplicate")
            payment(t, id, mode);
        auto j = booking(t, id);
        if (mode == "lost" || mode == "timeout") {
            J response;
            response["uncertain"] = true;
            response["id"] = id;
            return response;
        }
        return j;
    }
    if (std::regex_match(p, m, std::regex("bookings/([0-9]{1,9})/cancel"))) {
        int id = std::stoi(m[1]);
        validate(t, id, user, true);
        cancel(t, id);
        return booking(t, id);
    }
    if (!q.admin)
        throw Error{403, "Operator access required"};
    if (p == "simulations")
        return startSimulation(t, user, b);
    if (p == "failures" && local())
        return failLab(t, user, b);
    if (std::regex_match(p, m, std::regex("simulations/([0-9]{1,9})/stop"))) {
        int id = std::stoi(m[1]);
        auto r = t.exec(
            "UPDATE simulations SET status=CASE WHEN status='queued' THEN 'stopped' ELSE 'stopping' END "
            "WHERE id=$1 AND owner=$2 AND status IN ('queued','running') RETURNING status",
            pqxx::params{id, user});
        if (r.empty())
            throw Error{409, "No running simulation for this session"};
        J j;
        j["status"] = r[0][0].c_str();
        return j;
    }
    throw Error{404, "Unknown operation"};
}
J read(Tx &t, const Call &q) {
    const auto &p = q.path;
    std::smatch m;
    J j;
    if (p == "readiness") {
        t.exec("SELECT 1");
        j["ready"] = true;
        j["local"] = local();
        j["admin"] = q.admin;
        return j;
    }
    if (p == "calendar") {
        t.exec("SELECT refresh_calendar()");
        j["start"] = t.exec("SELECT current_date::text").one_row()[0].c_str();
        return j;
    }
    if (p == "trains" || std::regex_match(p, m, std::regex("trains/([0-9]|1[0-3])"))) {
        int offset = p == "trains" ? 0 : std::stoi(m[1]);
        t.exec("SELECT refresh_calendar()");
        return parse(
            t.exec(
                 R"(SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'number',train,'publicNumber',public_number,'route',t.route,'date',service_date,'name',name,'departure',to_char(departure,'HH24:MI')) ORDER BY service_date,train),'[]') FROM runs r JOIN trains t ON t.id=train WHERE simulation IS NULL AND service_date=current_date+$1::int)",
                 pqxx::params{offset})
                .one_row()[0]
                .c_str());
    }
    if (std::regex_match(p, m, std::regex("runs/([0-9]{1,9})/stops"))) {
        int run = validRun(t, std::stoi(m[1]));
        return parse(
            t.exec(
                 R"(SELECT jsonb_agg(jsonb_build_object('index',rs.idx,'name',s.name,'code',s.code) ORDER BY rs.idx)
         FROM runs r JOIN trains t ON t.id=r.train JOIN route_stops rs ON rs.route=t.route
         JOIN stations s ON s.id=rs.station WHERE r.id=$1)",
                 pqxx::params{run})
                .one_row()[0]
                .c_str());
    }
    if (p == "metrics/summary")
        return summary();
    if (std::regex_match(p, m, std::regex("runs/([0-9]{1,9})/(inventory|availability|coaches)")))
        return overview(t, validRun(t, std::stoi(m[1])));
    int user = owner(t, q);
    if (p == "bookings") {
        j = J(Json::arrayValue);
        for (auto r : t.exec("SELECT b.id FROM bookings b JOIN runs r ON r.id=b.run WHERE b.owner=$1 "
                             "AND simulation IS NULL ORDER BY b.id DESC LIMIT 24",
                             pqxx::params{user}))
            j.append(booking(t, r[0].as<int>()));
        return j;
    }
    if (std::regex_match(p, m, std::regex("(bookings|holds|waitlist)/([0-9]{1,9})"))) {
        int id = std::stoi(m[2]);
        validate(t, id, user, false);
        return booking(t, id);
    }
    if (p == "simulations")
        return parse(t.exec(R"(SELECT coalesce(jsonb_agg(x ORDER BY id DESC),'[]') FROM (
 SELECT id,status,config,created,report-'timeline'-'series' AS report FROM simulations WHERE owner=$1 AND config ? 'attempts' ORDER BY id DESC LIMIT 30)x)",
                            pqxx::params{user})
                         .one_row()[0]
                         .c_str());
    if (std::regex_match(p, m, std::regex("simulations/([0-9]{1,9})(/report)?"))) {
        auto r = t.exec("SELECT to_jsonb(s)-'owner' FROM simulations s WHERE id=$1 AND owner=$2",
                        pqxx::params{std::stoi(m[1]), user});
        if (r.empty())
            throw Error{404, "Simulation not found"};
        return parse(r[0][0].c_str());
    }
    throw Error{404, "Unknown endpoint"};
}
} // namespace
J dispatch(const Call &q) {
    if (!q.post && q.path == "stations")
        return stations();
    if (!q.post && q.path == "health") {
        J j;
        j["up"] = true;
        return j;
    }
    return transaction([&](Tx &t) -> J {
        if (!q.post)
            return read(t, q);
        if (!q.body.isObject())
            throw Error{400, "Expected JSON object"};
        if (q.path == "sessions") {
            J j;
            j["token"] = t.exec("SELECT encode(gen_random_bytes(32),'hex')").one_row()[0].c_str();
            t.exec("INSERT INTO users(token_hash) VALUES(digest($1::text,'sha256'))",
                   pqxx::params{j["token"].asString()});
            return j;
        }
        int user = owner(t, q);
        J payload;
        payload["operation"] = q.path;
        payload["input"] = q.body;
        return once(t, user, q.key, payload, [&]() { return mutate(t, user, q); });
    });
}
} // namespace rl
