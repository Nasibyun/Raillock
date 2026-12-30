#include "engine.hpp"
#include <cmath>
#include <fstream>
#include <iostream>
#include <mutex>
#include <random>
#include <sys/resource.h>
#include <sys/utsname.h>
#include <thread>
namespace rl {
J startSimulation(Tx &t, int user, const J &b) {
    if (env("RAIL_SIMULATIONS", "on") == "off")
        throw Error{403, "Simulations disabled"};
    J c;
    auto field = [&](std::string k, int d, int l, int h) { c[k] = number(b, k, d, l, h); };
    field("attempts", 100, 1, local() ? 10000 : 100);
    field("workers", 4, 1, local() ? 12 : 4);
    field("trains", 1, 1, local() ? 48 : 4);
    field("coaches", 1, 1, 5);
    field("seats", 1, 1, 40 * c["coaches"].asInt());
    field("seed", 27, 0, 1000000000);
    field("rate", 0, 0, local() ? 10000 : 100);
    field("ttl", 120, 1, 120);
    field("success", 100, 0, 100);
    field("cancel", 0, 0, 100);
    c["algo"] = option(b, "algo", "first", {"first", "best", "fragment"});
    c["lock"] = option(b, "lock", "exclusion", {"pessimistic", "optimistic", "exclusion"});
    c["distribution"] = option(b, "distribution", "full", {"full", "mixed", "short"});
    c["scenario"] = option(
        b, "scenario", "rush",
        {"normal", "morning", "rush", "last", "cancel", "delay", "duplicate", "wait", "fragment"});
    if (c["seats"].asInt() < c["coaches"].asInt())
        throw Error{400, "Need at least one seat per coach"};
    if (c["rate"].asInt() && c["attempts"].asInt() > c["rate"].asInt() * 120)
        throw Error{400, "Arrival schedule exceeds 120 seconds"};
    if (c["scenario"] == "wait" && c["attempts"].asInt() > 500)
        throw Error{400, "Waitlist experiments are limited to 500"};
    if (c["scenario"] == "delay")
        c["ttl"] = 1;
    // Preserve FIFO order while releases and promotions share the same inventory.
    if (c["scenario"] == "wait" && c["lock"] != "pessimistic")
        throw Error{400, "Waitlist experiments require pessimistic locking"};
    auto r =
        t.exec("INSERT INTO simulations(owner,config) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id",
               pqxx::params{user, dump(c)});
    if (r.empty())
        throw Error{409, "Another simulation is running"};
    int id = r[0][0].as<int>();
    for (int i = 0; i < c["trains"].asInt(); i++) {
        int run = t.exec("INSERT INTO runs(train,service_date,simulation) VALUES($1,current_date,$2) "
                         "RETURNING id",
                         pqxx::params{101 + i, id})
                      .one_row()[0]
                      .as<int>();
        t.exec(
            "INSERT INTO run_seats SELECT $1,id FROM seats WHERE coach<=$2 ORDER BY num,coach LIMIT $3",
            pqxx::params{run, c["coaches"].asInt(), c["seats"].asInt()});
    }
    J j;
    j["id"] = id;
    return j;
}
namespace {
struct Input {
    Request req;
    bool success, cancel;
    int key;
};
std::vector<Input> workload(const J &c, const J &runs) {
    std::mt19937 gen(c["seed"].asUInt());
    std::vector<Input> tasks;
    for (int i = 0; i < c["attempts"].asInt(); i++) {
        Request q;
        auto &service = runs[Json::ArrayIndex(gen() % runs.size())];
        q.run = service["id"].asInt();
        const int legs = service["legs"].asInt();
        q.b = legs;
        q.ttl = c["ttl"].asInt();
        q.algo = c["algo"].asString();
        q.lock = c["lock"].asString();
        q.wait = c["scenario"] == "wait";
        if (c["distribution"] != "full") {
            q.a = gen() % legs;
            q.b = q.a + 1 + (c["distribution"] == "short" ? 0 : gen() % (legs - q.a));
        }
        bool ok = int(gen() % 100) < c["success"].asInt(),
             cancelled = int(gen() % 100) < c["cancel"].asInt();
        if (i % 2 && c["scenario"] == "duplicate")
            tasks.push_back(tasks.back());
        else
            tasks.push_back({q, ok, cancelled, i});
    }
    return tasks;
}
J environment(Tx &t) {
    struct utsname sys{};
    uname(&sys);
    J e;
    e["kernel"] = std::string(sys.sysname) + " " + sys.release;
    e["logicalCpus"] = std::thread::hardware_concurrency();
    std::ifstream cpu("/proc/cpuinfo");
    std::string line;
    while (getline(cpu, line))
        if (line.starts_with("model name")) {
            e["cpu"] = line.substr(line.find(':') + 2);
            break;
        }
    e["postgres"] = t.exec("SHOW server_version").one_row()[0].c_str();
    e["sharedBuffers"] = t.exec("SHOW shared_buffers").one_row()[0].c_str();
    e["pool"] = 16;
    e["warmupSeconds"] = 0;
#ifdef NDEBUG
    e["build"] = "Release";
#else
    e["build"] = "Debug";
#endif
    return e;
}
J attempt(Tx &t, int user, int sid, const Input &x, bool delay, bool duplicates, bool &replay) {
    auto process = [&]() {
        J r;
        int id = reserve(t, user, x.req);
        r["id"] = id;
        r["state"] = "REJECTED";
        if (id) {
            if (x.req.wait && booking(t, id)["status"] == "WAITLISTED")
                r["state"] = "WAITLISTED";
            else if (delay)
                r["state"] = payment(t, id, "delayed");
            else {
                r["state"] = payment(t, id, x.success ? "success" : "fail");
                if (x.success && x.cancel)
                    r["state"] = cancel(t, id);
            }
        }
        return r;
    };
    if (!duplicates)
        return process();
    replay = true;
    return once(t, user, "lab-key-" + std::to_string(sid) + "-" + std::to_string(x.key), J(x.key), [&] {
        replay = false;
        return process();
    });
}
struct Progress {
    std::mutex guard;
    std::atomic<int> next{0}, finished{0};
    std::atomic<bool> stop{false};
    std::vector<double> latency;
    J data, events{Json::arrayValue}, series{Json::arrayValue};
    Clock::time_point begin = Clock::now();
    double cpuStart = double(clock()) / CLOCKS_PER_SEC;
    Progress() {
        for (auto k : {"completed", "successful", "rejected", "waitlisted", "expired", "duplicates",
                       "errors", "conflicts", "retries", "failed", "refunded", "pending", "exhausted"})
            data[k] = 0;
    }
    void add(int i, const J &r, double elapsed) {
        std::lock_guard l(guard);
        latency.push_back(elapsed);
        std::string state = r["state"].asString();
        std::string key = state == "REJECTED"          ? "rejected"
                          : state == "DUPLICATE"       ? "duplicates"
                          : state == "WAITLISTED"      ? "waitlisted"
                          : state == "FAILED"          ? "failed"
                          : state == "REFUNDED"        ? "refunded"
                          : state == "PAYMENT_PENDING" ? "pending"
                          : state == "CONFIRMED"       ? "successful"
                          : state == "BUSY"            ? "exhausted"
                                                       : "errors";
        data[key] = data[key].asInt() + 1;
        data["completed"] = int(latency.size());
        data["conflicts"] = data["conflicts"].asInt() + stats.conflicts;
        data["retries"] = data["retries"].asInt() + stats.retries;
        data["lockQueryMs"] = data["lockQueryMs"].asDouble() + stats.locking;
        data["transactionMs"] = data["transactionMs"].asDouble() + stats.db;
        J e = r;
        e["request"] = i + 1;
        e["ms"] = elapsed;
        e["at"] = ms(begin);
        if (events.size() >= 150)
            events.removeIndex(0, nullptr);
        events.append(e);
        if (state == "CONFIRMED" && data["winner"].isNull())
            data["winner"] = e;
    }
    J snapshot(int total) {
        std::lock_guard l(guard);
        auto values = latency;
        std::sort(values.begin(), values.end());
        double sec = std::max(.000001, ms(begin) / 1000);
        for (int p : {50, 95, 99})
            data["p" + std::to_string(p)] =
                values.empty() ? 0 : values[size_t(std::ceil(values.size() * p / 100.0)) - 1];
        data["submitted"] = std::min(total, next.load());
        data["seconds"] = sec;
        data["rps"] = values.size() / sec;
        data["bookingsPerSec"] = data["successful"].asInt() / sec;
        data["cpuPercent"] = 100 * (double(clock()) / CLOCKS_PER_SEC - cpuStart) / sec;
        struct rusage usage{};
        getrusage(RUSAGE_SELF, &usage);
        data["peakRssKiB"] = Json::Int64(usage.ru_maxrss);
        J point;
        point["t"] = sec;
        point["completed"] = data["completed"];
        point["accepted"] = data["successful"];
        series.append(point);
        J output = data;
        output["timeline"] = events;
        output["series"] = series;
        return output;
    }
};
void collect(Tx &t, int sid, J &out) {
    auto r =
        t.exec(
             R"(SELECT (SELECT count(*) FROM run_seats s JOIN runs r ON s.run=r.id JOIN trains t ON t.id=r.train JOIN route_stops rs ON rs.route=t.route AND rs.idx>0 WHERE simulation=$1) capacity,
 (SELECT coalesce(sum(upper(span)-lower(span)),0) FROM allocations a JOIN runs r ON r.id=a.run WHERE simulation=$1 AND active) used,
 (SELECT count(*) FROM bookings b JOIN runs r ON b.run=r.id WHERE simulation=$1 AND status='EXPIRED') expired,
 (SELECT count(*) FROM allocations a JOIN runs r ON r.id=a.run WHERE simulation=$1 AND active) active,
 (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active') connections,
 (SELECT count(*) FROM waitlist w JOIN bookings b ON w.booking=b.id JOIN runs r ON b.run=r.id WHERE simulation=$1 AND promoted IS NOT NULL) promoted)",
             pqxx::params{sid})
            .one_row();
    for (auto col : r)
        out[col.name()] = col.as<int>();
    out["utilisation"] = 100.0 * out["used"].asInt() / std::max(1, out["capacity"].asInt());
}
void execute(const J &job, std::stop_token stop) {
    int id = job["id"].asInt(), user = job["owner"].asInt();
    auto c = job["config"];
    auto tasks = workload(c, job["runs"]);
    int n = tasks.size(), count = c["workers"].asInt(), rate = c["rate"].asInt();
    Progress p;
    std::vector<std::jthread> threads;
    for (int k = 0; k < count; k++)
        threads.emplace_back([&] {
            while (!p.stop) {
                int i = p.next++;
                if (i >= n)
                    break;
                if (rate)
                    std::this_thread::sleep_until(p.begin +
                                                  std::chrono::microseconds(1000000LL * i / rate));
                if (p.stop)
                    break;
                auto start = Clock::now();
                J result;
                stats = {};
                bool replay = false;
                try {
                    result = transaction([&](Tx &t) {
                        return attempt(t, user, id, tasks[i], c["scenario"] == "delay",
                                       c["scenario"] == "duplicate", replay);
                    });
                    if (replay)
                        result["state"] = "DUPLICATE";
                } catch (Error &e) {
                    result["state"] = e.code == 409 ? "BUSY" : "ERROR";
                } catch (...) {
                    result["state"] = "ERROR";
                }
                p.add(i, result, ms(start));
            }
            p.finished++;
        });
    while (p.finished < count) {
        auto snap = p.snapshot(n);
        try {
            auto status = transaction([&](Tx &t) {
                collect(t, id, snap);
                return J(
                    t.exec(
                         "UPDATE simulations SET heartbeat=now(),report=$2 WHERE id=$1 RETURNING status",
                         pqxx::params{id, dump(snap)})
                        .one_row()[0]
                        .c_str());
            });
            if (stop.stop_requested() || status != "running" || ms(p.begin) > 150000)
                p.stop = true;
        } catch (...) {
            p.stop = true;
            throw;
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
    }
    threads.clear();
    J final = p.snapshot(n);
    if (c["scenario"] == "delay" && !p.stop)
        std::this_thread::sleep_for(std::chrono::milliseconds(1100));
    transaction([&](Tx &t) {
        int violations = 0, holes = 0;
        for (auto run : job["runs"]) {
            int rid = run["id"].asInt();
            lockRun(t, rid);
            maintain(t, rid);
            promote(t, rid);
            auto check = parse(t.exec("SELECT check_run($1)", pqxx::params{rid}).one_row()[0].c_str());
            for (auto value : check)
                violations += value.asInt();
            final["checks"].append(check);
            for (auto &s : inventory(t, rid)) {
                int gaps = 0;
                for (int j = 0; j < s.used.size(); j++)
                    if (!s.used.test(j) && (!j || s.used.test(j - 1)))
                        gaps++;
                holes += std::max(0, gaps - 1);
            }
        }
        collect(t, id, final);
        final["fragmentation"] = holes;
        final["violations"] = violations;
        final["environment"] = environment(t);
        t.exec("UPDATE simulations SET status=CASE WHEN status='stopping' OR $2 THEN 'stopped' ELSE "
               "'complete' END,report=$3,heartbeat=now() WHERE id=$1",
               pqxx::params{id, p.stop.load(), dump(final)});
        return J();
    });
}
} // namespace
void lab(std::stop_token stop) {
    while (!stop.stop_requested()) {
        int id = 0;
        try {
            auto job = transaction([](Tx &t) {
                t.exec("UPDATE simulations SET status='error' WHERE status IN ('running','stopping') "
                       "AND heartbeat<now()-interval '30 seconds'");
                auto r = t.exec("UPDATE simulations SET status='running',heartbeat=now() WHERE "
                                "id=(SELECT id FROM simulations WHERE status='queued' LIMIT 1 FOR "
                                "UPDATE SKIP LOCKED) RETURNING id,owner,config");
                if (r.empty())
                    return J();
                J j;
                j["id"] = r[0][0].as<int>();
                j["owner"] = r[0][1].as<int>();
                j["config"] = parse(r[0][2].c_str());
                for (auto v : t.exec("SELECT r.id,max(s.idx) FROM runs r JOIN trains t ON t.id=r.train "
                                     "JOIN route_stops s ON s.route=t.route WHERE simulation=$1 GROUP "
                                     "BY r.id ORDER BY r.id",
                                     pqxx::params{j["id"].asInt()})) {
                    J service;
                    service["id"] = v[0].as<int>();
                    service["legs"] = v[1].as<int>();
                    j["runs"].append(service);
                }
                return j;
            });
            if (!job.isNull()) {
                id = job["id"].asInt();
                execute(job, stop);
            }
        } catch (...) {
            std::cerr << "{\"worker\":\"simulation\",\"error\":true,\"id\":" << id << "}\n";
            if (id)
                try {
                    transaction([&](Tx &t) {
                        t.exec("UPDATE simulations SET status='error' WHERE id=$1", pqxx::params{id});
                        return J();
                    });
                } catch (...) {
                }
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(200));
    }
}
} // namespace rl
