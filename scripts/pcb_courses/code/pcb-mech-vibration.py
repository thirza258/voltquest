"""Board vibration: transmissibility, plate frequency, Miles' equation and Steinberg's limit.

Course 29, Modal Analysis and Random Vibration. Python standard library only. SI units inside.
"""
from math import pi, sqrt


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


G0 = 9.80665

# 1. One mass on one spring.
show("natural frequency for 0.1 mm static sag", sqrt(G0 / 0.1e-3) / (2 * pi), ".1f", "Hz")


def transmissibility(ratio, zeta):
    top = 1 + (2 * zeta * ratio) ** 2
    return sqrt(top / ((1 - ratio**2) ** 2 + (2 * zeta * ratio) ** 2))


show("transmissibility at resonance, 5% damping", transmissibility(1, 0.05), ".1f")
show("transmissibility at three times resonance", transmissibility(3, 0.05), ".2f")

# 2. First mode of a simply supported 160 x 100 x 1.6 mm board that weighs 120 g populated.
A, B, T, E, NU, MASS = 0.160, 0.100, 1.6e-3, 22e9, 0.15, 0.120
rigidity = E * T**3 / (12 * (1 - NU**2))
areal = MASS / (A * B)
fn = pi / 2 * sqrt(rigidity / areal) * (1 / A**2 + 1 / B**2)
show("plate rigidity", rigidity, ".2f", "N·m")
show("mass per area", areal, ".1f", "kg/m²")
show("first board mode", fn, ".0f", "Hz")
show("first mode at 2.4 mm thickness, same mass", fn * 1.5**1.5, ".0f", "Hz")

# 3. Response to random vibration of 0.04 g²/Hz near the mode, Q = 15.
Q, PSD = 15.0, 0.04
grms = sqrt(pi / 2 * fn * Q * PSD)
deflection = 3 * grms * G0 / (2 * pi * fn) ** 2
show("response from Miles' equation", grms, ".1f", "g rms")
show("three-sigma response", 3 * grms, ".1f", "g")
show("three-sigma deflection", deflection * 1000, ".2f", "mm")

# 4. Steinberg's empirical limit is published in inches: convert at the boundary only.
INCH = 0.0254


def steinberg(edge, length, thickness, part, position=1.0):
    limit = 0.00022 * (edge / INCH) / (part * (thickness / INCH) * position * sqrt(length / INCH))
    return limit * INCH


bga = steinberg(A, 0.025, T, 1.75)
show("deflection limit, 25 mm BGA at the centre", bga * 1000, ".2f", "mm")
show("ratio of limit to response", bga / deflection, ".2f")
quarter = steinberg(A, 0.025, T, 1.75, 0.5)
show("deflection limit at the quarter point", quarter * 1000, ".2f", "mm")

# Equivalent circuit used in the studio lab: L = mass, R = damping, C = 1/stiffness.
mass = 0.1
stiffness = mass * (2 * pi * fn) ** 2
damping = sqrt(stiffness * mass) / Q
show("lab capacitor", 1e6 / stiffness, ".2f", "µF")
show("lab resistor", damping, ".2f", "Ω")

# Independent check: integrate the response spectrum instead of trusting Miles' closed form.
zeta, total, step = 1 / (2 * Q), 0.0, 0.05
f = step / 2
while f < 20 * fn:
    total += transmissibility(f / fn, zeta) ** 2 * PSD * step
    f += step
checks = [
    abs(sqrt(total) / grms - 1) < 0.01,
    abs(transmissibility(sqrt(2), 0.05) - 1) < 1e-9,
    bga > deflection,
]
print("Checks passed:", all(checks))
