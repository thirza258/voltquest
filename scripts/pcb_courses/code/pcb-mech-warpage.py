"""Warpage: bow and twist limits, laminate theory, copper imbalance and the two-layer formula.

Course 32, Warpage, Residual Stress and Laminate Mechanics. Python standard library only.
Units: mm, MPa, kelvin. Results are elastic upper bounds: resin relaxation reduces real warpage.
"""
from math import hypot


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


E_CU, A_CU, E_FR4, A_FR4 = 110_000.0, 17e-6, 22_000.0, 14e-6

# 1. What 0.75% allows on a 150 x 100 mm assembly.
show("allowed bow over 150 mm", 0.75 / 100 * 150, ".3f", "mm")
diagonal = hypot(150, 100)
show("diagonal", diagonal, ".0f", "mm")
show("allowed corner lift for twist", 2 * diagonal * 0.75 / 100, ".2f", "mm")
show("measured bow for a 0.9 mm gap over 150 mm", 0.9 / 150 * 100, ".2f", "%")


# 2. One-dimensional laminate theory: force and moment balance over the stack.
def curvature(stack, change):
    """stack: (thickness, modulus, expansion) from bottom to top. Returns 1/mm."""
    total = sum(t for t, _, _ in stack)
    z, a, b, d, n, m = -total / 2, 0.0, 0.0, 0.0, 0.0, 0.0
    for t, e, alpha in stack:
        low, high = z, z + t
        a += e * (high - low)
        b += e * (high**2 - low**2) / 2
        d += e * (high**3 - low**3) / 3
        n += e * alpha * change * (high - low)
        m += e * alpha * change * (high**2 - low**2) / 2
        z = high
    return (a * m - b * n) / (a * d - b * b)


def bow(kappa, length=150.0):
    return abs(kappa) * length**2 / 8


def copper(thickness, coverage):
    """Patterned copper as a smeared layer: stiffness scales with coverage."""
    return (thickness, E_CU * coverage, A_CU)


COOL = 25.0 - 220.0                                  # solder freezes near 220 °C
one_side = [(0.8, E_FR4, A_FR4), copper(0.070, 1.0)]
kappa = curvature(one_side, COOL)
show("bow of a one-sided 0.8 mm board", bow(kappa), ".2f", "mm")
show("the same bow as a percentage", bow(kappa) / 150 * 100, ".2f", "%")

# 3. Balanced and unbalanced four-layer stacks, 1.6 mm class.
def four_layer(l1, l2, l3, l4):
    return [copper(0.035, l4), (0.20, E_FR4, A_FR4), copper(0.035, l3), (1.06, E_FR4, A_FR4),
            copper(0.035, l2), (0.20, E_FR4, A_FR4), copper(0.035, l1)]


balanced = bow(curvature(four_layer(0.6, 0.9, 0.9, 0.6), COOL))
skewed = bow(curvature(four_layer(0.8, 0.9, 0.3, 0.3), COOL))
show("bow of the balanced stack", balanced, ".2f", "mm")
show("bow of the unbalanced stack", skewed, ".2f", "mm")
show("unbalanced bow as a percentage", skewed / 150 * 100, ".2f", "%")
thin = [(t * 0.5 if t > 0.1 else t, e, al) for t, e, al in four_layer(0.8, 0.9, 0.3, 0.3)]
show("the same copper on half the dielectric", bow(curvature(thin, COOL)) / 150 * 100, ".2f", "%")

# 4. Package and board curve against each other at reflow.
show("gap from 0.08 mm and 0.06 mm opposing warpage", 0.08 + 0.06, ".2f", "mm")


def timoshenko(t1, e1, a1, t2, e2, a2, change):
    """Timoshenko's 1925 two-strip formula, used here as an independent check."""
    m, n, h = t1 / t2, e1 / e2, t1 + t2
    return 6 * (a2 - a1) * change * (1 + m) ** 2 / (
        h * (3 * (1 + m) ** 2 + (1 + m * n) * (m * m + 1 / (m * n))))


reference = timoshenko(0.8, E_FR4, A_FR4, 0.070, E_CU, A_CU, COOL)
checks = [
    abs(abs(kappa) / abs(reference) - 1) < 1e-9,
    balanced < 1e-9,
    abs(skewed) > 0,
]
print("Checks passed:", all(checks))
