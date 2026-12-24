"""Flex circuit mechanics: neutral axis, copper strain, bend ratios and developed length.

Course 33, Flex and Rigid-Flex Mechanics. Python standard library only. Units: mm and MPa.
"""
from math import pi


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


E_PI, E_ADH, E_CU = 4_000.0, 1_500.0, 110_000.0

# Layers from the inside of the bend outwards: (name, thickness, modulus).
SINGLE = [("base film", 0.025, E_PI), ("copper", 0.018, E_CU), ("adhesive", 0.025, E_ADH), ("coverlay", 0.0125, E_PI)]
DOUBLE = [("coverlay", 0.0125, E_PI), ("adhesive", 0.025, E_ADH), ("inner copper", 0.018, E_CU), ("base film", 0.050, E_PI),
          ("outer copper", 0.018, E_CU), ("adhesive", 0.025, E_ADH), ("coverlay", 0.0125, E_PI)]


def neutral_axis(stack):
    """Height of the neutral axis above the inner face."""
    z = top = bottom = 0.0
    for _, t, e in stack:
        top += e * t * (z + t / 2)
        bottom += e * t
        z += t
    return top / bottom


def copper_strain(stack, radius):
    """Largest copper strain magnitude for an inside bend radius."""
    axis, z, worst = neutral_axis(stack), 0.0, 0.0
    for name, t, _ in stack:
        if "copper" in name:
            for face in (z, z + t):
                worst = max(worst, abs(face - axis) / (radius + axis))
        z += t
    return worst


def total(stack):
    return sum(t for _, t, _ in stack)


# 1. Bending strain of a plain 0.2 mm sheet.
show("outer strain, 0.2 mm sheet at 2 mm radius", 0.1 / (2 + 0.1) * 100, ".1f", "%")
show("outer strain at 20 mm radius", 0.1 / (20 + 0.1) * 100, ".1f", "%")

# 2. Where the neutral axis sits, and what the copper sees at a 1 mm inside radius.
show("single-sided thickness", total(SINGLE) * 1000, ".1f", "µm")
show("single-sided neutral axis", neutral_axis(SINGLE) * 1000, ".1f", "µm")
show("single-sided copper strain at 1 mm", copper_strain(SINGLE, 1.0) * 100, ".1f", "%")
show("double-sided thickness", total(DOUBLE) * 1000, ".0f", "µm")
show("double-sided copper strain at 1 mm", copper_strain(DOUBLE, 1.0) * 100, ".1f", "%")

# 3. Radius from a bend ratio, and the strain that ratio leaves in the copper.
for ratio in (10, 100):
    radius = ratio * total(DOUBLE)
    show(f"radius at ratio {ratio}", radius, ".1f", "mm")
    show(f"copper strain at ratio {ratio}", copper_strain(DOUBLE, radius) * 100, ".2f", "%")

# 4. Developed length of a fold and the length difference between stacked flex layers.
show("arc length, 90° at 2 mm for 0.2 mm flex", pi / 2 * (2 + 0.1), ".2f", "mm")
show("arc length, 180° at 2 mm for 0.2 mm flex", pi * (2 + 0.1), ".2f", "mm")
show("extra length for the outer layer of a 180° fold, 0.3 mm pitch", pi * 0.3, ".2f", "mm")
show("ZIF tail stiffener for 0.30 mm total on a 0.10 mm tail", 0.30 - 0.10, ".2f", "mm")

# Independent check: at the neutral axis the net axial force of the bent stack must vanish.
axis, z, net, scale = neutral_axis(DOUBLE), 0.0, 0.0, 0.0
for _, t, e in DOUBLE:
    net += e * ((z + t - axis) ** 2 - (z - axis) ** 2) / 2
    scale += e * t * total(DOUBLE)
    z += t
checks = [
    abs(net) / scale < 1e-12,
    abs(axis - total(DOUBLE) / 2) < 1e-12,          # symmetric stack: axis at mid-thickness
    copper_strain(DOUBLE, 1.0) > copper_strain(SINGLE, 1.0),
]
print("Checks passed:", all(checks))
