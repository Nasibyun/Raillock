#pragma once
#include "engine.hpp"
namespace rl {
struct Call {
    std::string path, token, key;
    bool post, admin;
    J body;
};
J dispatch(const Call &);
J overview(Tx &, int);
inline std::function<void()> publish = [] {};
} // namespace rl
