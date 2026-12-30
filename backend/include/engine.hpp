#pragma once
#include "allocate.hpp"
#include <atomic>
#include <chrono>
#include <functional>
#include <json/json.h>
#include <pqxx/pqxx>
#include <stop_token>
namespace rl {
using J = Json::Value;
using Tx = pqxx::work;
using Clock = std::chrono::steady_clock;
inline double ms(Clock::time_point start) {
    return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}
inline std::string env(const char *k, std::string def = "") {
    auto v = std::getenv(k);
    return v ? v : def;
}
inline bool local() {
    return env("RAIL_LOCAL") == "true";
}
struct Error {
    int code;
    std::string message;
};
struct Conflict {};
struct Stats {
    int retries = 0, conflicts = 0;
    double locking = 0, db = 0;
};
inline thread_local Stats stats;
J parse(std::string s);
std::string dump(const J &j);
J transaction(const std::function<J(Tx &)> &fn);
J once(Tx &t, int user, std::string key, const J &payload, const std::function<J()> &fn);
int number(const J &j, std::string k, int def, int low, int high);
std::string option(const J &j, std::string k, std::string def, std::vector<std::string> allowed);
std::vector<Seat> inventory(Tx &t, int run);
void lockRun(Tx &t, int run);
void maintain(Tx &t, int run);
void promote(Tx &t, int run);
int reserve(Tx &t, int user, const Request &q);
void transition(Tx &t, int id, std::string status);
std::string payment(Tx &t, int id, std::string mode);
std::string cancel(Tx &t, int id);
void workers(std::stop_token stop);
J booking(Tx &t, int id);
J failLab(Tx &t, int user, const J &body);
J startSimulation(Tx &t, int user, const J &body);
void lab(std::stop_token stop);
J summary();
void record(double duration, int status);
} // namespace rl
