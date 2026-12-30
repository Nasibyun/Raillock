#include "allocate.hpp"
#include <algorithm>
#include <chrono>
#include <iostream>
#include <random>
using namespace rl;
// A CPU-only experiment. No database calls or callbacks in the timed region.
int main() {
    std::cout << "seed,algorithm,attempts,seats,accepted,rejected,used_segments,capacity,extra_gaps,p50_"
                 "ns,p95_ns,p99_ns\n";
    for (unsigned seed : {27u, 2027u, 1234u}) {
        std::vector<Request> requests;
        std::mt19937 gen(seed);
        for (int i = 0; i < 180; i++) {
            Request r;
            r.a = gen() % 6;
            r.b = r.a + 1 + gen() % (6 - r.a);
            requests.push_back(r);
        }
        for (auto algo : {"first", "best", "fragment"}) {
            std::vector<Seat> seats;
            for (int i = 1; i <= 40; i++)
                seats.push_back({i, 1, i, "Window", Mask(6)});
            std::vector<long long> durations;
            int accepted = 0, used = 0, extra = 0;
            for (auto q : requests) {
                q.algo = algo;
                auto start = std::chrono::steady_clock::now();
                auto plan = choose(seats, q);
                durations.push_back(std::chrono::duration_cast<std::chrono::nanoseconds>(
                                        std::chrono::steady_clock::now() - start)
                                        .count());
                if (!plan.empty()) {
                    seats[plan[0] - 1].used.mark(q.a, q.b);
                    accepted++;
                    used += q.b - q.a;
                }
            }
            for (auto &s : seats) {
                int gaps = 0;
                for (int i = 0; i < 6; i++)
                    if (!s.used.test(i) && (!i || s.used.test(i - 1)))
                        gaps++;
                extra += std::max(0, gaps - 1);
            }
            std::sort(durations.begin(), durations.end());
            std::cout << seed << "," << algo << ",180,40," << accepted << "," << 180 - accepted << ","
                      << used << ",240," << extra;
            for (int p : {50, 95, 99})
                std::cout << "," << durations[(durations.size() * p - 1) / 100];
            std::cout << "\n";
        }
    }
}
