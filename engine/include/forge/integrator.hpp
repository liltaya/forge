#pragma once

#include <array>
#include <cstddef>

namespace forge {

enum class Method { euler, heun, rk4 };

template <std::size_t N>
using Vector = std::array<double, N>;

// y + h * k
template <std::size_t N>
Vector<N> advance(const Vector<N>& y, double h, const Vector<N>& k) {
    Vector<N> out;
    for (std::size_t i = 0; i < N; ++i) out[i] = y[i] + h * k[i];
    return out;
}

// One explicit step of dy/dt = f(y). Inputs that depend on time are held
// constant over the step by the caller, so f takes only the state.
template <std::size_t N, typename Derivative>
Vector<N> integrate_step(Method method, const Vector<N>& y, double dt, Derivative&& f) {
    const Vector<N> k1 = f(y);

    if (method == Method::euler) return advance(y, dt, k1);

    if (method == Method::heun) {
        const Vector<N> k2 = f(advance(y, dt, k1));
        Vector<N> out;
        for (std::size_t i = 0; i < N; ++i) out[i] = y[i] + 0.5 * dt * (k1[i] + k2[i]);
        return out;
    }

    const Vector<N> k2 = f(advance(y, 0.5 * dt, k1));
    const Vector<N> k3 = f(advance(y, 0.5 * dt, k2));
    const Vector<N> k4 = f(advance(y, dt, k3));

    Vector<N> out;
    for (std::size_t i = 0; i < N; ++i) {
        out[i] = y[i] + dt / 6.0 * (k1[i] + 2.0 * k2[i] + 2.0 * k3[i] + k4[i]);
    }
    return out;
}

}  // namespace forge
