"""Connector mechanics: contact springs, mating force, board moments, strand strain and heating.

Course 28, Connectors, Cables and Press-Fit Mechanics. Python standard library only.
Units: N, mm, MPa; ohms, amperes and watts for the electrical part.
"""


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


# 1. A phosphor-bronze contact as a cantilever: 0.6 mm wide, 0.25 mm thick, 5 mm long.
E, WIDTH, THICK, LENGTH = 110_000.0, 0.6, 0.25, 5.0
inertia = WIDTH * THICK**3 / 12


def contact(deflection, thickness=THICK):
    i = WIDTH * thickness**3 / 12
    force = 3 * E * i * deflection / LENGTH**3
    stress = force * LENGTH * (thickness / 2) / i
    return force, stress


normal, stress = contact(0.20)
relaxed, _ = contact(0.15)
show("contact normal force", normal, ".2f", "N")
show("contact root stress", stress, ".0f", "MPa")
show("normal force after 0.05 mm of set", relaxed, ".2f", "N")
show("normal force at 0.20 mm thickness", contact(0.20, 0.20)[0], ".2f", "N")

# 2. Mating force for 40 pins with two contact beams each, friction 0.3.
mating = 40 * 2 * 0.3 * normal
show("mating force", mating, ".1f", "N")

# 3. A 30 N cable pull at 8 mm above the board, resisted by pads 4 mm apart.
moment = 30 * 8.0
show("moment at the board", moment, ".0f", "N·mm")
show("force couple on the pads", moment / 4.0, ".0f", "N")
show("couple with 12 mm between hold-downs", moment / 12.0, ".0f", "N")
show("strand strain, 0.16 mm strand at 20 mm radius", 0.16 / (2 * 20) * 100, ".1f", "%")
show("flexing radius at ten diameters of a 6 mm cable", 10 * 6, ".0f", "mm")

# 4. Contact heating at 3 A, new and after fretting.
for name, resistance in (("new", 0.010), ("fretted", 0.100)):
    show(f"voltage drop, {name}", 3 * resistance * 1000, ".0f", "mV")
    show(f"contact heat, {name}", 3**2 * resistance, ".2f", "W")
show("supply left at the load, fretted", 5 - 3 * 0.100, ".2f", "V")

# Independent check: integrate curvature along the contact to recover the tip deflection.
steps, slope, tip = 5000, 0.0, 0.0
dx = LENGTH / steps
for i in range(steps):
    x = (i + 0.5) * dx
    slope += normal * (LENGTH - x) / (E * inertia) * dx
    tip += slope * dx
checks = [abs(tip - 0.20) < 1e-4, relaxed < normal, abs(relaxed / normal - 0.75) < 1e-9]
print("Checks passed:", all(checks))
