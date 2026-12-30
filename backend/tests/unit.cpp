#include "allocate.hpp"
#include <algorithm>
#include <gtest/gtest.h>
#include <random>
using namespace rl;
TEST(Segments, Reuse) {
    Mask m(6);
    m.mark(0, 3);
    EXPECT_FALSE(m.overlaps(3, 6));
    EXPECT_TRUE(m.overlaps(1, 4));
    EXPECT_THROW(m.mark(2, 2), std::invalid_argument);
    EXPECT_THROW(m.overlaps(4, 2), std::invalid_argument);
}
TEST(Segments, ReferenceAgreement) {
    std::mt19937 rand(2027);
    for (int n : {1, 6, 63, 64, 65, 128, 193, 1100})
        for (int rep = 0; rep < 50; rep++) {
            Mask m(n);
            std::vector<bool> ref(n);
            for (int i = 0; i < 100; i++) {
                int a = rand() % n, b = a + 1 + rand() % (n - a);
                ASSERT_EQ(m.overlaps(a, b),
                          std::any_of(ref.begin() + a, ref.begin() + b, [](bool x) { return x; }));
                if (i % 9 == 0) {
                    m.mark(a, b);
                    std::fill(ref.begin() + a, ref.begin() + b, true);
                }
            }
        }
}
TEST(Scoring, PreserveLongRun) {
    std::vector<Seat> s{{1, 1, 1, "Aisle", Mask(6)}, {2, 1, 2, "Window", Mask(6)}};
    s[1].used.mark(0, 2);
    Request q;
    q.a = 2;
    q.b = 4;
    EXPECT_EQ(choose(s, q).at(0), 1);
    q.algo = "best";
    EXPECT_EQ(choose(s, q).at(0), 2);
    q.algo = "fragment";
    EXPECT_EQ(choose(s, q).at(0), 2);
    q.qty = 2;
    EXPECT_EQ(choose(s, q).size(), 2u);
    q.a = 0;
    EXPECT_TRUE(choose(s, q).empty());
}
