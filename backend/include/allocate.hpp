#pragma once
#include <cstdint>
#include <stdexcept>
#include <string>
#include <vector>
namespace rl {
class Mask {
    int length;
    std::vector<uint64_t> bits;

  public:
    explicit Mask(int n) : length(n), bits(n > 0 ? (n + 63) / 64 : 0) {
        if (n <= 0)
            throw std::invalid_argument("route");
    }
    int size() const {
        return length;
    }
    bool test(int i) const {
        return bits.at(i / 64) & (1ULL << (i % 64));
    }
    void mark(int a, int b);
    bool overlaps(int a, int b) const;
    int cost(int a, int b, const std::string &algo) const;
};
struct Seat {
    int id, coach, num;
    std::string kind;
    Mask used;
};
struct Request {
    int run = 0, a = 0, b = 6, qty = 1, seat = 0, ttl = 120;
    std::string pref = "Any", algo = "first", alias = "Traveller", lock = "pessimistic";
    bool wait = false;
    int typeWeight = 20, coachWeight = 100, distanceWeight = 3;
};
std::vector<int> choose(const std::vector<Seat> &, const Request &);
} // namespace rl
