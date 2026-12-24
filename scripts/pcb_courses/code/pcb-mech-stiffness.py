"""Board bending: second moment of area, deflection, surface strain and support load sharing.

Course 22, Board Stiffness, Deflection and Supports. Python standard library only.
Units: N, mm, MPa.
"""


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


E_BOARD = 22_000.0


def second_moment(width, thickness):
    return width * thickness**3 / 12


def centre_load(force, span, width, thickness, modulus=E_BOARD):
    """Simply supported beam, load at mid-span: deflection, moment, stress, strain, stiffness."""
    inertia = second_moment(width, thickness)
    deflection = force * span**3 / (48 * modulus * inertia)
    moment = force * span / 4
    stress = moment * (thickness / 2) / inertia
    return deflection, moment, stress, stress / modulus, force / deflection


show("I of a 100 x 1.6 mm board", second_moment(100, 1.6), ".1f", "mm⁴")
show("stiffness ratio 1.6 mm to 0.8 mm", second_moment(1, 1.6) / second_moment(1, 0.8), ".0f")
show("stiffness ratio 2.4 mm to 1.6 mm", second_moment(1, 2.4) / second_moment(1, 1.6), ".2f")

long_span = centre_load(20, 100, 100, 1.6)
short_span = centre_load(20, 50, 100, 1.6)
show("deflection, 20 N on a 100 mm span", long_span[0], ".2f", "mm")
show("bending stress", long_span[2], ".1f", "MPa")
show("surface strain", long_span[3] * 1e6, ".0f", "µε")
show("deflection, 50 mm span", short_span[0], ".3f", "mm")
show("surface strain, 50 mm span", short_span[3] * 1e6, ".0f", "µε")
show("centre stiffness, 100 mm span", long_span[4], ".0f", "N/mm")


def shared_load(force, springs):
    """Rigid load on parallel springs: one deflection, forces in proportion to stiffness."""
    deflection = force / sum(springs)
    return deflection, [k * deflection for k in springs]


all_pins = shared_load(60, [200, 200, 100])
lost_pin = shared_load(60, [200, 100])
show("fixture deflection, three supports", all_pins[0], ".2f", "mm")
show("force on each stiff support", all_pins[1][0], ".0f", "N")
show("force on the soft support", all_pins[1][2], ".0f", "N")
show("fixture deflection, one stiff support missing", lost_pin[0], ".2f", "mm")
show("force on the remaining stiff support", lost_pin[1][0], ".0f", "N")


def numeric_deflection(force, span, width, thickness, cells=2000):
    """Integrate M/EI twice along the beam; no closed-form deflection formula is used."""
    flexural = E_BOARD * second_moment(width, thickness)
    dx = span / cells
    slope = y = lowest = 0.0
    ys = [0.0]
    for i in range(cells):
        x = (i + 0.5) * dx
        moment = force / 2 * min(x, span - x)
        slope += moment / flexural * dx
        y += slope * dx
        ys.append(y)
    for i, value in enumerate(ys):                  # remove the rigid rotation: y(span) must be 0
        lowest = min(lowest, value - ys[-1] * i / cells)
    return -lowest


checks = [
    abs(numeric_deflection(20, 100, 100, 1.6) / long_span[0] - 1) < 0.002,
    abs(long_span[0] / short_span[0] - 8) < 1e-9,
    abs(sum(all_pins[1]) - 60) < 1e-9 and abs(sum(lost_pin[1]) - 60) < 1e-9,
]
print("Checks passed:", all(checks))
