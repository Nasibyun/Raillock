#include "cache.hpp"
#include <hiredis/hiredis.h>
namespace rl {
namespace {
using Context = std::unique_ptr<redisContext, decltype(&redisFree)>;
using Reply = std::unique_ptr<redisReply, decltype(&freeReplyObject)>;
std::atomic<int> hits = 0, misses = 0, errors = 0;
std::string mode() {
    return env("RAIL_CACHE", "none");
}
const char *key = "raillock:radar:stations";
Context connectCache() {
    timeval limit{0, 80000};
    Context c(redisConnectWithTimeout(env("CACHE_HOST", "127.0.0.1").c_str(),
                                      std::stoi(env("CACHE_PORT", "6379")), limit),
              redisFree);
    if (!c || c->err || redisSetTimeout(c.get(), limit) != REDIS_OK)
        return Context(nullptr, redisFree);
    auto pass = env("CACHE_PASSWORD");
    if (!pass.empty()) {
        Reply auth((redisReply *)redisCommand(c.get(), "AUTH %b", pass.data(), pass.size()),
                   freeReplyObject);
        if (!auth || auth->type != REDIS_REPLY_STATUS)
            return Context(nullptr, redisFree);
    }
    return c;
}
} // namespace
J stations() {
    auto read = []() {
        return transaction([](Tx &t) {
            return parse(t.exec("SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM stations s")
                             .one_row()[0]
                             .c_str());
        });
    };
    if (mode() != "redis" && mode() != "myredis")
        return read();
    thread_local Context c(nullptr, redisFree);
    try {
        if (!c || c->err)
            c = connectCache();
        if (c) {
            Reply r((redisReply *)redisCommand(c.get(), "GET %s", key), freeReplyObject);
            if (r && r->type == REDIS_REPLY_STRING) {
                auto value = parse(std::string(r->str, r->len));
                if (value.isArray() && !value.empty() && value[0].isMember("code")) {
                    hits++;
                    return value;
                }
            }
            if (r && r->type == REDIS_REPLY_NIL) {
                misses++;
                auto value = read();
                auto raw = dump(value);
                Reply ok(
                    (redisReply *)redisCommand(c.get(), "SET %s %b EX 60", key, raw.data(), raw.size()),
                    freeReplyObject);
                if (!ok || ok->type != REDIS_REPLY_STATUS)
                    errors++;
                return value;
            }
        }
    } catch (const Error &) {
    } catch (const std::invalid_argument &) {
    } catch (const std::out_of_range &) {
    }
    errors++;
    c.reset();
    return read();
}
J cacheMetrics() {
    J j;
    j["cache"] = mode();
    j["cacheHits"] = hits.load();
    j["cacheMisses"] = misses.load();
    j["cacheErrors"] = errors.load();
    return j;
}
} // namespace rl
