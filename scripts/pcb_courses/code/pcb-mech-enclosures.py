"""Enclosure budget, snap-fit strain, draft, gasket squeeze and slot length.

Course 24, Enclosure Design and ECAD-MCAD Integration. Python standard library only.
Units: N, mm, MPa unless a line says otherwise.
"""
from math import radians, tan


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


# 1. Height budget for a board on standoffs. Part heights are the studio's footprint heights.
parts = {"TO-220 regulator": 10.0, "terminal block": 9.0, "pin header": 8.5}
standoff, board, clearance, wall = 6.0, 1.6, 1.5, 2.5
tallest = max(parts, key=parts.get)
inner = standoff + board + parts[tallest] + clearance
show("inner height", inner, ".1f", "mm")
show("outer height", inner + 2 * wall, ".1f", "mm")
swapped = standoff + board + sorted(parts.values())[-2] + clearance
show("inner height after laying the regulator flat", swapped, ".1f", "mm")

# 2. Datum error: the same connector measured from two different origins.
show("connector X from the board corner", 72.0 - 4.0, ".1f", "mm")

# 3. Cantilever snap hook: strain and hand force at full deflection.
length, thick, width, undercut, modulus = 12.0, 1.5, 6.0, 1.2, 2300.0
strain = 1.5 * thick * undercut / length**2
force = width * thick**2 * modulus * strain / (6 * length)
show("snap-fit strain", strain * 100, ".2f", "%")
show("snap-fit deflection force", force, ".1f", "N")
longer = 1.5 * thick * undercut / 16.0**2
show("snap-fit strain with a 16 mm arm", longer * 100, ".2f", "%")
show("draft offset, 1° over 20 mm", 20 * tan(radians(1)), ".2f", "mm")

# 4. Gasket squeeze range and the longest slot for one twentieth of a wavelength.
cord, groove, groove_tol = 2.0, 1.5, 0.10
show("nominal gasket squeeze", (cord - groove) / cord * 100, ".0f", "%")
low, high = (cord - groove - groove_tol) / cord, (cord - groove + groove_tol) / cord
show("lowest gasket squeeze", low * 100, ".0f", "%")
show("highest gasket squeeze", high * 100, ".0f", "%")
show("slot limit at 1 GHz", 299_792_458 / 1e9 / 20 * 1000, ".0f", "mm")

# Independent check: rebuild the hook force from beam theory, F = 3 E I y / L^3.
inertia = width * thick**3 / 12
beam_force = 3 * modulus * inertia * undercut / length**3
beam_strain = beam_force * length * (thick / 2) / inertia / modulus
checks = [
    abs(beam_force - force) < 1e-9,
    abs(beam_strain - strain) < 1e-12,
    tallest == "TO-220 regulator" and inner - swapped == 1.0,
    low < 0.25 < high,
]
print("Checks passed:", all(checks))
