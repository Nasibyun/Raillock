#include "engine.hpp"
#include <barrier>
#include <gtest/gtest.h>
#include <thread>
using namespace rl;
struct Database : testing::Test {
    int user, run;
    void SetUp() override {
        if (env("RAIL_TEST") != "yes")
            GTEST_SKIP() << "Use a disposable migrated test DB and set RAIL_TEST=yes";
        transaction([&](Tx &t) {
            user = t.exec("INSERT INTO users(token_hash) VALUES(gen_random_bytes(32)) RETURNING id")
                       .one_row()[0]
                       .as<int>();
            int sid = t.exec("INSERT INTO simulations(owner,config,status) VALUES($1,'{}','complete') "
                             "RETURNING id",
                             pqxx::params{user})
                          .one_row()[0]
                          .as<int>();
            run = t.exec("INSERT INTO runs(train,service_date,simulation) VALUES(101,current_date,$1) "
                         "RETURNING id",
                         pqxx::params{sid})
                      .one_row()[0]
                      .as<int>();
            t.exec("INSERT INTO run_seats VALUES($1,1)", pqxx::params{run});
            return J();
        });
    }
    void TearDown() override {
        if (IsSkipped())
            return;
        auto check = transaction([&](Tx &t) {
            return parse(t.exec("SELECT check_run($1)", pqxx::params{run}).one_row()[0].c_str());
        });
        for (auto &v : check)
            EXPECT_EQ(v.asInt(), 0) << dump(check);
    }
    int make(Request q) {
        return transaction([&](Tx &t) { return J(reserve(t, user, q)); }).asInt();
    }
};
TEST_F(Database, ExclusionRace) {
    std::atomic<int> won{0}, errors{0};
    std::barrier gate(16);
    std::vector<std::jthread> racers;
    for (int i = 0; i < 16; i++)
        racers.emplace_back([&] {
            Request q;
            q.run = run;
            q.lock = "exclusion";
            gate.arrive_and_wait();
            try {
                if (make(q))
                    won++;
            } catch (...) {
                errors++;
            }
        });
    racers.clear();
    EXPECT_EQ(won.load(), 1);
    EXPECT_EQ(errors.load(), 0);
}
TEST_F(Database, AdjacentAndAtomic) {
    Request q;
    q.run = run;
    q.qty = 2;
    ASSERT_EQ(make(q), 0);
    q.qty = 1;
    q.b = 3;
    ASSERT_GT(make(q), 0);
    q.a = 3;
    q.b = 6;
    ASSERT_GT(make(q), 0);
    q.a = 1;
    q.b = 4;
    EXPECT_EQ(make(q), 0);
}
TEST_F(Database, ExpirationAndPromotion) {
    Request q;
    q.run = run;
    int id = make(q);
    q.wait = true;
    int next = make(q);
    transaction([&](Tx &t) {
        lockRun(t, run);
        t.exec("UPDATE holds SET expires=clock_timestamp() WHERE booking=$1", pqxx::params{id});
        EXPECT_EQ(payment(t, id, "success"), "EXPIRED");
        EXPECT_EQ(booking(t, next)["status"].asString(), "HELD");
        EXPECT_EQ(payment(t, next, "success"), "CONFIRMED");
        EXPECT_EQ(payment(t, next, "success"), "CONFIRMED");
        EXPECT_EQ(cancel(t, next), "REFUNDED");
        EXPECT_EQ(cancel(t, next), "REFUNDED");
        return J();
    });
}
TEST_F(Database, ConcurrentDeadline) {
    Request q;
    q.run = run;
    int id = make(q);
    transaction([&](Tx &t) {
        t.exec("UPDATE holds SET expires=clock_timestamp() WHERE booking=$1", pqxx::params{id});
        return J();
    });
    std::barrier gate(2);
    auto race = [&](bool settle) {
        gate.arrive_and_wait();
        transaction([&](Tx &t) {
            lockRun(t, run);
            if (settle)
                payment(t, id, "success");
            else
                maintain(t, run);
            return J();
        });
    };
    std::jthread a(race, true), b(race, false);
    a.join();
    b.join();
    EXPECT_EQ(transaction([&](Tx &t) { return booking(t, id); })["status"].asString(), "EXPIRED");
}
TEST_F(Database, RollbackAndFailure) {
    Request q;
    q.run = run;
    EXPECT_THROW(transaction([&](Tx &t) -> J {
                     reserve(t, user, q);
                     throw Conflict{};
                 }),
                 Error);
    int id = make(q);
    ASSERT_GT(id, 0);
    transaction([&](Tx &t) {
        lockRun(t, run);
        EXPECT_EQ(payment(t, id, "fail"), "FAILED");
        return J();
    });
    EXPECT_GT(make(q), 0);
}
