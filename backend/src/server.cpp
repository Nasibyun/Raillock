#include "api.hpp"
#include <drogon/WebSocketController.h>
#include <drogon/drogon.h>
#include <iostream>
#include <set>
#include <syncstream>
#include <thread>
using namespace drogon;
namespace rl {
namespace {
std::mutex wsGuard;
std::set<WebSocketConnectionPtr> clients;
std::atomic<long> serial{0};
void rateLimit(const std::string &ip) {
    static std::mutex m;
    static std::unordered_map<std::string, int> counts;
    static auto start = Clock::now();
    std::lock_guard lock(m);
    if (ms(start) >= 60000) {
        counts.clear();
        start = Clock::now();
    }
    if (++counts[ip] > (local() ? 6000 : 600))
        throw Error{429, "Rate limit reached"};
}
} // namespace
void notifyClients() {
    std::lock_guard lock(wsGuard);
    for (auto &c : clients)
        if (c->connected())
            c->send("inventory");
}
class Updates : public WebSocketController<Updates> {
  public:
    WS_PATH_LIST_BEGIN
    WS_PATH_ADD("/api/v1/updates");
    WS_PATH_LIST_END
    void handleNewConnection(const HttpRequestPtr &, const WebSocketConnectionPtr &c) override {
        std::lock_guard lock(wsGuard);
        clients.insert(c);
    }
    void handleConnectionClosed(const WebSocketConnectionPtr &c) override {
        std::lock_guard lock(wsGuard);
        clients.erase(c);
    }
    void handleNewMessage(const WebSocketConnectionPtr &, std::string &&,
                          const WebSocketMessageType &) override {}
};
void route(const HttpRequestPtr &req, std::function<void(const HttpResponsePtr &)> &&send) {
    auto start = Clock::now();
    stats = {};
    int code = 200;
    J j;
    auto rid = std::to_string(++serial);
    std::string path = req->path().substr(8);
    try {
        rateLimit(req->peerAddr().toIp());
        auto auth = req->getHeader("authorization");
        bool post = req->method() == Post;
        const auto admin = env("RAIL_ADMIN");
        Call q{path,
               auth.starts_with("Bearer ") ? auth.substr(7) : "",
               req->getHeader("idempotency-key"),
               post,
               local() || (!admin.empty() && req->getHeader("x-operator") == admin),
               post ? parse(std::string(req->body())) : J()};
        j = dispatch(q);
    } catch (Error &e) {
        code = e.code;
        j["error"] = e.message;
    } catch (pqxx::broken_connection &) {
        code = 503;
        j["error"] = "Database offline";
    } catch (pqxx::sql_error &e) {
        code = 503;
        j["error"] = "Database operation unavailable";
        std::cerr << "SQL state " << e.sqlstate() << "\n";
    } catch (...) {
        code = 500;
        j["error"] = "Unexpected service error";
    }
    if (code >= 400)
        j["requestId"] = rid;
    if (j.isObject() && j.get("uncertain", false) == true)
        code = 202;
    auto response = HttpResponse::newHttpJsonResponse(j);
    response->setStatusCode(HttpStatusCode(code));
    response->addHeader("X-Request-ID", rid);
    response->addHeader("Cache-Control", "no-store");
    send(response);
    double elapsed = ms(start);
    record(elapsed, code);
    J log;
    log["request"] = rid;
    log["path"] = path;
    log["status"] = code;
    log["ms"] = elapsed;
    std::osyncstream(std::cout) << dump(log) << std::endl;
}
} // namespace rl
int main() {
    if (rl::env("DATABASE_URL").empty())
        return 2;
    rl::publish = rl::notifyClients;
    std::jthread expiry(rl::workers), simulator(rl::lab);
    app().setThreadNum(8).setClientMaxBodySize(16384).addListener(rl::env("RAIL_BIND", "127.0.0.1"),
                                                                  std::stoi(rl::env("PORT", "8080")));
    app().registerHandlerViaRegex("/api/v1/.*", &rl::route, {Get, Post});
    app().registerHandler("/metrics",
                          [](const HttpRequestPtr &, std::function<void(const HttpResponsePtr &)> &&cb) {
                              auto j = rl::summary();
                              auto res = HttpResponse::newHttpResponse();
                              std::string str;
                              for (auto &k : j.getMemberNames())
                                  if (j[k].isNumeric())
                                      str += "raillock_http_" + k + " " + j[k].asString() + "\n";
                              res->setContentTypeCode(CT_TEXT_PLAIN);
                              res->setBody(str);
                              cb(res);
                          },
                          {Get});
    app().run();
}
