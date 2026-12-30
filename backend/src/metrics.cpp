#include "api.hpp"
#include "cache.hpp"
#include <deque>
#include <mutex>
namespace rl {
namespace {
std::mutex guard;
std::deque<std::pair<Clock::time_point, double>> samples;
long requests = 0, errors = 0;
} // namespace
void record(double elapsed, int status) {
    std::lock_guard lock(guard);
    samples.emplace_back(Clock::now(), elapsed);
    if (samples.size() > 5000)
        samples.pop_front();
    requests++;
    if (status >= 500)
        errors++;
}
J summary() {
    std::lock_guard lock(guard);
    while (!samples.empty() && ms(samples.front().first) > 10000)
        samples.pop_front();
    std::vector<double> values;
    for (auto &entry : samples)
        values.push_back(entry.second);
    std::sort(values.begin(), values.end());
    J j = cacheMetrics();
    j["requests"] = Json::Int64(requests);
    j["errors"] = Json::Int64(errors);
    j["rps"] = values.size() / 10.0;
    for (int p : {50, 95, 99})
        j["p" + std::to_string(p)] = values.empty() ? J() : J(values[(values.size() * p - 1) / 100]);
    return j;
}
J overview(Tx &t, int id) {
    J j;
    j["seats"] = parse(
        t.exec(
             R"(SELECT jsonb_agg(jsonb_build_object('id',s.id,'coach',s.coach,'num',s.num,'kind',s.kind) ORDER BY s.id) FROM seats s WHERE s.id IN (SELECT seat FROM run_seats WHERE run=$1) OR (s.coach<=3 AND s.num<=24 AND NOT EXISTS(SELECT 1 FROM run_seats WHERE run=$1)))",
             pqxx::params{id})
            .one_row()[0]
            .c_str());
    j["allocations"] = parse(
        t.exec(
             R"(SELECT coalesce(jsonb_agg(jsonb_build_object('seat',a.seat,'a',b.origin,'b',b.destination,'state',b.status,'ref',b.ref,'active',a.active,'remaining',CASE WHEN h.open THEN greatest(0,ceil(extract(epoch FROM h.expires-clock_timestamp()))) END) ORDER BY b.id DESC),'[]')
 FROM allocations a JOIN bookings b ON b.id=a.booking LEFT JOIN holds h ON h.booking=b.id WHERE a.run=$1 AND (a.active OR b.id IN (SELECT id FROM bookings WHERE run=$1 ORDER BY id DESC LIMIT 100)))",
             pqxx::params{id})
            .one_row()[0]
            .c_str());
    j["events"] = parse(
        t.exec(
             R"(SELECT coalesce(jsonb_agg(x ORDER BY id DESC),'[]') FROM (SELECT e.id,e.at,e.status,b.ref,b.origin AS a,b.destination AS b FROM feed f JOIN audit e ON e.id=f.event JOIN bookings b ON b.id=e.booking WHERE run=$1 ORDER BY e.id DESC LIMIT 40)x)",
             pqxx::params{id})
            .one_row()[0]
            .c_str());
    j["queue"] =
        parse(t.exec("SELECT "
                     "coalesce(jsonb_agg(jsonb_build_object('a',origin,'b',destination,'qty',qty,'seat',"
                     "preferred) ORDER BY id),'[]') FROM bookings WHERE run=$1 AND status='WAITLISTED'",
                     pqxx::params{id})
                  .one_row()[0]
                  .c_str());
    j["checks"] = parse(t.exec("SELECT check_run($1)", pqxx::params{id}).one_row()[0].c_str());
    j["connections"] =
        t.exec(
             "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active'")
            .one_row()[0]
            .as<int>();
    j["http"] = summary();
    return j;
}
} // namespace rl
