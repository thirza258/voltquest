"""Bolted joints on a board: preload, joint stiffness, load sharing, embedding and thread strip.

Course 25, Fasteners, Joints and Standoffs. Python standard library only.
Units: N, mm, MPa; torque in N·m where printed.
"""
from math import pi


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


D, STRESS_AREA, PROOF = 3.0, 5.03, 580.0     # M3 x 0.5, property class 8.8
K_NUT = 0.20                                 # nut factor, dry steel; the largest uncertainty

# 1. Torque and preload.
target = 0.75 * PROOF * STRESS_AREA
show("proof load", PROOF * STRESS_AREA, ".0f", "N")
show("preload at 75% of proof", target, ".0f", "N")
show("torque for that preload", K_NUT * target * D / 1000, ".2f", "N·m")
preload = 0.5 * 1000 / (K_NUT * D)
show("preload at 0.5 N·m", preload, ".0f", "N")
show("preload at 0.5 N·m if K is 0.15", 0.5 * 1000 / (0.15 * D), ".0f", "N")

# 2. Spring model of the joint. Bolt length: 1.6 mm grip plus half a diameter in the thread.
bolt = 200_000 * STRESS_AREA / (1.6 + D / 2) / 1000                # N/µm
ring = pi / 4 * (5.5**2 - 3.4**2)                                  # head bearing area, mm2
board = 3_500 * ring / 1.6 / 1000
metal = 70_000 * ring / 1.6 / 1000
show("bolt stiffness", bolt, ".1f", "N/µm")
show("FR-4 clamp stiffness", board, ".1f", "N/µm")
show("aluminium clamp stiffness", metal, ".0f", "N/µm")


def share(external, k_bolt, k_member):
    """Bolt share, member share and extra joint opening for an external separating load."""
    movement = external / (k_bolt + k_member)
    return k_bolt * movement, k_member * movement, movement


for name, member in (("FR-4", board), ("aluminium", metal)):
    in_bolt, in_member, opening = share(100, bolt, member)
    show(f"bolt share of 100 N, {name}", in_bolt, ".1f", "N")
    show(f"clamp relief from 100 N, {name}", in_member, ".1f", "N")
    show(f"joint movement, {name}", opening, ".3f", "µm")

# 3. Bearing pressure and the preload lost to 2 µm of embedding.
show("bearing pressure", preload / ring, ".1f", "MPa")


def embedding_loss(depth, member):
    return depth * bolt * member / (bolt + member)


show("preload lost to 2 µm, FR-4", embedding_loss(2, board), ".0f", "N")
show("preload lost to 2 µm, aluminium", embedding_loss(2, metal), ".0f", "N")

# 4. Strip load of an M3 thread in plastic: half the pitch cylinder carries shear.
strip_area = 0.5 * pi * 2.675 * 6.0
show("strip load, 6 mm in 25 MPa plastic", strip_area * 25, ".0f", "N")

in_bolt, in_member, _ = share(100, bolt, board)
checks = [
    abs(in_bolt + in_member - 100) < 1e-9,
    embedding_loss(2, metal) > embedding_loss(2, board),
    preload < target,
    strip_area * 25 < preload,       # the plastic strips before the screw reaches 0.5 N·m preload
]
print("Checks passed:", all(checks))
