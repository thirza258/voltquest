"""Heat transfer for boards: conduction, convection, radiation, interfaces and thermal transients.

Course 26, Heat Transfer for Electronics. Python standard library only. SI units throughout.
"""
from math import exp, pi


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


K_FR4_Z, K_CU, SIGMA = 0.3, 385.0, 5.670374e-8


def slab(length, conductivity, area):
    return length / (conductivity * area)


# 1. Conduction through and along the board.
show("FR-4 under a 10 x 10 mm pad", slab(1.6e-3, K_FR4_Z, 1e-4), ".1f", "K/W")
show("35 µm copper strip, 30 x 20 mm", slab(0.030, K_CU, 0.020 * 35e-6), ".0f", "K/W")
barrel = pi / 4 * (0.3e-3**2 - 0.25e-3**2)
via = slab(1.6e-3, K_CU, barrel)
show("one 0.3 mm via", via, ".0f", "K/W")
show("nine vias in parallel", via / 9, ".1f", "K/W")

# 2. Convection and radiation from both sides of a 100 x 80 mm board at 60 °C in 25 °C air.
area, hot, cold = 2 * 0.100 * 0.080, 60 + 273.15, 25 + 273.15
h_rad = 0.9 * SIGMA * (hot + cold) * (hot**2 + cold**2)
h_total = 5.0 + h_rad
show("radiation coefficient", h_rad, ".1f", "W/m²K")
show("convection only, h = 5", 1 / (5.0 * area), ".1f", "K/W")
show("convection plus radiation", 1 / (h_total * area), ".1f", "K/W")
show("heat removed at 35 K rise", h_total * area * (hot - cold), ".1f", "W")

# 3. Interfaces under a 15 x 15 mm package.
face = 0.015**2
show("1 mm pad at 3 W/mK", slab(1e-3, 3.0, face), ".2f", "K/W")
show("50 µm grease at 1 W/mK", slab(50e-6, 1.0, face), ".2f", "K/W")

# 4. Junction-to-ambient network with heat capacity: 2 W step.
power, r_js, r_sa, c_sink, c_pkg = 2.0, 6.0, 10.0, 0.050 * 900, 0.5
show("sink heat capacity", c_sink, ".0f", "J/K")
show("sink time constant", r_sa * c_sink, ".0f", "s")
show("steady junction rise", power * (r_js + r_sa), ".0f", "K")


def simulate(stop, dt=0.05):
    """Explicit time stepping of the two-node network; returns junction and sink rise."""
    junction = sink = 0.0
    for _ in range(round(stop / dt)):
        through = (junction - sink) / r_js
        junction += (power - through) / c_pkg * dt
        sink += (through - sink / r_sa) / c_sink * dt
    return junction, sink


at_tau = simulate(450)
settled = simulate(3600)
show("sink rise at 450 s", at_tau[1], ".1f", "K")
show("junction rise at 450 s", at_tau[0], ".1f", "K")

checks = [
    abs(settled[0] - 32) < 0.05 and abs(settled[1] - 20) < 0.05,
    abs(at_tau[1] - 20 * (1 - exp(-1))) < 0.15,           # close to the single-capacity answer
    abs(SIGMA * 0.9 * (hot**4 - cold**4) - h_rad * (hot - cold)) < 1e-6,
]
print("Checks passed:", all(checks))
