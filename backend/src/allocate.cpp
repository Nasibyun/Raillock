#include "allocate.hpp"
#include <algorithm>
#include <limits>
namespace rl {
namespace {
template <typename F> bool visit(int n, int a, int b, F op) {
    if (a < 0 || a >= b || b > n)
        throw std::invalid_argument("invalid journey");
    for (int i = a / 64; i <= (b - 1) / 64; i++) {
        int lo = std::max(0, a - i * 64), hi = std::min(64, b - i * 64);
        // Shifting a 64-bit word by 64 is undefined.
        auto mask = (~0ULL << lo) & (~0ULL >> (64 - hi));
        if (op(i, mask))
            return true;
    }
    return false;
}
} // namespace
void Mask::mark(int a, int b) {
    visit(length, a, b, [&](int i, uint64_t m) {
        bits[i] |= m;
        return false;
    });
}
bool Mask::overlaps(int a, int b) const {
    return visit(length, a, b, [&](int i, uint64_t m) { return (bits[i] & m) != 0; });
}
int Mask::cost(int a, int b, const std::string &algo) const {
    if (algo == "first")
        return 0;
    int l = 0, r = 0;
    while (a - l > 0 && !test(a - l - 1))
        l++;
    while (b + r < length && !test(b + r))
        r++;
    if (algo == "best")
        return l + r;
    int gap = l + r + b - a;
    return gap * gap - l * l - r * r;
}
std::vector<int> choose(const std::vector<Seat> &seats, const Request &q) {
    std::vector<const Seat *> free;
    for (auto &s : seats)
        if (!s.used.overlaps(q.a, q.b))
            free.push_back(&s);
    if ((int)free.size() < q.qty)
        return {};
    std::vector<int> result;
    int best = std::numeric_limits<int>::max();
    // Enumerate an anchor, then take its cheapest companions as one indivisible
    // group.
    for (auto *anchor : free) {
        if (q.seat && anchor->id != q.seat)
            continue;
        auto score = [&](auto *s) {
            return s->used.cost(q.a, q.b, q.algo) +
                   (q.pref != "Any" && q.pref != s->kind ? q.typeWeight : 0) +
                   (s->coach != anchor->coach ? q.coachWeight : 0) +
                   q.distanceWeight * std::abs(anchor->num - s->num);
        };
        std::vector<int> plan{anchor->id};
        int value = score(anchor);
        if (q.qty > 1) {
            auto others = free;
            std::stable_sort(others.begin(), others.end(),
                             [&](auto *x, auto *y) { return score(x) < score(y); });
            for (auto *s : others)
                if (s != anchor) {
                    plan.push_back(s->id);
                    value += score(s);
                    if ((int)plan.size() == q.qty)
                        break;
                }
        }
        if (value < best) {
            best = value;
            result = plan;
        }
        if (best == 0 || q.seat)
            break;
    }
    std::sort(result.begin(), result.end());
    return result;
}
} // namespace rl
