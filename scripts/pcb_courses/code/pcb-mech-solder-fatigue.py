"""Solder-joint fatigue: shear strain, Engelmaier life, Norris-Landzberg acceleration, Miner's sum.

Course 31, Solder Joint Fatigue and Thermal Cycling. Python standard library only.
The Engelmaier constants are the 1983 tin-lead values for leadless parts. Norris-Landzberg constants:
tin-lead (1.9, 1/3, 1414 K) and SAC (2.65, 0.136, 2185 K) as listed by Fan, ECTC 2008.
"""
from math import exp, log, sqrt, tanh


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


# 1. Shear strain range at the corner joint of a 10 mm square ceramic part.
def shear(side, height, mismatch=8e-6, swing=100.0):
    """Side and joint height in mm; distance is centre to corner."""
    return side / sqrt(2) * mismatch * swing / height


base = shear(10, 0.15)
show("distance to the neutral point", 10 / sqrt(2), ".2f", "mm")
show("corner shear strain range", base * 100, ".2f", "%")
show("strain with a 0.30 mm joint", shear(10, 0.30) * 100, ".2f", "%")


# 2. Engelmaier's median life for tin-lead leadless joints.
def exponent(mean_c, cycles_per_day):
    return -0.442 - 6e-4 * mean_c + 1.74e-2 * log(1 + cycles_per_day)


def engelmaier(strain, mean_c, cycles_per_day):
    return 0.5 * (strain / 0.65) ** (1 / exponent(mean_c, cycles_per_day))


c = exponent(50, 24)
life = engelmaier(base, 50, 24)
show("fatigue exponent c", c, ".3f")
show("median life", life, ".0f", "cycles")
show("life gain from doubling the joint height", engelmaier(shear(10, 0.30), 50, 24) / life, ".1f")


# 3. Norris-Landzberg acceleration from a 0/100 °C chamber to a 25/65 °C product.
def acceleration(n, m, activation, test=(100, 24, 100), field=(40, 1, 65)):
    """(temperature swing K, cycles per day, maximum °C) for the test and the field."""
    swing = (test[0] / field[0]) ** n
    rate = (field[1] / test[1]) ** m
    peak = exp(activation * (1 / (field[2] + 273.15) - 1 / (test[2] + 273.15)))
    return swing * rate * peak


sac = acceleration(2.65, 0.136, 2185)
snpb = acceleration(1.9, 1 / 3, 1414)
show("acceleration factor, SAC", sac, ".1f")
show("acceleration factor, tin-lead", snpb, ".1f")
show("field life for 1000 test cycles, SAC", 1000 * sac / 365, ".0f", "years")

# 4. Miner's sum, then the chamber lag used in the studio lab.
damage = 3650 / 13_500 + 200 / 1_000
show("Miner damage", damage, ".2f")
DWELL = 900


def cycled_swing(tau, cycles=60):
    """Step the board through equal hot and cold dwells until its swing repeats (fraction of the air swing)."""
    board, ends = 0.0, (0.0, 0.0)
    for _ in range(cycles):
        hot = 1 + (board - 1) * exp(-DWELL / tau)
        board = hot * exp(-DWELL / tau)
        ends = (hot, board)
    return ends[0] - ends[1]


for tau in (300, 900):
    show(f"first dwell from a soaked start, time constant {tau} s", (1 - exp(-DWELL / tau)) * 100, ".1f", "%")
    show(f"steady swing in repeated cycles, time constant {tau} s", tanh(DWELL / (2 * tau)) * 100, ".1f", "%")
real_swing = tanh(DWELL / (2 * 900)) * 100
show("life overstated by the slow board, SAC", (100 / real_swing) ** 2.65, ".1f")
show("SAC factor with the real swing", acceleration(2.65, 0.136, 2185, test=(real_swing, 24, 100)), ".1f")

checks = [
    abs(base / shear(10, 0.30) - 2) < 1e-12,
    abs(0.65 * (2 * life) ** c - base) < 1e-12,      # invert the life model back to strain
    sac > snpb > 1,
    all(abs(cycled_swing(tau) - tanh(DWELL / (2 * tau))) < 1e-9 for tau in (300, 900)),
    damage < 1,
]
print("Checks passed:", all(checks))
