"""Shock and drop: velocity change, response of one mass, isolator travel and stopping distance.

Course 30, Shock, Drop and Isolation. Python standard library only. SI units, acceleration in g.
"""
from math import pi, sin, sqrt


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


G0 = 9.80665


def half_sine_velocity(peak_g, duration):
    return 2 / pi * peak_g * G0 * duration


# 1. What a pulse is worth as a drop.
dv = half_sine_velocity(50, 0.011)
show("velocity change, 50 g 11 ms", dv, ".2f", "m/s")
show("equivalent drop height", dv**2 / (2 * G0), ".2f", "m")
show("impact speed from 1 m", sqrt(2 * G0 * 1.0), ".2f", "m/s")
show("velocity change, 1500 g 0.5 ms", half_sine_velocity(1500, 0.0005), ".2f", "m/s")


# 2. Peak response of a damped mass-spring system to a base pulse, by numerical integration.
def peak_response(fn, base, stop, zeta=1 / 30, dt=2e-6):
    """Largest pseudo-acceleration (g): stiffness force per unit mass."""
    w = 2 * pi * fn
    z = v = peak = 0.0
    for i in range(round(stop / dt)):
        v += (-base(i * dt) - 2 * zeta * w * v - w * w * z) * dt
        z += v * dt
        peak = max(peak, abs(w * w * z))
    return peak


def half_sine(peak, duration):
    return lambda t: peak * sin(pi * t / duration) if t < duration else 0.0


board = peak_response(221, half_sine(50, 0.011), 0.02)
step = peak_response(221, lambda t: 50.0, 0.02)
show("board peak, 221 Hz, 50 g 11 ms", board, ".0f", "g")
show("amplification of the half sine", board / 50, ".2f")
show("amplification of a sudden step", step / 50, ".2f")

# 3. Isolation of the same shock: lower frequency means less acceleration and more travel.
for fn in (15, 8):
    w = 2 * pi * fn
    show(f"isolated acceleration at {fn} Hz", w * dv / G0, ".1f", "g")
    show(f"isolator travel at {fn} Hz", dv / w * 1000, ".0f", "mm")
isolated = peak_response(15, half_sine(50, 0.011), 0.08, zeta=0.0, dt=1e-5)
short_pulse = 2 * pi * 15 * half_sine_velocity(1500, 0.0005) / G0
show("isolated acceleration at 15 Hz, 1500 g 0.5 ms", short_pulse, ".1f", "g")
show("ratio of the two on soft mounts", short_pulse / (2 * pi * 15 * dv / G0), ".1f")

# 4. Constant-deceleration stop from a 1 m drop.
show("deceleration when stopped in 5 mm", 1.0 / 0.005, ".0f", "g")
show("deceleration when stopped in 0.5 mm", 1.0 / 0.0005, ".0f", "g")

# Equivalent circuit used in the studio lab: L*C = 1/w², R = 2*zeta*sqrt(L/C), C = 1 µF.
w = 2 * pi * 221
inductance = 1 / (w * w * 1e-6)
show("lab inductor", inductance, ".3f", "H")
show("lab resistor", 2 / 30 * sqrt(inductance / 1e-6), ".1f", "Ω")

checks = [
    abs(peak_response(15, half_sine(1500, 0.0005), 0.05, zeta=0.0) / short_pulse - 1) < 0.01,
    isolated <= 2 * pi * 15 * dv / G0 * 1.001,       # the impulse estimate is an upper bound
    1.0 < board / 50 < 1.77,                         # a half sine never exceeds about 1.77
    1.8 < step / 50 < 2.0,
]
print("Checks passed:", all(checks))
