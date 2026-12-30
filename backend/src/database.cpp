#include "engine.hpp"
#include <condition_variable>
#include <mutex>
#include <random>
#include <thread>
namespace rl {
J parse(std::string s) {
    Json::CharReaderBuilder b;
    b["failIfExtra"] = true;
    b["rejectDupKeys"] = true;
    auto reader = std::unique_ptr<Json::CharReader>(b.newCharReader());
    J j;
    std::string err;
    if (!reader->parse(s.data(), s.data() + s.size(), &j, &err))
        throw Error{400, "Invalid JSON"};
    return j;
}
std::string dump(const J &j) {
    Json::StreamWriterBuilder b;
    b["indentation"] = "";
    return Json::writeString(b, j);
}
int number(const J &j, std::string k, int def, int low, int high) {
    auto v = j.get(k, def);
    if (!v.isInt() || v.asInt() < low || v.asInt() > high)
        throw Error{400, "Invalid " + k};
    return v.asInt();
}
std::string option(const J &j, std::string k, std::string def, std::vector<std::string> allowed) {
    auto v = j.get(k, def);
    if (!v.isString() || std::find(allowed.begin(), allowed.end(), v.asString()) == allowed.end())
        throw Error{400, "Invalid " + k};
    return v.asString();
}
namespace {
using Conn = std::unique_ptr<pqxx::connection>;
std::mutex mutex;
std::condition_variable ready;
std::vector<Conn> pool;
int leased = 0;
struct Lease {
    Conn db;
    Lease() {
        std::unique_lock lock(mutex);
        if (!ready.wait_for(lock, std::chrono::seconds(3), [] { return leased < 16; }))
            throw Error{503, "Pool busy"};
        leased++;
        if (!pool.empty()) {
            db = std::move(pool.back());
            pool.pop_back();
        }
    }
    ~Lease() {
        std::lock_guard lock(mutex);
        if (db && db->is_open())
            pool.push_back(std::move(db));
        leased--;
        ready.notify_one();
    }
};
} // namespace
J transaction(const std::function<J(Tx &)> &fn) {
    thread_local std::mt19937 rng(std::random_device{}());
    for (int attempt = 0;; attempt++) {
        auto begin = Clock::now();
        try {
            Lease lease;
            if (!lease.db)
                lease.db = std::make_unique<pqxx::connection>(env("DATABASE_URL"));
            Tx t(*lease.db);
            t.exec("SET LOCAL TIME ZONE 'Asia/Kolkata'; SET LOCAL lock_timeout='1500ms'; SET LOCAL "
                   "statement_timeout='6s'");
            J result = fn(t);
            t.commit();
            stats.db += ms(begin);
            return result;
        } catch (const pqxx::sql_error &e) {
            auto c = e.sqlstate();
            if (c != "23P01" && c != "40P01" && c != "40001" && c != "55P03")
                throw;
        } catch (Conflict &) {
        }
        stats.db += ms(begin);
        stats.conflicts++;
        if (attempt >= 5)
            throw Error{409, "Contention retry budget exhausted"};
        stats.retries++;
        std::this_thread::sleep_for(std::chrono::microseconds((1000 + rng() % 5000) << attempt));
    }
}
J once(Tx &t, int user, std::string key, const J &payload, const std::function<J()> &fn) {
    if (key.size() < 8 || key.size() > 100)
        throw Error{400, "Use an Idempotency-Key of 8 to 100 characters"};
    if (t.exec("INSERT INTO idempotency VALUES($1,$2,$3,NULL) ON CONFLICT DO NOTHING RETURNING owner",
               pqxx::params{user, key, dump(payload)})
            .empty()) {
        auto r = t.exec("SELECT payload=$3::jsonb,response FROM idempotency WHERE owner=$1 AND key=$2",
                        pqxx::params{user, key, dump(payload)})
                     .one_row();
        if (!r[0].as<bool>())
            throw Error{409, "Key already used for a different request"};
        return parse(r[1].c_str());
    }
    auto result = fn();
    t.exec("UPDATE idempotency SET response=$3 WHERE owner=$1 AND key=$2",
           pqxx::params{user, key, dump(result)});
    return result;
}
} // namespace rl
